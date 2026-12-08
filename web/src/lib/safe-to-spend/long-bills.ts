// Created with Claude Code (2026-12-07). Bills every 3, 6 or 12 months (Ben,
// Dec 7: car insurance, a yearly subscription, a registration), found in up to
// 2 years of the student's own transactions. Pure: the server calls it after
// a bank sync (lib/plaid/long-bills.ts) and saves what it finds; safe to spend
// reads the saved handful (plan.ts, step 9), never the 2 years.
//
// Why on the server after a sync and not on Home: Cense keeps up to 2 years
// (Plaid days_requested 730) but safe to spend reads 124 days, and reading 2
// years on every Home load would make a slow page slower (Ben, Dec 7). A bill
// every few months changes at most a few times a year, so reading it once a
// day is plenty.
//
// What counts (Ben approved, Dec 7): payments to one merchant, money out,
// whose amounts stay within 15% (35% for insurance and utilities) of the
// latest, at one of three spacings, every one of them in the 2 years:
//   every 3 months: 80 to 100 days apart, seen at least 3 times;
//   every 6 months: 170 to 195 days apart, seen at least twice;
//   every year: 350 to 380 days apart, seen at least twice.
// Conservative on purpose, because a false bill lowers the number for months:
// - Never income, transfers (a Zelle to a friend twice a year is not a bill),
//   card payments, rent (monthly, answered), food, travel or transport.
// - A payment that falls between the others (a fourth $40 charge at the same
//   place) means it is not on that schedule: not a bill.
// - A one-off is never a bill: it needs the sightings above, and a shop
//   (Best Buy twice, a year apart) only counts when the merchant is a bill
//   kind (insurance, utilities, services, government, bank fees, medical, a
//   gym or a streaming service) or every payment to it in 2 years is this one.
// - Its next due date is the last payment plus the usual gap. One already
//   past with no payment since is kept for LONG_LATE_DAYS (audit, Dec 8: it
//   was dropped the day after its due date, so a bill paid late was no longer
//   held when it posted), from what was saved last time when its older
//   payment has fallen out of the 2 years; after that it is taken as cancelled.
import "server-only";

import type { RecurringTransaction } from "@/lib/budget/recurring";
import { addDays } from "@/lib/reminders/schedule";

import { LONG_CADENCE_MONTHS, LONG_LATE_DAYS, longAmountShare, type LongBill, type LongCadence } from "./plan";

// How far back the server reads: all Cense keeps (Plaid's days_requested).
export const LONG_READ_DAYS = 730;
// Each spacing, in days between payments, and how many payments it needs.
export const LONG_CADENCES: Record<LongCadence, { min: number; max: number; sightings: number }> = {
  quarterly: { min: 80, max: 100, sightings: 3 },
  semiannual: { min: 170, max: 195, sightings: 2 },
  annual: { min: 350, max: 380, sightings: 2 },
};
// Under $10 is not worth setting aside for; more than 20 bills is never a real student.
const MIN_CENTS = 1_000;
export const MAX_LONG_BILLS = 20;

const NEVER_CATEGORIES = new Set(["INCOME", "TRANSFER_IN", "TRANSFER_OUT", "FOOD_AND_DRINK", "TRAVEL", "TRANSPORTATION"]);
const NEVER_DETAILED = new Set(["LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", "RENT_AND_UTILITIES_RENT"]);
const BILL_CATEGORIES = new Set(["GENERAL_SERVICES", "RENT_AND_UTILITIES", "GOVERNMENT_AND_NON_PROFIT", "BANK_FEES", "LOAN_PAYMENTS", "MEDICAL"]);
const BILL_DETAILED = new Set(["ENTERTAINMENT_TV_AND_MOVIES", "ENTERTAINMENT_MUSIC_AND_AUDIO", "PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS"]);

const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

// The bills every few months in `rows` as of `today`. `previous` is what was
// saved last time: a bill still in the same cycle (same key, same last
// payment) keeps its `since`, so what it sets aside a day never changes
// within a cycle. A new cycle (paid since) starts the day after the payment;
// a bill found for the first time starts today, so it is set aside at its
// amount ÷ the days left until it is due.
export function findLongCycleBills(rows: readonly RecurringTransaction[], today: string, previous: readonly LongBill[] = []): LongBill[] {
  const from = addDays(today, -LONG_READ_DAYS);
  const byMerchant = new Map<string, RecurringTransaction[]>();
  for (const row of rows) {
    const merchant = row.merchant_name?.trim().replace(/\s+/g, " ") ?? "";
    if (row.pending || !merchant || !Number.isSafeInteger(row.amount_cents) || row.amount_cents < MIN_CENTS) continue;
    if (row.posted_on < from || row.posted_on > today) continue;
    if (row.category === null || NEVER_CATEGORIES.has(row.category) || NEVER_DETAILED.has(row.category_detailed ?? "")) continue;
    const key = merchant.normalize("NFKC").toLowerCase();
    byMerchant.set(key, [...(byMerchant.get(key) ?? []), row]);
  }

  const found: LongBill[] = [];
  for (const [merchant, all] of byMerchant) {
    // Newest first: each payment not yet in a group starts one, with every
    // other payment within its share of it.
    const left = [...all].sort((a, b) => b.posted_on.localeCompare(a.posted_on) || a.transaction_id.localeCompare(b.transaction_id));
    while (left.length > 0) {
      const latest = left[0];
      const share = longAmountShare(latest.category, latest.category_detailed ?? null);
      const group = left.filter((row) => Math.abs(row.amount_cents - latest.amount_cents) <= latest.amount_cents * share);
      for (const row of group) left.splice(left.indexOf(row), 1);
      const billKind = BILL_CATEGORIES.has(latest.category ?? "") || BILL_DETAILED.has(latest.category_detailed ?? "");
      if (!billKind && group.length !== all.length) continue;
      const dates = [...new Set(group.map((row) => row.posted_on))].sort();
      // Two payments on one day are not two sightings, and a second payment
      // on its day means it is not one bill.
      if (dates.length !== group.length) continue;
      const gaps = dates.slice(1).map((date, i) => days(dates[i], date));
      const cadence = (Object.keys(LONG_CADENCES) as LongCadence[]).find((name) => {
        const rule = LONG_CADENCES[name];
        return dates.length >= rule.sightings && gaps.every((gap) => gap >= rule.min && gap <= rule.max);
      });
      if (!cadence) continue;
      const lastSeen = dates[dates.length - 1];
      const nextDue = addDays(lastSeen, Math.round(gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length));
      if (addDays(nextDue, LONG_LATE_DAYS) < today) continue;
      const key = `${cadence}:${merchant}`;
      const same = previous.find((bill) => bill.key === key && bill.lastSeen === lastSeen);
      const known = previous.some((bill) => bill.key === key);
      const afterPayment = addDays(lastSeen, 1);
      const since = same ? same.since : known ? afterPayment : afterPayment > today ? afterPayment : today;
      found.push({
        key,
        name: (latest.merchant_name ?? "").trim().replace(/\s+/g, " ").slice(0, 100),
        amountCents: latest.amount_cents,
        cadence,
        nextDue,
        lastSeen,
        since: since > nextDue ? nextDue : since,
        categoryDetailed: latest.category_detailed ?? null,
      });
    }
  }
  // A bill saved last time that is past its due date, unpaid, and no longer
  // found is kept until LONG_LATE_DAYS (audit, Dec 8): a yearly bill seen
  // twice is lost from the 2 years the day after it is due, when its older
  // payment falls out, though it is still owed. Paid since (a payment to it
  // within its share after its last one), it is not carried: the reading
  // above has its next cycle, or it changed.
  for (const bill of previous) {
    if (found.some((other) => other.key === bill.key) || !(today > bill.nextDue) || addDays(bill.nextDue, LONG_LATE_DAYS) < today) continue;
    const merchant = bill.key.slice(bill.key.indexOf(":") + 1);
    const paid = (byMerchant.get(merchant) ?? []).some((row) =>
      row.posted_on > bill.lastSeen && Math.abs(row.amount_cents - bill.amountCents) <= bill.amountCents * longAmountShare(row.category, bill.categoryDetailed ?? row.category_detailed ?? null));
    if (!paid) found.push(bill);
  }
  return found.sort((a, b) => a.nextDue.localeCompare(b.nextDue) || a.key.localeCompare(b.key)).slice(0, MAX_LONG_BILLS);
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: unknown): value is string => typeof value === "string" && DATE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

// The saved bills (long_cycle_bills.bills), read defensively: anything that
// is not a well-formed bill is left out, never a throw on Home.
export function longBillsFromJson(value: unknown): LongBill[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_LONG_BILLS).flatMap((item): LongBill[] => {
    if (typeof item !== "object" || item === null) return [];
    const bill = item as Record<string, unknown>;
    const amountCents = Number(bill.amountCents);
    if (typeof bill.key !== "string" || typeof bill.name !== "string" || !Number.isSafeInteger(amountCents) || amountCents <= 0) return [];
    if (typeof bill.cadence !== "string" || !Object.hasOwn(LONG_CADENCE_MONTHS, bill.cadence)) return [];
    if (!isDate(bill.nextDue) || !isDate(bill.lastSeen) || !isDate(bill.since)) return [];
    const categoryDetailed = typeof bill.categoryDetailed === "string" ? bill.categoryDetailed : null;
    return [{ key: bill.key, name: bill.name, amountCents, cadence: bill.cadence as LongCadence, nextDue: bill.nextDue, lastSeen: bill.lastSeen, since: bill.since, categoryDetailed }];
  });
}
