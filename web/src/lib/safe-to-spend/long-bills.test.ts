// Created with Claude Code (2026-12-07). Bills every 3, 6 or 12 months found
// in 2 years of transactions (Ben approved, Dec 7), and how safe to spend sets
// each aside a little every day until it is due. Arithmetic beside each number.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { RecurringTransaction } from "@/lib/budget/recurring";
import { addDays } from "@/lib/reminders/schedule";
import { findLongCycleBills, LONG_CADENCES, LONG_READ_DAYS, longBillsFromJson } from "./long-bills";
import { planHeadline } from "./copy";
import { LONG_AMOUNT_SHARE, LONG_LATE_DAYS, LONG_LOOSE_AMOUNT_SHARE, planSafeToSpend, spentThisMonth, type IncomeStream, type LongBill, type Payment, type PlanInput } from "./plan";

let id = 0;
const row = (posted_on: string, amount_cents: number, merchant: string, category: string, category_detailed: string, overrides: Partial<RecurringTransaction> = {}): RecurringTransaction => ({
  transaction_id: `t${id++}`, account_id: "checking", posted_on, amount_cents, pending: false, category, category_detailed, merchant_name: merchant, ...overrides,
});
const insurance = (posted_on: string, amount_cents: number) => row(posted_on, amount_cents, "Geico", "GENERAL_SERVICES", "GENERAL_SERVICES_INSURANCE");

it("keeps Ben's spacings where they can be tuned", () => {
  expect(LONG_READ_DAYS).toBe(730);
  expect(LONG_CADENCES).toEqual({
    quarterly: { min: 80, max: 100, sightings: 3 },
    semiannual: { min: 170, max: 195, sightings: 2 },
    annual: { min: 350, max: 380, sightings: 2 },
  });
  expect([LONG_AMOUNT_SHARE, LONG_LOOSE_AMOUNT_SHARE]).toEqual([0.15, 0.35]);
});

describe("findLongCycleBills", () => {
  it("a yearly $600 car insurance seen twice, a year apart", () => {
    // Jan 15, 2025 $540 and Jan 14, 2026 $600: 364 days apart; $540 is 10%
    // under $600, within insurance's 35%. Next due Jan 14 + 364 = Jan 13, 2027.
    // Found for the first time on Dec 7: set aside from today.
    expect(findLongCycleBills([insurance("2025-01-15", 54_000), insurance("2026-01-14", 60_000)], "2026-12-07")).toEqual([
      { key: "annual:geico", name: "Geico", amountCents: 60_000, cadence: "annual", nextDue: "2027-01-13", lastSeen: "2026-01-14", since: "2026-12-07", categoryDetailed: "GENERAL_SERVICES_INSURANCE" },
    ]);
  });

  it("keeps when it started setting aside within a cycle, and starts a new cycle the day after a payment", () => {
    const rows = [insurance("2025-01-15", 54_000), insurance("2026-01-14", 60_000)];
    const first = findLongCycleBills(rows, "2026-12-07");
    // Read again on Dec 20: the same cycle, so the same start (and the same amount a day).
    expect(findLongCycleBills(rows, "2026-12-20", first)[0].since).toBe("2026-12-07");
    // Paid on Jan 12, 2027 ($610): the next cycle starts Jan 13 and runs to
    // Jan 12, 2028 (gaps 364 and 363, so 363.5 → 364 days).
    const paid = findLongCycleBills([...rows, insurance("2027-01-12", 61_000)], "2027-01-14", first);
    expect(paid).toMatchObject([{ lastSeen: "2027-01-12", since: "2027-01-13", nextDue: "2028-01-11", amountCents: 61_000 }]);
  });

  it("past its due date with no payment yet: kept for 30 days, then taken as cancelled (audit, Dec 8)", () => {
    // Due Jan 13, 2027. Before, it was dropped on Jan 14, so a bill paid a
    // few days late was no longer held when it posted.
    // Jan 15, 2025 leaves the 2 years on Jan 16, 2027, so from then on it is
    // kept from what was saved.
    const rows = [insurance("2025-01-15", 54_000), insurance("2026-01-14", 60_000)];
    const first = findLongCycleBills(rows, "2026-12-07");
    const late = findLongCycleBills(rows, "2027-01-14", first);
    expect(late).toMatchObject([{ nextDue: "2027-01-13", since: "2026-12-07" }]);
    expect(findLongCycleBills(rows, "2027-01-20", late)).toEqual(late);
    // Jan 13 + 30 = Feb 12: still kept; Feb 13: gone.
    expect(findLongCycleBills(rows, "2027-02-12", late)).toEqual(late);
    expect(findLongCycleBills(rows, "2027-02-13", late)).toEqual([]);
    // Paid $620 on Jan 25, 12 days late: the overdue one is not carried; the
    // next cycle is read (Jan 14, 2026 to Jan 25, 2027: 376 days).
    expect(findLongCycleBills([...rows, insurance("2027-01-25", 62_000)], "2027-01-26", late)).toMatchObject([{ lastSeen: "2027-01-25", nextDue: "2028-02-05", amountCents: 62_000 }]);
  });

  it("a bill every 3 months, seen 4 times", () => {
    // $45 on Mar 3, Jun 2, Sep 1, Dec 1, 2026: 91, 91 and 91 days. Next Mar 2, 2027.
    const water = ["2026-03-03", "2026-06-02", "2026-09-01", "2026-12-01"].map((date) => row(date, 4_500, "City Water", "RENT_AND_UTILITIES", "RENT_AND_UTILITIES_WATER"));
    expect(findLongCycleBills(water, "2026-12-07")).toMatchObject([{ key: "quarterly:city water", cadence: "quarterly", amountCents: 4_500, nextDue: "2027-03-02" }]);
    // Twice is not enough for every 3 months (3 sightings).
    expect(findLongCycleBills(water.slice(2), "2026-12-07")).toEqual([]);
  });

  it("every 6 months: twice, 170 to 195 days apart", () => {
    const fee = [row("2026-01-10", 9_900, "Campus Storage", "GENERAL_SERVICES", "GENERAL_SERVICES_STORAGE"), row("2026-07-11", 9_900, "Campus Storage", "GENERAL_SERVICES", "GENERAL_SERVICES_STORAGE")];
    // 182 days apart: next Jan 9, 2027.
    expect(findLongCycleBills(fee, "2026-12-07")).toMatchObject([{ cadence: "semiannual", nextDue: "2027-01-09" }]);
  });

  it("a one-off is never a bill", () => {
    // Seen once.
    expect(findLongCycleBills([insurance("2026-01-14", 60_000)], "2026-12-07")).toEqual([]);
    // A $600 TV and a $580 laptop a year apart at a shop where the student also
    // buys cables: a shop is a bill only when every payment there is this one.
    const shop = [
      row("2025-12-20", 60_000, "Best Buy", "GENERAL_MERCHANDISE", "GENERAL_MERCHANDISE_ELECTRONICS"),
      row("2026-03-02", 2_500, "Best Buy", "GENERAL_MERCHANDISE", "GENERAL_MERCHANDISE_ELECTRONICS"),
      row("2026-12-18", 58_000, "Best Buy", "GENERAL_MERCHANDISE", "GENERAL_MERCHANDISE_ELECTRONICS"),
    ];
    expect(findLongCycleBills(shop, "2026-12-19")).toEqual([]);
    // A yearly-looking pair with a third payment between them is not yearly.
    expect(findLongCycleBills([insurance("2025-01-15", 60_000), insurance("2025-06-01", 60_000), insurance("2026-01-14", 60_000)], "2026-12-07")).toEqual([]);
    // Ended: last paid Nov 2024 and Nov 2025, and Nov 2026 came and went.
    expect(findLongCycleBills([insurance("2024-11-05", 60_000), insurance("2025-11-05", 60_000)], "2026-12-07")).toEqual([]);
    // Amounts too far apart: $600 then $1,000 is 40% off, past insurance's 35%.
    expect(findLongCycleBills([insurance("2025-01-15", 100_000), insurance("2026-01-14", 60_000)], "2026-12-07")).toEqual([]);
    // A Zelle to a friend twice a year is a transfer, never a bill.
    const zelle = ["2026-01-05", "2026-07-05"].map((date) => row(date, 20_000, "Zelle", "TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER"));
    expect(findLongCycleBills(zelle, "2026-12-07")).toEqual([]);
  });

  it("outside 15% is a different bill for anything but insurance and utilities", () => {
    const tv = (date: string, cents: number) => row(date, cents, "StreamCo", "ENTERTAINMENT", "ENTERTAINMENT_TV_AND_MOVIES");
    // $139 then $119: 14% under, the same yearly bill. $139 then $99: 29% under, not.
    expect(findLongCycleBills([tv("2025-12-10", 11_900), tv("2026-12-09", 13_900)], "2026-12-10")).toMatchObject([{ cadence: "annual", amountCents: 13_900 }]);
    expect(findLongCycleBills([tv("2025-12-10", 9_900), tv("2026-12-09", 13_900)], "2026-12-10")).toEqual([]);
  });

  it("reads 2 years only, and leaves out pending rows", () => {
    // 731 days before Dec 7, 2026 is Dec 6, 2024: outside.
    expect(findLongCycleBills([insurance("2024-12-06", 60_000), insurance("2025-12-06", 60_000)], "2026-12-07")).toEqual([]);
    expect(findLongCycleBills([insurance("2025-01-15", 60_000), insurance("2026-01-14", 60_000), { ...insurance("2026-01-14", 60_000), pending: true }], "2026-12-07")).toHaveLength(1);
  });
});

describe("longBillsFromJson", () => {
  const good: LongBill = { key: "annual:geico", name: "Geico", amountCents: 60_000, cadence: "annual", nextDue: "2027-01-13", lastSeen: "2026-01-14", since: "2026-12-07", categoryDetailed: null };
  it("keeps well-formed bills and leaves out anything else, never throwing", () => {
    expect(longBillsFromJson([good])).toEqual([good]);
    expect(longBillsFromJson(null)).toEqual([]);
    expect(longBillsFromJson({ bills: [good] })).toEqual([]);
    expect(longBillsFromJson([good, null, 5, { ...good, cadence: "weekly" }, { ...good, nextDue: "2027-02-30" }, { ...good, amountCents: -1 }, { ...good, amountCents: "60000" }])).toEqual([good, good]);
  });
});

// The planner (plan.ts, step 9). Avery: $500 every two weeks ($1,000 a month),
// no other bills, $3,000 in checking, a yearly $600 Geico due Jan 13, 2027.
describe("a bill every few months in safe to spend", () => {
  const job: IncomeStream = { name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate: "2026-12-11" };
  const geico = (since: string, overrides: Partial<LongBill> = {}): LongBill => ({ key: "annual:geico", name: "Geico", amountCents: 60_000, cadence: "annual", nextDue: "2027-01-13", lastSeen: "2026-01-14", since, categoryDetailed: "GENERAL_SERVICES_INSURANCE", ...overrides });
  const avery = (longBills: LongBill[] | undefined, input: Partial<PlanInput> = {}) =>
    planSafeToSpend({ today: "2026-12-07", accounts: [{ kind: "cash", counted: true, balanceCents: 300_000 }], bills: [], savingsMonthlyCents: 0, income: [job], spentThisMonthCents: null, ...(longBills ? { longBills } : {}), ...input });

  it("an annual $600 insurance is $50 a month in the pace, set aside every day while its due date is past the look-ahead", () => {
    // Pace: (1,000 − 600 ÷ 12) ÷ 31 days in December = 95,000 ÷ 31 = 3,064¢ (before: 100,000 ÷ 31 = 3,225¢).
    const before = avery(undefined);
    const march = geico("2026-03-15", { nextDue: "2027-03-13", lastSeen: "2026-03-14" });
    const result = avery([march]);
    expect(before.paceDailyCents).toBe(3_225);
    expect(result).toMatchObject({ longBillsMonthlyCents: 5_000, leftMonthlyCents: 95_000, paceDailyCents: 3_064 });
    // Set aside since the day after it was paid, Mar 15, through Mar 13: 364
    // days, so 60,000 ÷ 364 = 164.8 → 165¢ a day today.
    expect(result.longBills).toEqual([{ name: "Geico", cadence: "annual", amountCents: 60_000, nextDue: "2027-03-13", monthlyCents: 5_000, dailyCents: 165 }]);
    // The window, Dec 7 through Jan 22 (47 days: 35, then on to the payday
    // after), takes it every day, and holds what was set aside since Mar 15
    // (267 days before today, Dec 8): (47 + 267) × 164.835 = 51,758.2 → 51,759¢.
    expect(result.windowEnd).toBe("2027-01-22");
    expect(result.heldInWindowCents - before.heldInWindowCents).toBe(51_759);
  });

  // Audit follow-up, Dec 8 (simC r1109, r1157): a bill due after the window
  // was set aside only from today, so what should already have been set aside
  // since `since` was spendable, and the rollover spent it; once its date
  // reached the window the number was $0 for weeks and the bill still came
  // up short.
  it("what was set aside before today for a bill due after the look-ahead is held, so it is never spent", () => {
    // Quarterly $900 since Oct 8, due Feb 5: 121 days, 743.8¢ a day. Oct 8
    // to Dec 6 is 60 days: 44,628.1¢ already owed to it.
    const quarterly: LongBill = { key: "quarterly:geico", name: "Geico", amountCents: 90_000, cadence: "quarterly", nextDue: "2027-02-05", lastSeen: "2026-11-06", since: "2026-10-08", categoryDetailed: "GENERAL_SERVICES_INSURANCE" };
    // $3,000: (60 + 47) × 743.8 = 79,586.8 → 79,587¢ held in the window.
    expect(avery([quarterly]).heldInWindowCents - avery(undefined).heldInWindowCents).toBe(79_587);
    // $400 is less than the 44,628¢ owed: $0, and the cash side shows it set
    // aside: 40,000 − 45,372 (44,628.1 + today's 743.8) = −5,372, rows adding up.
    const low = avery([quarterly], { accounts: [{ kind: "cash", counted: true, balanceCents: 40_000 }] });
    expect(low).toMatchObject({ dailyCents: 0, limitedBy: "safety", lookAhead: { days: 1, payInCents: 0, billsCents: 0, setAsideCents: 45_372, leftCents: -5_372 } });
    // Spending read: the rollover never spends it either.
    expect(avery([quarterly], { accounts: [{ kind: "cash", counted: true, balanceCents: 40_000 }], spentThisMonthCents: 0 }).dailyCents).toBe(0);
  });

  it("once its due date is in the look-ahead, its full amount is taken that day (audit, Dec 8)", () => {
    // Due Jan 13, inside the window: $600 on Jan 13, then its next cycle's
    // 5,000 ÷ 31 (December's days, the look-ahead's rate) = 161.29¢ a day for
    // Jan 14 to Jan 22 (9 days): 1,451.6 → 1,452¢. 60,000 + 1,452 = 61,452¢. Nothing a day before Jan 13: the
    // money set aside so far is in the cash, and taking it whole keeps it there.
    const before = avery(undefined);
    const result = avery([geico("2026-01-15")]);
    expect(result.longBills[0]).toMatchObject({ nextDue: "2027-01-13", monthlyCents: 5_000, dailyCents: 0 });
    expect(result.heldInWindowCents - before.heldInWindowCents).toBe(61_452);
  });

  it("found a month before it is due: the pace keeps its share, the look-ahead keeps it whole", () => {
    // The pace is unchanged ($50 a month). With $100 until Friday's $500
    // (paychecks Dec 11, Dec 25, Jan 8, Jan 22), the walk is lowest Jan 21
    // (day 46): (10,000 + 150,000 − 60,000 − 8 × 161.29) ÷ 46 = 98,709.7 ÷ 46
    // = 2,145.9 → 2,145¢. At the pace (3,064¢) it is 98,709.7 − 46 × 3,064 =
    // −42,234.3 that day: a $422.35 bill cushion, Geico's $600 in it.
    const low = avery([geico("2026-12-07")], { accounts: [{ kind: "cash", counted: true, balanceCents: 10_000 }] });
    expect(low).toMatchObject({ paceDailyCents: 3_064, safetyDailyCents: 2_145, cushion: { neededCents: 42_235 } });
  });

  it("when one due after the look-ahead takes the most a day, the line names it, not the savings goal", () => {
    // Geico due Feb 13, past the window (Dec 7 to Jan 22), found today: Dec 7
    // through Feb 13 is 69 days, 60,000 ÷ 69 = 869.57¢ a day, more than the
    // $50 goal's 161.29¢ (5,000 ÷ 31). $309 cash: lowest Jan 21 (46 days, three
    // paychecks in): (30,900 + 150,000 − 46 × 1,030.86) ÷ 46 = 133,480.4 ÷ 46 =
    // 2,901.7 → 2,901¢, two cents under the pace (90,000 ÷ 31 = 2,903.2 →
    // 2,903¢), a $0.58 gap that is rounding, under the $1 cushion floor.
    const result = avery([geico("2026-12-07", { nextDue: "2027-02-13" })], { accounts: [{ kind: "cash", counted: true, balanceCents: 30_900 }], savingsMonthlyCents: 5_000 });
    expect(result.longBills[0].dailyCents).toBe(870);
    expect(result).toMatchObject({ limitedBy: "safety", dailyCents: 2_901, cushion: null, lookAhead: { through: "2027-01-21", days: 46 } });
    expect(planHeadline(result)).toBe("Keeping $600 for Geico on Feb 13");
  });

  it("more cash never lowers the number (review of phase 2, Dec 7: $150 gave $18.50, $200 gave $15.57)", () => {
    // $150: at the pace (90,000 ÷ 31 = 2,903¢) the cash is lowest Jan 21 (day
    // 46): 15,000 + 150,000 − 60,000 − 54 × 161.29 (the goal, and Geico's next
    // cycle from Jan 14, each 5,000 ÷ 31) − 46 × 2,903 = −37,247.7¢, a
    // cushion: 37,248 ÷ 47 days to Jan 22 = 792.5 → 793¢ a day, ready Jan 22.
    // 2,903 − 793 = 2,110¢; the look-ahead, 96,290.3 ÷ 46 = 2,093.3 → 2,093¢, is lower. (The fixed month
    // end gave $18.50; the days left in December, $14.80.)
    const low = avery([geico("2026-12-07")], { accounts: [{ kind: "cash", counted: true, balanceCents: 15_000 }], savingsMonthlyCents: 5_000 });
    expect(low).toMatchObject({ dailyCents: 2_093, limitedBy: "safety", cushion: { neededCents: 37_248, dailyCents: 793, readyBy: "2027-01-22" } });
    // $200: 32,248 ÷ 47 = 686.1 → 687¢; the look-ahead 101,290.3 ÷ 46 = 2,201.96 → 2,201¢.
    const more = avery([geico("2026-12-07")], { accounts: [{ kind: "cash", counted: true, balanceCents: 20_000 }], savingsMonthlyCents: 5_000 });
    expect(more).toMatchObject({ dailyCents: 2_201, limitedBy: "safety", cushion: { neededCents: 32_248, dailyCents: 687, readyBy: "2027-01-22" } });
  });

  it("a bill every 3 months: a third of it a month", () => {
    // $45 every 3 months: 4,500 ÷ 3 = 1,500¢ a month. (100,000 − 1,500) ÷ 31 = 3,177.4 → 3,177¢.
    const water: LongBill = { key: "quarterly:city water", name: "City Water", amountCents: 4_500, cadence: "quarterly", nextDue: "2027-03-02", lastSeen: "2026-12-01", since: "2026-12-02", categoryDetailed: "RENT_AND_UTILITIES_WATER" };
    const result = avery([water]);
    expect(result).toMatchObject({ longBillsMonthlyCents: 1_500, paceDailyCents: 3_177 });
    // Dec 2 through Mar 2: 91 days, 4,500 ÷ 91 = 49.5 → 50¢ a day.
    expect(result.longBills[0].dailyCents).toBe(50);
  });

  it("past its due date: kept in the pace up to 30 days, then gone", () => {
    expect(LONG_LATE_DAYS).toBe(30);
    const late = avery([geico("2026-01-15", { nextDue: "2026-12-01" })]);
    expect(late).toMatchObject({ longBillsMonthlyCents: 5_000, longBills: [{ dailyCents: 0 }] });
    expect(avery([geico("2026-01-15", { nextDue: "2026-11-06" })])).toMatchObject({ longBillsMonthlyCents: 0, longBills: [] });
  });

  it("past its due date with no payment seen: held today in full (audit, Dec 8); a payment within its share pays it", () => {
    // Due Dec 1, not paid by Dec 7: $600 is still owed, so it is taken today.
    // Before, it was dropped the day after its due date and a student spent it.
    const unpaid = avery([geico("2026-01-15", { nextDue: "2026-12-01" })], { payments: [] });
    const none = avery(undefined, { payments: [] });
    expect(unpaid.heldInWindowCents - none.heldInWindowCents).toBe(60_000);
    // $640 paid Nov 28 (within 35% of $600, 3 days early): nothing held.
    const paid = avery([geico("2026-01-15", { nextDue: "2026-12-01" })], {
      payments: [{ postedOn: "2026-11-28", amountCents: 64_000, category: "GENERAL_SERVICES", categoryDetailed: "GENERAL_SERVICES_INSURANCE" }],
    });
    expect(paid.heldInWindowCents).toBe(none.heldInWindowCents);
    // A $640 grocery run is not the insurance: still held.
    const groceries = avery([geico("2026-01-15", { nextDue: "2026-12-01" })], {
      payments: [{ postedOn: "2026-11-28", amountCents: 64_000, category: "FOOD_AND_DRINK", categoryDetailed: "FOOD_AND_DRINK_GROCERIES" }],
    });
    expect(groceries.heldInWindowCents - none.heldInWindowCents).toBe(60_000);
  });

  // The audit's life (probe2, Dec 8): $600 every two weeks from Dec 4, rent
  // $500 on the 1st, $950 on Nov 25, a yearly $900 Geico first found that day,
  // due Dec 10. Spending exactly the number every day, Geico taken off the
  // cash on the day it posts and out of the reading from then on. Before:
  // the walk set aside $56.25 a day from today and counted the $787.50 set
  // aside by Dec 9 as spendable: $20.55 a day all December and −$84.95 on
  // Dec 10. Now no day ends below $0, on time or 6 days late.
  const geicoLife = (postOn: string) => {
    const bill: LongBill = { key: "annual:geico", name: "Geico", amountCents: 90_000, cadence: "annual", nextDue: "2026-12-10", lastSeen: "2025-12-10", since: "2026-11-25", categoryDetailed: "GENERAL_SERVICES_INSURANCE" };
    const paydays = Array.from({ length: 10 }, (_, k) => addDays("2026-12-04", 14 * k));
    const rentPaid: Payment = { postedOn: "2026-12-01", amountCents: 50_000, category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_RENT" };
    let cash = 95_000;
    let spent = 0;
    let lowest = Infinity;
    for (let t = 0; t < 40; t += 1) {
      const today = addDays("2026-11-25", t);
      if (today.endsWith("-01")) [cash, spent] = [cash - 50_000, 0];
      if (paydays.includes(today)) cash += 60_000;
      if (today === postOn) cash -= 90_000;
      const stream: IncomeStream = { key: "k", name: "Job", familySupport: false, amountCents: 60_000, nextDate: paydays.find((date) => date > today)!, cadence: "biweekly" };
      const plan = planSafeToSpend({
        today, accounts: [{ kind: "cash", counted: true, balanceCents: cash }], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 50_000, dueDay: 1 }], savingsMonthlyCents: 0,
        income: [stream], monthIncome: [stream], spentThisMonthCents: spent, longBills: today >= postOn ? [] : [bill],
        payments: today >= "2026-12-01" && today <= "2026-12-11" ? [rentPaid] : [],
      });
      cash -= plan.dailyCents;
      spent += plan.dailyCents;
      lowest = Math.min(lowest, cash);
    }
    return lowest;
  };

  it("a yearly bill found 16 days before it is due never takes a student below $0, paid on time or late", () => {
    expect(geicoLife("2026-12-10")).toBeGreaterThanOrEqual(0);
    expect(geicoLife("2026-12-16")).toBeGreaterThanOrEqual(0);
  });

  it("a bill the student answered for is not counted twice", () => {
    // Tuition every 6 months is the tuition answer (GENERAL_SERVICES_EDUCATION).
    const tuition: LongBill = { key: "semiannual:bu", name: "Boston University", amountCents: 300_000, cadence: "semiannual", nextDue: "2027-01-10", lastSeen: "2026-07-12", since: "2026-07-13", categoryDetailed: "GENERAL_SERVICES_EDUCATION" };
    expect(avery([tuition], { bills: [{ bill: "tuition", coveredBy: "me", monthlyCents: 50_000, dueDay: null }] }).longBills).toEqual([]);
  });

  it("income unknown: none counted, as found bills", () => {
    expect(avery([geico("2026-01-15")], { incomeRead: "failed" }).longBillsMonthlyCents).toBe(0);
  });

  it("its payment is not spending over pace", () => {
    // Paid $610 on Jan 12, before the next reading: within 35% of $600, 1 day before Jan 13.
    const rows = [{ postedOn: "2027-01-12", amountCents: 61_000, category: "GENERAL_SERVICES", categoryDetailed: "GENERAL_SERVICES_INSURANCE", inSpending: true }];
    expect(spentThisMonth(rows, [], [], [geico("2026-01-15")])).toBe(0);
    expect(spentThisMonth(rows, [])).toBe(61_000);
  });
});
