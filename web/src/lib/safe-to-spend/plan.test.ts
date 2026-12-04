// Created with Claude Code (2026-12-04). Safe to spend v2's planner, checked
// by hand. Every expected number has its arithmetic beside it. Shorthand:
// "s" is the savings goal taken a day (monthly ÷ 30.4), and a look-ahead
// bound on day k is (cash − cards + money in − bills so far − k × s) ÷ k,
// with today as day 1. The safe number is the smallest bound; the number is
// the smaller of that and the pace, rounded down to the cent.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { detectRecurringTransactions, type RecurringTransaction } from "@/lib/budget/recurring";
import { addDays, datesOnDay } from "@/lib/reminders/schedule";

import type { BillAnswer } from "./compute";
import {
  DAYS_PER_MONTH,
  incomeStreams,
  LOOKAHEAD_DAYS,
  paydaysBetween,
  planSafeToSpend,
  spentThisMonth,
  type IncomeStream,
  type PlanInput,
} from "./plan";

const cash = (balanceCents: number) => ({ kind: "cash" as const, counted: true, balanceCents });
const due = (bill: BillAnswer["bill"], monthlyCents: number, dueDay: number | null): BillAnswer => ({ bill, coveredBy: "me", monthlyCents, dueDay });
const plan = (input: Partial<PlanInput> & Pick<PlanInput, "today">) =>
  planSafeToSpend({ accounts: [], bills: [], savingsMonthlyCents: 0, income: [], spentThisMonthCents: null, ...input });

it("keeps the open constants where Ben can change them", () => {
  expect(DAYS_PER_MONTH).toBe(30.4);
  expect(LOOKAHEAD_DAYS).toBe(35);
});

// Maya: $500 every other Friday (Dec 11, Dec 25, Jan 8 ...), rent $500 on the
// 1st, phone $40 on the 15th, saves $50 a month.
// Income = 2 × $500 = $1,000 a month. Left = 1,000 − 540 − 50 = $410.
// Pace = 41,000¢ ÷ 30.4 = 1,348.68¢ → $13.48 a day. s = 5,000 ÷ 30.4 = 164.47¢.
describe("Maya, paid every two weeks", () => {
  const job = (nextDate: string): IncomeStream => ({ name: "Campus cafe", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate });
  const maya = (today: string, checking: number, nextDate: string) =>
    plan({ today, accounts: [cash(checking)], bills: [due("rent", 50_000, 1), due("phone", 4_000, 15)], savingsMonthlyCents: 5_000, income: [job(nextDate)] });

  it("Dec 4, $620 in checking: the pace, and the cash beyond the cushion shown, not spent", () => {
    const result = maya("2026-12-04", 62_000, "2026-12-11");
    expect(result).toMatchObject({
      incomeFound: true,
      incomeMonthlyCents: 100_000,
      billsMonthlyCents: 54_000,
      leftMonthlyCents: 41_000,
      paceDailyCents: 1_348,
      // Day 35 is Jan 7; the first payday on or after it is Fri Jan 8: 36 days.
      windowEnd: "2027-01-08",
      windowDays: 36,
      // Tightest day Jan 7 (day 35, the day before Jan 8's pay):
      // 620 + 500 + 500 − 40 − 500 = $1,080; (108,000 − 35 × 164.47) ÷ 35 = 2,921.2¢.
      safetyDailyCents: 2_921,
      dailyCents: 1_348,
      limitedBy: "pace",
      protecting: null,
      // Spending the pace, the lowest balance is Dec 10, before the first pay:
      // 62,000 − 7 × (1,348.68 + 164.47) = 51,407.9¢.
      beyondCushionCents: 51_407,
      // Phone Dec 15 + rent Jan 1 = $540; savings 36 × 164.47 = 5,921.05 → 5,922¢.
      heldInWindowCents: 59_922,
    });
    expect(result.streams).toEqual([
      { name: "Campus cafe", familySupport: false, cadence: "biweekly", amountCents: 50_000, paychecksPerMonth: 2, monthlyCents: 100_000, nextPayday: "2026-12-11" },
    ]);
  });

  it("Dec 31, $560 after overspending: lowered to keep rent on Jan 1 covered", () => {
    const result = maya("2026-12-31", 56_000, "2027-01-08");
    // Day 35 is Feb 3; the first payday on or after it is Feb 5: 37 days.
    expect(result.windowEnd).toBe("2027-02-05");
    expect(result.windowDays).toBe(37);
    // Jan 7 (day 8, before Jan 8's pay): (56,000 − 50,000 − 8 × 164.47) ÷ 8 = 585.5¢.
    // Jan 1 (day 2): (6,000 − 328.9) ÷ 2 = 2,835¢. Feb 4 (day 36): (6,000 + 50,000
    // − 4,000 + 50,000 − 50,000 − 36 × 164.47) ÷ 36 = 1,279.9¢. All above 585.5.
    expect(result).toMatchObject({
      safetyDailyCents: 585,
      dailyCents: 585,
      limitedBy: "safety",
      protecting: { kind: "bill", bill: "rent", amountCents: 50_000, date: "2027-01-01" },
      beyondCushionCents: null,
    });
  });

  it("Jan 8, payday posted, $560: back on the pace with a small cushion", () => {
    const result = maya("2027-01-08", 56_000, "2027-01-22");
    // Day 35 is Feb 11; the first payday on or after it is Feb 19: 43 days.
    expect(result.windowEnd).toBe("2027-02-19");
    // Feb 4 (day 28): (56,000 − 4,000 + 50,000 − 50,000 − 28 × 164.47) ÷ 28 = 1,692.7¢.
    expect(result.safetyDailyCents).toBe(1_692);
    expect(result.dailyCents).toBe(1_348);
    // Lowest balance at the pace, Feb 4: 52,000 − 28 × 1,513.16 = 9,631.6¢.
    expect(result.beyondCushionCents).toBe(9_631);
  });
});

// Jordan: gig payouts at no regular interval, rent $600 on the 1st, $900 in checking.
describe("Jordan, gig pay with no schedule", () => {
  const payouts: [string, number][] = [
    ["2026-09-03", 4_200], ["2026-09-12", 8_800], ["2026-09-17", 3_100], ["2026-10-01", 12_500],
    ["2026-10-04", 2_900], ["2026-10-19", 7_400], ["2026-11-02", 5_600], ["2026-11-06", 9_900],
    ["2026-11-21", 3_800], ["2026-12-01", 6_100],
  ];
  const rows: RecurringTransaction[] = payouts.map(([posted_on, cents]) => ({
    transaction_id: `gig:${posted_on}`, account_id: "checking", posted_on, amount_cents: -cents, pending: false,
    category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: "DoorDash",
  }));

  it("the detector finds no paycheck, so no income is assumed", () => {
    expect(incomeStreams(detectRecurringTransactions(rows, "2026-12-04"))).toEqual([]);
  });

  it("the number comes from the look-ahead alone: cash minus the window's bills, spread over it", () => {
    const result = plan({
      today: "2026-12-04",
      accounts: [cash(90_000)],
      bills: [due("rent", 60_000, 1)],
      income: incomeStreams(detectRecurringTransactions(rows, "2026-12-04")),
      spentThisMonthCents: 5_000,
    });
    // No income: 35 days, Dec 4 to Jan 7. (90,000 − 60,000) ÷ 35 = 857.1¢.
    expect(result).toMatchObject({
      incomeFound: false,
      limitedBy: "no_income",
      leftMonthlyCents: null,
      paceDailyCents: null,
      windowEnd: "2027-01-07",
      windowDays: 35,
      heldInWindowCents: 60_000,
      windowLeftCents: 30_000,
      dailyCents: 857,
      protecting: { kind: "bill", bill: "rent", amountCents: 60_000, date: "2027-01-01" },
      beyondCushionCents: null,
      // No pace to be over.
      overPaceCents: null,
    });
  });

  it("is $0 and names the bill when the cash cannot cover it", () => {
    const result = plan({ today: "2026-12-04", accounts: [cash(40_000)], bills: [due("rent", 60_000, 1)] });
    expect(result).toMatchObject({ dailyCents: 0, windowLeftCents: -20_000, protecting: { bill: "rent", date: "2027-01-01" } });
  });
});

// Sam: $1,000 on the 1st and 15th, rent $700 on the 1st, saves $100 a month,
// $15,500 counted (checking and a cash management account), $20,000 in a
// savings account that is not counted.
describe("Sam, a big cushion", () => {
  const sam = (spentThisMonthCents: number | null) =>
    plan({
      today: "2026-12-04",
      accounts: [cash(50_000), cash(1_500_000), { kind: "other", counted: false, balanceCents: 2_000_000 }],
      bills: [due("rent", 70_000, 1)],
      savingsMonthlyCents: 10_000,
      income: [{ name: "Payroll", familySupport: false, amountCents: 100_000, cadence: "semimonthly", paydayDays: [1, 15], nextDate: "2026-12-15" }],
      spentThisMonthCents,
    });

  it("lives on income: about $39 a day, and the rest of the cash is named, not counted", () => {
    const result = sam(null);
    // Income 2 × $1,000 = $2,000. Left 2,000 − 700 − 100 = $1,200.
    // Pace 120,000 ÷ 30.4 = 3,947.4¢ → $39.47.
    expect(result).toMatchObject({ cashCents: 1_550_000, incomeMonthlyCents: 200_000, leftMonthlyCents: 120_000, paceDailyCents: 3_947, dailyCents: 3_947, limitedBy: "pace" });
    // Window Dec 4 to Jan 15 (the first payday on or after Jan 7): 43 days.
    // At the pace a day costs 3,947.37 + 328.95 (savings) = 4,276.32¢. Lowest
    // balance Jan 14 (day 42): 1,550,000 + 100,000 + 100,000 − 70,000
    // − 42 × 4,276.32 = 1,500,394.7¢: $15,003 beyond the cushion.
    expect(result.windowEnd).toBe("2027-01-15");
    expect(result.beyondCushionCents).toBe(1_500_394);
  });

  it("over pace this month: spending since the 1st against the pace, never below $0", () => {
    // Dec 4 is day 4: 4 × 3,947.37 = 15,789.5¢ of pace. $300 spent: 14,210.5¢ over.
    expect(sam(30_000).overPaceCents).toBe(14_210);
    // $100 spent is under the pace: $0 over, never negative.
    expect(sam(10_000).overPaceCents).toBe(0);
    // Over pace never lowers the number on a big cushion (living on income).
    expect(sam(300_000).dailyCents).toBe(3_947);
  });
});

describe("schedules", () => {
  it("twice a month on the 15th and the last day, through February", () => {
    const stream: IncomeStream = { name: "Payroll", familySupport: false, amountCents: 60_000, cadence: "semimonthly", paydayDays: [15, "last"], nextDate: "2027-02-15" };
    expect(paydaysBetween(stream, "2027-02-10", "2027-03-31")).toEqual(["2027-02-15", "2027-02-28", "2027-03-15", "2027-03-31"]);
    const result = plan({
      today: "2027-02-10",
      accounts: [cash(30_000)],
      // Phone on the 31st falls on Feb 28.
      bills: [due("rent", 80_000, 1), due("phone", 4_000, 31)],
      income: [stream],
    });
    // Income 2 × $600 = $1,200. Left 1,200 − 840 = $360. Pace 36,000 ÷ 30.4 = 1,184.2¢.
    // Day 35 is Mar 16; the first payday on or after it is Mar 31: 50 days.
    // Bounds: Feb 14 (day 5) 30,000 ÷ 5 = 6,000; Mar 1 (day 20) (30,000 + 60,000
    // + 60,000 − 4,000 − 80,000) ÷ 20 = 3,300; Mar 14 (day 33) 66,000 ÷ 33 = 2,000.
    expect(result).toMatchObject({ paceDailyCents: 1_184, windowEnd: "2027-03-31", windowDays: 50, safetyDailyCents: 2_000, dailyCents: 1_184, heldInWindowCents: 88_000 });
  });

  it("weekly pay counts 4 paychecks a month, a rent day that is also payday included", () => {
    const result = plan({
      today: "2026-12-04",
      accounts: [cash(20_000)],
      bills: [due("rent", 50_000, 1)],
      income: [{ name: "Shifts", familySupport: false, amountCents: 15_000, cadence: "weekly", nextDate: "2026-12-11" }],
    });
    // Income 4 × $150 = $600, never 52 ÷ 12. Pace (600 − 500) ÷ 30.4 = 328.9¢.
    // Window to Fri Jan 8 (36 days). Jan 1 is a Friday: $150 lands as $500 leaves.
    // Jan 7 (day 35): (20,000 + 4 × 15,000 − 50,000) ÷ 35 = 857.1¢ (Jan 1, day 29: 30,000 ÷ 29 = 1,034.5).
    expect(result).toMatchObject({ incomeMonthlyCents: 60_000, paceDailyCents: 328, windowEnd: "2027-01-08", safetyDailyCents: 857, dailyCents: 328 });
  });

  it("monthly pay with rent the same day: the paycheck covers it", () => {
    const stream: IncomeStream = { name: "Payroll", familySupport: false, amountCents: 120_000, cadence: "monthly", nextDate: "2027-01-01" };
    const result = plan({ today: "2026-12-31", accounts: [cash(4_000)], bills: [due("rent", 70_000, 1)], income: [stream] });
    // Pace (1,200 − 700) ÷ 30.4 = 1,644.7¢. Window Dec 31 to Mar 1 (day 35 is
    // Feb 3). Bounds: Dec 31 4,000 ÷ 1; Jan 1 (4,000 + 120,000 − 70,000) ÷ 2 =
    // 27,000; Jan 31 54,000 ÷ 32 = 1,687.5; Feb 28 104,000 ÷ 60 = 1,733.3.
    expect(result).toMatchObject({ windowEnd: "2027-03-01", safetyDailyCents: 1_687, paceDailyCents: 1_644, dailyCents: 1_644, limitedBy: "pace" });
  });

  it("a paycheck not posted yet today is not counted, so rent due today with an empty account is $0", () => {
    const stream: IncomeStream = { name: "Payroll", familySupport: false, amountCents: 120_000, cadence: "monthly", nextDate: "2027-01-01" };
    const result = plan({ today: "2027-01-01", accounts: [cash(4_000)], bills: [due("rent", 70_000, 1)], income: [stream] });
    // Day 1: 4,000 − 70,000 is below zero.
    expect(result).toMatchObject({ dailyCents: 0, limitedBy: "safety", protecting: { kind: "bill", bill: "rent", date: "2027-01-01" } });
  });

  it("monthly pay on the last day of the month keeps the month's end", () => {
    const stream: IncomeStream = { name: "Payroll", familySupport: false, amountCents: 1_000, cadence: "monthly", nextDate: "2027-01-31" };
    expect(paydaysBetween(stream, "2027-01-01", "2027-04-30")).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });

  it("two incomes: family money counts, and the window follows the bigger one", () => {
    const result = plan({
      today: "2026-12-04",
      accounts: [cash(30_000)],
      bills: [due("rent", 60_000, 1)],
      income: [
        { name: "Family support", familySupport: true, amountCents: 40_000, cadence: "monthly", nextDate: "2027-01-01" },
        { name: "Library", familySupport: false, amountCents: 30_000, cadence: "biweekly", nextDate: "2026-12-11" },
      ],
    });
    // Income 400 + 2 × 300 = $1,000. Main: the library job ($600 a month), so the
    // window ends on its first payday on or after Jan 7: Jan 8.
    expect(result).toMatchObject({ incomeMonthlyCents: 100_000, windowEnd: "2027-01-08" });
    expect(result.streams.map((stream) => stream.familySupport)).toEqual([true, false]);
  });

  it("bills and savings above income: $0 a day, the shortfall shown as a negative month", () => {
    const result = plan({
      today: "2026-12-04",
      accounts: [cash(500_000)],
      bills: [due("rent", 90_000, 1)],
      income: [{ name: "Job", familySupport: false, amountCents: 40_000, cadence: "biweekly", nextDate: "2026-12-11" }],
    });
    expect(result).toMatchObject({ leftMonthlyCents: -10_000, paceDailyCents: 0, dailyCents: 0, limitedBy: "pace" });
  });

  it("subtracts card balances up front and names them when nothing else comes first", () => {
    const result = plan({ today: "2026-12-04", accounts: [cash(10_000), { kind: "card", counted: null, balanceCents: 30_000 }] });
    expect(result).toMatchObject({ cardCents: 30_000, dailyCents: 0, protecting: { kind: "cards", amountCents: 30_000 } });
  });

  it("spreads a bill with no date (tuition) and the savings goal day by day", () => {
    const result = plan({ today: "2026-12-04", accounts: [cash(100_000)], bills: [due("tuition", 30_400, null)], savingsMonthlyCents: 3_040 });
    // 33,440 ÷ 30.4 = 1,100¢ a day for 35 days = 38,500. (100,000 − 38,500) ÷ 35 = 1,757.1¢.
    expect(result).toMatchObject({ heldInWindowCents: 38_500, windowLeftCents: 61_500, dailyCents: 1_757 });
  });
});

describe("spentThisMonth", () => {
  const row = (category: string | null, categoryDetailed: string | null, outCents: number, inCents = 0) => ({ category, categoryDetailed, outCents, inCents });
  it("counts spending outside the bills the student pays, refunds subtracted", () => {
    const bills = [due("rent", 50_000, 1), due("groceries", 20_000, null), { bill: "phone" as const, coveredBy: "family" as const, monthlyCents: null, dueDay: null }];
    expect(
      spentThisMonth(
        [
          row("FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT", 6_000, 1_000), // eating out, $10 refunded: 5,000
          row("RENT_AND_UTILITIES", "RENT_AND_UTILITIES_RENT", 50_000), // rent: budgeted
          row("FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES", 9_000), // groceries: budgeted
          row("RENT_AND_UTILITIES", "RENT_AND_UTILITIES_TELEPHONE", 4_000), // family pays the phone: counts
          row("LOAN_PAYMENTS", "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", 30_000), // a card payment is not spending
          row("INCOME", "INCOME_WAGES", 0, 50_000), // income is not a refund
        ],
        bills,
      ),
    ).toBe(9_000);
  });
  it("is never below $0", () => {
    expect(spentThisMonth([row("GENERAL_MERCHANDISE", "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES", 0, 4_000)], [])).toBe(0);
  });
});

// Properties, over six simulated months. The student spends exactly the
// number every day, paychecks land on their dates, bills leave on theirs and
// the savings goal leaves a little each day (as the walk assumes).
type Sim = { name: string; checking: number; bills: BillAnswer[]; savings: number; income: IncomeStream[] };

function simulate({ checking, bills, savings, income }: Sim, from: string, days: number) {
  let balance = checking;
  let streams = income;
  const out: { date: string; dailyCents: number; balance: number }[] = [];
  for (let d = 0; d < days; d += 1) {
    const today = addDays(from, d);
    // Paychecks dated today post in the morning; the detector then expects the next one.
    streams = streams.map((stream) => {
      const posted = paydaysBetween(stream, addDays(today, -1), today);
      if (posted.length === 0) return stream;
      balance += stream.amountCents;
      return { ...stream, nextDate: paydaysBetween(stream, today, addDays(today, 62))[0] };
    });
    const result = planSafeToSpend({ today, accounts: [cash(Math.floor(balance))], bills, savingsMonthlyCents: savings, income: streams, spentThisMonthCents: null });
    for (const answer of bills) {
      if (answer.dueDay !== null && datesOnDay(answer.dueDay, today, today).length > 0) balance -= answer.monthlyCents ?? 0;
    }
    const undated = bills.filter((answer) => answer.dueDay === null).reduce((sum, answer) => sum + (answer.monthlyCents ?? 0), 0);
    balance -= result.dailyCents + (undated + savings) / DAYS_PER_MONTH;
    out.push({ date: today, dailyCents: result.dailyCents, balance });
  }
  return out;
}

const SIMS: Sim[] = [
  { name: "Maya, every two weeks", checking: 62_000, bills: [due("rent", 50_000, 1), due("phone", 4_000, 15)], savings: 5_000,
    income: [{ name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate: "2026-12-11" }] },
  { name: "twice a month, 1st and 15th", checking: 40_000, bills: [due("rent", 70_000, 1), due("phone", 4_500, 20)], savings: 10_000,
    income: [{ name: "Job", familySupport: false, amountCents: 60_000, cadence: "semimonthly", paydayDays: [1, 15], nextDate: "2026-12-15" }] },
  { name: "twice a month, 15th and last", checking: 30_000, bills: [due("rent", 80_000, 1), due("phone", 4_000, 31)], savings: 0,
    income: [{ name: "Job", familySupport: false, amountCents: 60_000, cadence: "semimonthly", paydayDays: [15, "last"], nextDate: "2026-12-15" }] },
  { name: "weekly", checking: 20_000, bills: [due("rent", 50_000, 1), due("groceries", 12_000, null)], savings: 2_000,
    income: [{ name: "Shifts", familySupport: false, amountCents: 18_000, cadence: "weekly", nextDate: "2026-12-11" }] },
  { name: "monthly family money and a biweekly job", checking: 80_000, bills: [due("rent", 65_000, 5), due("tuition", 25_000, null)], savings: 5_000,
    income: [
      { name: "Family support", familySupport: true, amountCents: 60_000, cadence: "monthly", nextDate: "2026-12-28" },
      { name: "Library", familySupport: false, amountCents: 25_000, cadence: "biweekly", nextDate: "2026-12-18" },
    ] },
];

describe("properties over six months", () => {
  it.each(SIMS)("$name: spending exactly the number never takes a day below $0", (sim) => {
    for (const day of simulate(sim, "2026-12-04", 182)) expect(day.balance, day.date).toBeGreaterThanOrEqual(-1e-6);
  });

  it.each(SIMS)("$name: the number never moves more than $3 overnight", (sim) => {
    const days = simulate(sim, "2026-12-04", 182);
    for (let d = 1; d < days.length; d += 1) {
      expect(Math.abs(days[d].dailyCents - days[d - 1].dailyCents), days[d].date).toBeLessThanOrEqual(300);
    }
  });

  it("with no income, spending exactly the number covers every bill in the look-ahead, then reaches $0", () => {
    // No money comes in, so the cash is spread over each 35-day window and
    // runs down. Every bill inside the first window is covered; after that the
    // number falls toward $0 and says so, because nothing is assumed to come.
    const sim: Sim = { name: "no income", checking: 400_000, bills: [due("rent", 60_000, 1), due("phone", 4_000, 12)], savings: 5_000, income: [] };
    const days = simulate(sim, "2026-12-04", 182);
    for (const day of days.slice(0, LOOKAHEAD_DAYS)) expect(day.balance, day.date).toBeGreaterThanOrEqual(-1e-6);
    for (let d = 1; d < days.length; d += 1) expect(days[d].dailyCents).toBeLessThanOrEqual(days[d - 1].dailyCents + 1);
    expect(days[days.length - 1].dailyCents).toBe(0);
  });

  it("random students: never below $0 when the first day can be covered", () => {
    let seed = 7;
    const random = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648);
    const pick = <T,>(values: readonly T[]) => values[Math.floor(random() * values.length)];
    for (let run = 0; run < 60; run += 1) {
      const cadence = pick(["weekly", "biweekly", "semimonthly", "monthly"] as const);
      const amountCents = 10_000 + Math.floor(random() * 90_000);
      const from = addDays("2026-11-01", Math.floor(random() * 120));
      const nextDate = addDays(from, 1 + Math.floor(random() * (cadence === "weekly" ? 6 : 13)));
      const stream: IncomeStream =
        cadence === "semimonthly"
          ? { name: "Job", familySupport: false, amountCents, cadence, paydayDays: pick([[1, 15], [15, "last"], [5, 20]] as const), nextDate: "" }
          : { name: "Job", familySupport: false, amountCents, cadence, nextDate };
      if (stream.cadence === "semimonthly") stream.nextDate = paydaysBetween(stream, from, addDays(from, 40))[0];
      const monthly = 2 * amountCents * (cadence === "weekly" ? 2 : cadence === "monthly" ? 0.5 : 1);
      const rent = Math.floor(monthly * (0.3 + random() * 0.4));
      const sim: Sim = {
        name: `run ${run}`,
        checking: Math.floor(random() * 150_000),
        bills: [due("rent", rent, 1 + Math.floor(random() * 31)), due("phone", 4_000, 1 + Math.floor(random() * 28))],
        savings: Math.floor(random() * 0.1 * monthly),
        income: [stream],
      };
      const first = planSafeToSpend({ today: from, accounts: [cash(sim.checking)], bills: sim.bills, savingsMonthlyCents: sim.savings, income: [stream], spentThisMonthCents: null });
      if (first.safetyDailyCents === 0 || (first.leftMonthlyCents ?? 0) < 0) continue;
      for (const day of simulate(sim, from, 150)) expect(day.balance, `${sim.name} ${day.date}`).toBeGreaterThanOrEqual(-1e-6);
    }
  });
});

describe("incomeStreams", () => {
  it("keeps income suggestions and their schedule, never bills", () => {
    expect(
      incomeStreams([
        { key: "a", name: "Payroll", kind: "income", amountCents: 60_000, nextDate: "2026-12-15", occurrences: 6, cadence: "semimonthly", paydayDays: [1, 15] },
        { key: "b", name: "Family support", kind: "income", familySupport: true, amountCents: 30_000, nextDate: "2027-01-01", occurrences: 3, cadence: "monthly" },
        { key: "c", name: "Netflix", kind: "bill", amountCents: 1_500, nextDate: "2026-12-20", occurrences: 3, cadence: "monthly" },
      ]),
    ).toEqual([
      { name: "Payroll", familySupport: false, amountCents: 60_000, nextDate: "2026-12-15", cadence: "semimonthly", paydayDays: [1, 15] },
      { name: "Family support", familySupport: true, amountCents: 30_000, nextDate: "2027-01-01", cadence: "monthly" },
    ]);
  });
});
