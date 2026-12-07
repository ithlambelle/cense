// Created with Claude Code (2026-12-07). Bills every 3, 6 or 12 months found
// in 2 years of transactions (Ben approved, Dec 7), and how safe to spend sets
// each aside a little every day until it is due. Arithmetic beside each number.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { RecurringTransaction } from "@/lib/budget/recurring";
import { findLongCycleBills, LONG_CADENCES, LONG_READ_DAYS, longBillsFromJson } from "./long-bills";
import { planHeadline } from "./copy";
import { LONG_AMOUNT_SHARE, LONG_LATE_DAYS, LONG_LOOSE_AMOUNT_SHARE, planSafeToSpend, spentThisMonth, type IncomeStream, type LongBill, type PlanInput } from "./plan";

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

  it("an annual $600 insurance is $50 a month in the pace and set aside every day until it is due", () => {
    // Pace: (1,000 − 600 ÷ 12) ÷ 30.4 = 95,000 ÷ 30.4 = 3,125¢ (before: 3,289¢).
    const before = avery(undefined);
    const result = avery([geico("2026-01-15")]);
    expect(before.paceDailyCents).toBe(3_289);
    expect(result).toMatchObject({ longBillsMonthlyCents: 5_000, leftMonthlyCents: 95_000, paceDailyCents: 3_125 });
    // Set aside since the day after it was paid, Jan 15, through Jan 13: 364
    // days, so 60,000 ÷ 364 = 164.8 → 165¢ a day today.
    expect(result.longBills).toEqual([{ name: "Geico", cadence: "annual", amountCents: 60_000, nextDue: "2027-01-13", monthlyCents: 5_000, dailyCents: 165 }]);
    // The look-ahead takes it every day: the window, Dec 7 through Jan 22 (47
    // days: 35, then on to the payday after), holds 38 days to Jan 13 at
    // 164.84¢ and 9 after it at 5,000 ÷ 30.4 = 164.47¢: 6,263.74 + 1,480.26 = 7,744¢.
    expect(result.windowEnd).toBe("2027-01-22");
    expect(result.heldInWindowCents - before.heldInWindowCents).toBe(7_744);
  });

  it("found for the first time a month before it is due: its amount ÷ the days left", () => {
    // Since Dec 7 through Jan 13: 38 days, 60,000 ÷ 38 = 1,578.9 → 1,579¢ a day.
    // The pace is unchanged ($50 a month); the look-ahead takes the catch-up.
    const result = avery([geico("2026-12-07")]);
    expect(result.longBills[0].dailyCents).toBe(1_579);
    expect(result.paceDailyCents).toBe(3_125);
    // With $100 until Friday's $500: the 1,578.9¢ a day is taken from the cash
    // too, so the tightest day is Dec 10 (day 4): (10,000 − 4 × 1,578.95) ÷ 4
    // = 921.05 → 921¢, under the pace: the look-ahead is the number.
    const low = avery([geico("2026-12-07")], { accounts: [{ kind: "cash", counted: true, balanceCents: 10_000 }] });
    expect(low).toMatchObject({ limitedBy: "safety", dailyCents: 921, lookAhead: { through: "2026-12-10", days: 4 } });
  });

  it("when it is what holds the number down, the line names it, not the savings goal", () => {
    // $550, a $50 goal, Geico found today (1,578.95¢ a day to Jan 13, then its
    // next cycle's 164.47¢). The goal is 164.47¢ a day. Tightest Jan 21 (46
    // days, the day before Jan 22's pay), three paychecks in: set aside 38 ×
    // 1,578.95 + 8 × 164.47 + 46 × 164.47 = 68,881.6¢, so (55,000 + 150,000 −
    // 68,881.6) ÷ 46 = 2,959.1 → 2,959¢, a cent under the pace (90,000 ÷ 30.4
    // = 2,960.5 → 2,960¢).
    const result = avery([geico("2026-12-07")], { accounts: [{ kind: "cash", counted: true, balanceCents: 55_000 }], savingsMonthlyCents: 5_000 });
    expect(result).toMatchObject({ limitedBy: "safety", dailyCents: 2_959, cushion: null, lookAhead: { through: "2027-01-21", days: 46, payInCents: 150_000, leftCents: 136_118 } });
    expect(planHeadline(result)).toBe("Keeping $600 for Geico on Jan 13");
  });

  it("more cash never lowers the number (review of phase 2, Dec 7: $150 gave $18.50, $200 gave $15.57)", () => {
    // $150: at the pace (2,960.5¢) the cash is lowest Jan 21 at −$400.66, a
    // cushion: 40,066 ÷ 25 days left in December = 1,602.6, over half the
    // pace (1,480¢), so 1,480¢ a day, ready Jan 3 (27.1 → 28 days). 2,960 −
    // 1,480 = 1,480¢. The fixed month end gave Jan 31 here and $18.50.
    const low = avery([geico("2026-12-07")], { accounts: [{ kind: "cash", counted: true, balanceCents: 15_000 }], savingsMonthlyCents: 5_000 });
    expect(low).toMatchObject({ dailyCents: 1_480, limitedBy: "pace", cushion: { neededCents: 40_066, dailyCents: 1_480, readyBy: "2027-01-03" } });
    // $200: 35,066 ÷ 25 = 1,402.6 → 1,403¢, ready Dec 31. 2,960 − 1,403 = 1,557¢.
    const more = avery([geico("2026-12-07")], { accounts: [{ kind: "cash", counted: true, balanceCents: 20_000 }], savingsMonthlyCents: 5_000 });
    expect(more).toMatchObject({ dailyCents: 1_557, limitedBy: "pace", cushion: { neededCents: 35_066, dailyCents: 1_403, readyBy: "2026-12-31" } });
  });

  it("a bill every 3 months: a third of it a month", () => {
    // $45 every 3 months: 4,500 ÷ 3 = 1,500¢ a month. (100,000 − 1,500) ÷ 30.4 = 3,240.1 → 3,240¢.
    const water: LongBill = { key: "quarterly:city water", name: "City Water", amountCents: 4_500, cadence: "quarterly", nextDue: "2027-03-02", lastSeen: "2026-12-01", since: "2026-12-02", categoryDetailed: "RENT_AND_UTILITIES_WATER" };
    const result = avery([water]);
    expect(result).toMatchObject({ longBillsMonthlyCents: 1_500, paceDailyCents: 3_240 });
    // Dec 2 through Mar 2: 91 days, 4,500 ÷ 91 = 49.5 → 50¢ a day.
    expect(result.longBills[0].dailyCents).toBe(50);
  });

  it("past its due date: not set aside, kept in the pace up to 30 days, then gone", () => {
    expect(LONG_LATE_DAYS).toBe(30);
    const late = avery([geico("2026-01-15", { nextDue: "2026-12-01" })]);
    expect(late).toMatchObject({ longBillsMonthlyCents: 5_000, longBills: [{ dailyCents: 0 }] });
    expect(avery([geico("2026-01-15", { nextDue: "2026-11-06" })])).toMatchObject({ longBillsMonthlyCents: 0, longBills: [] });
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
