// Created with Claude Code (2026-12-04).
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { RecurringTransaction } from "@/lib/budget/recurring";

import { addDays } from "@/lib/reminders/schedule";

import { planSafeToSpend } from "./plan";
import { countedAccountIds, incomeFromTransactions, MIN_HISTORY_DAYS, monthIncomeFromTransactions, monthTransactions, recentPayments, withCountedFrom } from "./plan-inputs";

let id = 0;
const row = (posted_on: string, amount_cents: number, overrides: Partial<RecurringTransaction> = {}): RecurringTransaction => ({
  transaction_id: `t${id++}`, account_id: "checking", posted_on, amount_cents, pending: false,
  category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: "Campus Cafe", ...overrides,
});
const pay = ["2026-10-23", "2026-11-06", "2026-11-20"].map((date) => row(date, -50_000));

describe("incomeFromTransactions", () => {
  it("finds the schedule from posted rows", () => {
    expect(incomeFromTransactions(pay, "2026-12-03")).toMatchObject({ incomeRead: "ok", income: [{ cadence: "biweekly", nextDate: "2026-12-04", amountCents: 50_000 }] });
  });

  it("treats a pending paycheck within 2 days of payday as received", () => {
    // Dec 4's paycheck pending on Dec 3: the detector skips pending rows, so
    // without this the bank's available balance and the projection both count it.
    const result = incomeFromTransactions([...pay, row("2026-12-03", -50_000, { pending: true })], "2026-12-03");
    expect(result.income[0].nextDate).toBe("2026-12-18");
  });

  it("is too new right after linking: no rows, or under three weeks of history", () => {
    expect(MIN_HISTORY_DAYS).toBe(21);
    expect(incomeFromTransactions([], "2026-12-03")).toEqual({ income: [], foundBills: [], payments: [], incomeRead: "too_new" });
    // Oldest Nov 20: 13 days. A pending row alone never counts as history.
    expect(incomeFromTransactions([row("2026-11-20", 2_000, { category: "FOOD_AND_DRINK" }), row("2026-10-01", -50_000, { pending: true })], "2026-12-03").incomeRead).toBe("too_new");
    // Oldest Nov 12: 21 days is enough, and no paycheck is no income. The
    // coffee is a payment within the 40 days the planner reads.
    expect(incomeFromTransactions([row("2026-11-12", 2_000, { category: "FOOD_AND_DRINK", category_detailed: "FOOD_AND_DRINK_COFFEE" })], "2026-12-03")).toEqual({
      income: [], foundBills: [], payments: [{ postedOn: "2026-11-12", amountCents: 2_000, category: "FOOD_AND_DRINK", categoryDetailed: "FOOD_AND_DRINK_COFFEE" }], incomeRead: "ok",
    });
  });
});

// Ben, Dec 7 (plan.ts step 8): this month's pace comes from the pay found as
// of the 1st, read from the same rows every day of the month.
describe("monthIncomeFromTransactions", () => {
  // Every two weeks from Sep 11: $400, $400, $300, $450, $420, $500, then Dec 4's $260.
  const amounts = [40_000, 40_000, 30_000, 45_000, 42_000, 50_000, 26_000];
  const pays = amounts.map((amount, k) => row(addDays("2026-09-11", 14 * k), -amount));

  it("a low paycheck on Dec 4 moves today's estimate, never the 1st's", () => {
    // As of Dec 1: the 62 days before Nov 20 (Sep 19 on) hold $400, $300, $450,
    // $420 and $500; five, so the second lowest: $400.
    expect(monthIncomeFromTransactions(pays, "2026-12-03", 124)).toMatchObject([{ cadence: "biweekly", amountCents: 40_000 }]);
    // Dec 5, after Dec 4's $260: today's reading (Oct 3 on: $300, $450, $420,
    // $500, $260) counts the second lowest, $300; the 1st's is still $400.
    expect(incomeFromTransactions(pays, "2026-12-05").income).toMatchObject([{ amountCents: 30_000 }]);
    expect(monthIncomeFromTransactions(pays, "2026-12-05", 124)).toMatchObject([{ amountCents: 40_000 }]);
    // And on the last day of the month, the same.
    expect(monthIncomeFromTransactions(pays, "2026-12-31", 124)).toMatchObject([{ amountCents: 40_000 }]);
  });

  it("reads only the days before the 1st: rows older than the window, pending rows and this month's are left out", () => {
    // 124 days before Dec 1 is Jul 30: a paycheck on Jul 29 is outside.
    const old = [row("2026-07-29", -10_000), ...pays, row("2026-11-30", -90_000, { pending: true })];
    expect(monthIncomeFromTransactions(old, "2026-12-20", 124)).toEqual(monthIncomeFromTransactions(pays, "2026-12-20", 124));
  });

  it("no pay as of the 1st (a new job this month, or too little history then): empty", () => {
    const newJob = ["2026-12-04", "2026-12-18"].map((date) => row(date, -50_000));
    expect(monthIncomeFromTransactions([row("2026-10-01", 2_000, { category: "FOOD_AND_DRINK" }), ...newJob], "2026-12-20", 124)).toEqual([]);
    expect(monthIncomeFromTransactions(newJob, "2026-12-20", 124)).toEqual([]);
  });
});

// Audit of #191 (Dec 4): the number is built on income, so an ordinary pay
// irregularity must never make the paycheck disappear (lenientIncome), while
// gig pay with no schedule still finds none (Jordan, plan.test.ts).
describe("pay that is a little irregular is still pay", () => {
  it("one holiday-delayed weekly paycheck (Fri Dec 25 posted Mon Dec 28) keeps the stream", () => {
    const fridays = Array.from({ length: 12 }, (_, k) => addDays("2026-10-16", 7 * k)); // Oct 16 ... Jan 1
    const pays = fridays.map((d) => row(d === "2026-12-25" ? "2026-12-28" : d, -30_000));
    expect(incomeFromTransactions(pays, "2027-01-04").income).toMatchObject([{ cadence: "weekly", amountCents: 30_000, nextDate: "2027-01-08" }]);
  });

  it("a weekly paycheck two days late (Friday's not in by Sunday) keeps the stream, without counting the late one", () => {
    const pays = Array.from({ length: 8 }, (_, k) => row(addDays("2026-10-09", 7 * k), -30_000)); // last Nov 27
    expect(incomeFromTransactions(pays, "2026-12-04").income).toHaveLength(1);
    const sunday = incomeFromTransactions(pays, "2026-12-06").income;
    expect(sunday).toMatchObject([{ cadence: "weekly", nextDate: "2026-12-04" }]);
    // The look-ahead counts the next paycheck after today, not the late one.
    const result = planSafeToSpend({ today: "2026-12-06", accounts: [{ kind: "cash", counted: true, balanceCents: 10_000 }], bills: [], savingsMonthlyCents: 0, income: sunday, spentThisMonthCents: null });
    expect(result.streams[0].nextPayday).toBe("2026-12-11");
    // Overdue past the grace (3 days for weekly), the schedule is dropped.
    expect(incomeFromTransactions(pays, "2026-12-08").income).toEqual([]);
  });

  it("hourly pay that varies ($260 to $510 every two weeks) is a paycheck, counted at the second lowest", () => {
    const amounts = [42_000, 26_000, 51_000, 38_000, 30_000, 45_000];
    const pays = amounts.map((amount, k) => row(addDays("2026-09-04", 14 * k), -amount));
    // Recent: the 62 days before Nov 13 (Sep 12 on), 5 paychecks: 260, 510,
    // 380, 300, 450. Median $380, none under half. 5 is at least 4, so the
    // second lowest: $300 (Ben, Dec 7; before: the lowest, $260).
    expect(incomeFromTransactions(pays, "2026-11-20").income).toMatchObject([{ cadence: "biweekly", amountCents: 30_000 }]);
  });

  it("one skipped paycheck (a week off) keeps the every-two-weeks schedule; two in a row do not", () => {
    const pays = [0, 1, 2, 4, 5, 6].map((k) => row(addDays("2026-08-21", 14 * k), -50_000));
    expect(incomeFromTransactions(pays, "2026-11-20").income).toMatchObject([{ cadence: "biweekly", nextDate: "2026-11-27" }]);
    const twice = [0, 1, 2, 5, 6].map((k) => row(addDays("2026-08-21", 14 * k), -50_000));
    expect(incomeFromTransactions(twice, "2026-11-20").income).toEqual([]);
  });

  it("gig pay at no interval still finds no schedule", () => {
    const payouts: [string, number][] = [
      ["2026-09-03", 4_200], ["2026-09-12", 8_800], ["2026-09-17", 3_100], ["2026-10-01", 12_500],
      ["2026-10-04", 2_900], ["2026-10-19", 7_400], ["2026-11-02", 5_600], ["2026-11-06", 9_900],
      ["2026-11-21", 3_800], ["2026-12-01", 6_100],
    ];
    expect(incomeFromTransactions(payouts.map(([d, cents]) => row(d, -cents, { merchant_name: "DoorDash" })), "2026-12-04").income).toEqual([]);
  });

  // A linked savings account's monthly interest (12 or 13 cents) was a
  // monthly "Pay" stream: income found, so "Bills and savings are more than
  // your pay" instead of "We couldn't find your paycheck".
  it("monthly interest or dividends on a linked account is never a paycheck", () => {
    const interest = ["2026-08-31", "2026-09-30", "2026-10-31", "2026-11-30"].map((d, k) =>
      row(d, -(12 + (k % 2)), { account_id: "sav", category_detailed: "INCOME_INTEREST_EARNED", merchant_name: null }));
    const dividends = ["2026-09-15", "2026-10-15", "2026-11-16"].map((d) => row(d, -4_000, { account_id: "brk", category_detailed: "INCOME_DIVIDENDS", merchant_name: "Vanguard" }));
    const read = incomeFromTransactions([...interest, ...dividends], "2026-12-04");
    expect(read.income).toEqual([]);
    const result = planSafeToSpend({ today: "2026-12-04", accounts: [{ kind: "cash", counted: true, balanceCents: 1_550_000 }], bills: [], savingsMonthlyCents: 0, ...read, spentThisMonthCents: null });
    expect(result).toMatchObject({ incomeStatus: "not_found", limitedBy: "no_income", dailyCents: 0 });
  });
});

// Audit of #191 (Dec 6): one unusual deposit rejected the whole stream, so a
// raise, a bonus or a duplicate row meant "We couldn't find your paycheck".
describe("one unusual deposit never hides a paycheck", () => {
  // Every other Friday, Aug 14 to Nov 20 (8 paychecks of $500); next Dec 4.
  const fridays = Array.from({ length: 8 }, (_, k) => addDays("2026-08-14", 14 * k));
  const read = (rows: RecurringTransaction[]) => incomeFromTransactions(rows, "2026-12-03").income;
  const job = { cadence: "biweekly", nextDate: "2026-12-04" };

  it("a real weekly campus job whose hours went up: counted at the recent low, not the old $95 weeks", () => {
    // CAMPUS PAYROLL every Wednesday; Thanksgiving week paid Tuesday Nov 24.
    const pay: [string, number][] = [
      ["2026-09-03", 9_500], ["2026-09-10", 9_500], ["2026-09-17", 9_500], ["2026-09-24", 9_500], ["2026-10-01", 9_500], ["2026-10-08", 9_500],
      ["2026-10-15", 23_037], ["2026-10-22", 19_879], ["2026-10-29", 20_330], ["2026-11-05", 18_074], ["2026-11-12", 23_940],
      ["2026-11-19", 23_940], ["2026-11-24", 27_550], ["2026-12-03", 13_110],
    ];
    const rows = pay.map(([date, cents]) => row(date, -cents, { merchant_name: "CAMPUS PAYROLL - Payroll Deposit" }));
    // Recent: the 62 days before Dec 3 (Oct 8 to Dec 3), 9 paychecks. Their
    // median is $203.30; Oct 8's $95 is under half of it (46.7%), so it is left
    // out. The other 8, lowest first: 131.10, 180.74, 198.79, 203.30, 230.37,
    // 239.40, 239.40, 275.50; their median is $216.84. 8 is at least 4, so the
    // second lowest: Nov 5's $180.74 (Ben, Dec 7). Dec 3's $131.10 is 60% of
    // the median, one short week, not a cut. Before Dec 7: the lowest, $131.10;
    // before Dec 6: $239.40, from three paychecks only.
    expect(incomeFromTransactions(rows, "2026-12-06").income).toMatchObject([
      { cadence: "weekly", amountCents: 18_074, nextDate: "2026-12-10" },
    ]);
  });

  it("a raise for the last two paychecks keeps the stream, counted at the recent low", () => {
    // $500 × 6 then $800 × 2. Recent (Sep 19 to Nov 20): 500, 500, 500, 800, 800: lowest $500.
    expect(read(fridays.map((d, k) => row(d, k >= 6 ? -80_000 : -50_000)))).toMatchObject([{ ...job, amountCents: 50_000 }]);
  });

  // Ben, Dec 7: the second lowest of at least four recent paychecks, else the
  // lowest, never above the median; a sharp drop at the latest still counts.
  it("counts the second lowest of four or more recent paychecks, the lowest of fewer", () => {
    // Four every two weeks, Oct 9 to Nov 20 (all within 62 days): 450, 520, 480, 500.
    // Lowest first 450, 480, 500, 520: the second lowest, $480 (median $490).
    const four = [45_000, 52_000, 48_000, 50_000].map((cents, k) => row(addDays("2026-10-09", 14 * k), -cents));
    expect(read(four)).toMatchObject([{ cadence: "biweekly", amountCents: 48_000 }]);
    // Monthly pay: only Oct 1, Nov 2 and Dec 1 are in the 62 days to Dec 1 (3, under 4), so the lowest, $1,150.
    const monthly = [["2026-09-01", 125_000], ["2026-10-01", 120_000], ["2026-11-02", 115_000], ["2026-12-01", 130_000]] as const;
    expect(incomeFromTransactions(monthly.map(([d, cents]) => row(d, -cents)), "2026-12-03").income).toMatchObject([{ cadence: "monthly", amountCents: 115_000 }]);
  });

  it("a latest paycheck under half the median is counted at once, not passed over as one odd week", () => {
    // $500 × 7 then $200 on Nov 20. Recent (Sep 19 on): 500, 500, 500, 500, 200.
    // Median $500; $200 is under half, a sharp drop: counted at once, $200 (the second lowest would be $500).
    expect(read(fridays.map((d, k) => row(d, k === 7 ? -20_000 : -50_000)))).toMatchObject([{ ...job, amountCents: 20_000 }]);
    // $260 is over half ($250): one short paycheck, so the second lowest, $500.
    expect(read(fridays.map((d, k) => row(d, k === 7 ? -26_000 : -50_000)))).toMatchObject([{ ...job, amountCents: 50_000 }]);
  });

  it("a cut for the last two paychecks is counted at once, even under half the old paycheck", () => {
    // $500 × 6 then $240 × 2. Recent median $500; Nov 6's $240 is under half
    // and left out, but the latest ($240, Nov 20) never is: lowest $240.
    expect(read(fridays.map((d, k) => row(d, k >= 6 ? -24_000 : -50_000)))).toMatchObject([{ ...job, amountCents: 24_000 }]);
  });

  it("a $1,500 bonus on its own day, or one off-cycle $60 reimbursement, is left out", () => {
    const pay = fridays.map((d) => row(d, -50_000));
    // Thursday Oct 15 is 6 days off the Oct 9 and Oct 23 paydays (more than the 4 allowed): not a paycheck.
    expect(read([...pay, row("2026-10-15", -150_000)])).toMatchObject([{ ...job, amountCents: 50_000 }]);
    expect(read([...pay, row("2026-10-16", -6_000)])).toMatchObject([{ ...job, amountCents: 50_000 }]);
    // A bonus paid as its own row on a payday: the $500 nearest the typical paycheck is the paycheck.
    expect(read([...pay, row(fridays[4], -150_000)])).toMatchObject([{ ...job, amountCents: 50_000 }]);
  });

  it("a duplicate row (another id, same payday) is one paycheck", () => {
    expect(read([...fridays.map((d) => row(d, -50_000)), row(fridays[3], -50_000)])).toMatchObject([{ ...job, amountCents: 50_000 }]);
  });

  it("two jobs paid through one payroll name on the same Fridays are two streams", () => {
    const rows = [...fridays.map((d) => row(d, -50_000)), ...fridays.map((d) => row(d, -30_000))];
    // $500 + $300 every two weeks: 2 × 800 = $1,600 a month.
    expect(read(rows).map((s) => s.amountCents).sort()).toEqual([30_000, 50_000]);
    const unnamed = [...fridays.map((d) => row(d, -50_000, { merchant_name: null })), ...fridays.map((d) => row(d, -45_000, { merchant_name: null }))];
    expect(read(unnamed).map((s) => s.amountCents).sort()).toEqual([45_000, 50_000]);
  });
});

// Audit of #191 (Dec 6): a monthly or twice-a-month payday was read from the
// first deposit seen, so one weekend shift moved it for good.
describe("weekend-shifted paydays keep their real day", () => {
  it("pay on the 1st, with Aug 1 paid Friday Jul 31 and Nov 1 paid Friday Oct 30, is the 1st", () => {
    const rows = ["2026-07-31", "2026-09-01", "2026-10-01", "2026-10-30"].map((d) => row(d, -100_000));
    // Before: payday the 31st, next Nov 30. All four fall on the 1st or the Friday before a weekend 1st.
    expect(incomeFromTransactions(rows, "2026-11-10").income).toMatchObject([{ cadence: "monthly", paydayDay: 1, nextDate: "2026-12-01" }]);
  });

  it("pay on the 30th first seen on Feb 28 is the 30th", () => {
    // Feb 28 is February's 30th; May 30 (a Saturday) was paid Friday May 29. Before: the 28th, next Jun 28.
    const rows = ["2026-02-28", "2026-03-30", "2026-04-30", "2026-05-29"].map((d) => row(d, -100_000));
    expect(incomeFromTransactions(rows, "2026-06-10").income).toMatchObject([{ cadence: "monthly", paydayDay: 30, nextDate: "2026-06-30" }]);
  });

  it("the 15th and the last day, with Sunday Nov 15 paid Friday Nov 13, stays the 15th", () => {
    // Aug 15 (Sat) paid Fri Aug 14, Oct 31 (Sat) paid Fri Oct 30. Before: the 14th and the last day.
    const rows = ["2026-08-14", "2026-08-31", "2026-09-15", "2026-09-30", "2026-10-15", "2026-10-30", "2026-11-13", "2026-11-30"].map((d) => row(d, -50_000));
    expect(incomeFromTransactions(rows, "2026-12-12").income).toMatchObject([{ cadence: "semimonthly", paydayDays: [15, "last"], nextDate: "2026-12-15" }]);
  });
});

// Audit of Dec 6, finding 7: a direct deposit split $400 to checking and $100
// to savings counted $500 a paycheck, though only checking counts.
describe("pay counts only in accounts that count toward safe to spend", () => {
  const fridays = Array.from({ length: 8 }, (_, k) => addDays("2026-08-14", 14 * k));
  const rows = [...fridays.map((d) => row(d, -40_000)), ...fridays.map((d) => row(d, -10_000, { account_id: "savings" }))];

  it("leaves out the savings part of a split direct deposit", () => {
    // Before: two streams, 2 × ($400 + $100) = $1,000 a month. After: $400 only, $800 a month.
    expect(incomeFromTransactions(rows, "2026-12-03").income.map((s) => s.amountCents).sort()).toEqual([10_000, 40_000]);
    expect(incomeFromTransactions(rows, "2026-12-03", new Set(["checking"])).income).toMatchObject([{ amountCents: 40_000 }]);
    // A pending deposit into savings never moves the checking stream on.
    const pendingSavings = row("2026-12-03", -10_000, { account_id: "savings", pending: true });
    expect(incomeFromTransactions([...rows, pendingSavings], "2026-12-03", new Set(["checking"])).income[0].nextDate).toBe("2026-12-04");
  });

  it("reads the counted accounts' ids, or none when an account's id is unknown", () => {
    const checking = { kind: "cash" as const, counted: true, accountId: "checking" };
    const savings = { kind: "other" as const, counted: false, accountId: "savings" };
    const card = { kind: "card" as const, counted: null, accountId: null };
    expect(countedAccountIds([checking, savings, card])).toEqual(new Set(["checking"]));
    // An account saved before ids were kept: which one the pay lands in is unknown, so all pay counts.
    expect(countedAccountIds([checking, { ...savings, accountId: null }])).toBeNull();
  });
});

// Bench of Dec 6, findings 11 and 12: a mortgage, a car loan and an electric
// bill that varies were never found, so the number was $137.64 a day for a
// student whose bills take most of the pay.
describe("loans and utilities that vary are found bills", () => {
  const months = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
  const electric = [6_012, 7_430, 11_250, 15_870, 19_030]; // $60.12 to $190.30
  const bill = (posted_on: string, amount_cents: number, category: string, category_detailed: string, merchant_name: string | null) =>
    row(posted_on, amount_cents, { category, category_detailed, merchant_name });
  const rows = [
    ...[...months, "2026-12"].map((m) => row(`${m}-01`, -420_000, { merchant_name: "Acme Corp" })),
    ...[...months, "2026-12"].map((m) => bill(`${m}-05`, 180_000, "LOAN_PAYMENTS", "LOAN_PAYMENTS_MORTGAGE_PAYMENT", "Rocket Mortgage")),
    ...months.map((m) => bill(`${m}-12`, 42_000, "LOAN_PAYMENTS", "LOAN_PAYMENTS_CAR_PAYMENT", "Toyota Financial")),
    ...months.map((m, k) => bill(`${m}-18`, electric[k], "RENT_AND_UTILITIES", "RENT_AND_UTILITIES_GAS_AND_ELECTRICITY", "Eversource")),
    ...months.map((m) => bill(`${m}-21`, 1_549, "ENTERTAINMENT", "ENTERTAINMENT_TV_AND_MOVIES", "Netflix")),
    // A credit card payment is never a bill: the card balance is already taken off.
    ...months.map((m) => bill(`${m}-25`, 30_000, "LOAN_PAYMENTS", "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", "Chase Card")),
  ];
  const run = (bills: Parameters<typeof planSafeToSpend>[0]["bills"]) => {
    const read = incomeFromTransactions(rows, "2026-12-06");
    return planSafeToSpend({ today: "2026-12-06", accounts: [{ kind: "cash", counted: true, balanceCents: 500_000 }], bills, savingsMonthlyCents: 0, ...read, spentThisMonthCents: null });
  };

  it("finds the mortgage, the car loan and the electric bill at its recent most, never a card payment", () => {
    expect(incomeFromTransactions(rows, "2026-12-06").foundBills.map(({ name, amountCents, nextDate }) => [name, amountCents, nextDate])).toEqual([
      ["Toyota Financial", 42_000, "2026-12-12"],
      // The most in the three months to Nov 18 (Sep 18 on): $190.30, not the $112.50 median.
      ["Eversource", 19_030, "2026-12-18"],
      ["Netflix", 1_549, "2026-12-21"],
      ["Rocket Mortgage", 180_000, "2027-01-05"],
    ]);
  });

  it("the test student: $4,200 − $1,800 − $420 − $190.30 − $15.49 = $1,774.21 a month, $57.23 a day", () => {
    // 177,421 ÷ 31 days in December = 5,723.3¢. Before: Netflix alone, (420,000 − 1,549) ÷ 31 = 13,498.4¢.
    expect(run([])).toMatchObject({ foundBillsMonthlyCents: 242_579, leftMonthlyCents: 177_421, paceDailyCents: 5_723 });
    // Car answered: the car loan is that answer (its category), counted once. Before: (420,000 − 42,000 − 1,549) ÷ 31 = 12,143¢.
    expect(run([{ bill: "car", coveredBy: "me", monthlyCents: 42_000, dueDay: 12 }])).toMatchObject({
      billsMonthlyCents: 42_000, foundBillsMonthlyCents: 200_579, leftMonthlyCents: 177_421, paceDailyCents: 5_723,
    });
  });
});

// Audit, Dec 8: pay not found as of the 1st counts in this month's pace from
// the day it was counted (plan.ts, step 8), never before.
describe("withCountedFrom", () => {
  // A campus job every two weeks from Nov 20: the detector finds it with its
  // third paycheck, Dec 18. As of Dec 1 it had seen one.
  const cafe = ["2026-11-20", "2026-12-04", "2026-12-18"].map((date) => row(date, -50_000));
  const rent = ["2026-09-02", "2026-10-02", "2026-11-02", "2026-12-02"].map((date) => row(date, 30_000, { category: "RENT_AND_UTILITIES", category_detailed: "RENT_AND_UTILITIES_RENT", merchant_name: "Brighton Ave" }));
  const rows = [...cafe, ...rent];

  it("a payer the detector first found mid-month: from the paycheck that made it a schedule", () => {
    const today = "2026-12-20";
    const read = incomeFromTransactions(rows, today);
    const month = monthIncomeFromTransactions(rows, today, 124);
    expect(month).toEqual([]);
    expect(withCountedFrom(read.income, month, rows, today)).toMatchObject([{ name: "Campus Cafe", countedFrom: "2026-12-18" }]);
  });

  it("a payer the student answered about: from the day they answered", () => {
    const today = "2026-12-20";
    const read = incomeFromTransactions(rows, today);
    const key = read.income[0].key!;
    expect(withCountedFrom(read.income, [], rows, today, new Map([[key, "2026-12-10"]]))[0].countedFrom).toBe("2026-12-10");
  });

  it("pay found as of the 1st is left as it is", () => {
    const today = "2027-01-05";
    const later = [...rows, row("2027-01-01", -50_000)];
    const read = incomeFromTransactions(later, today);
    const month = monthIncomeFromTransactions(later, today, 124);
    expect(month).toHaveLength(1);
    expect(withCountedFrom(read.income, month, later, today)[0].countedFrom).toBeUndefined();
  });
});

describe("recentPayments", () => {
  // 40 days (audit, Dec 8): a bill every few months paid up to 10 days before
  // a due date that is up to 30 days past. Before, 17 days (rent's 10 early
  // and 7 late), so a yearly bill paid on its due date looked unpaid again on
  // day 18 while it was still held.
  it("is money out posted in the last 40 days, today included", () => {
    const rows = [
      row("2026-12-04", 50_000, { category: "TRANSFER_OUT", category_detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
      row("2026-10-25", 4_000, { category: "RENT_AND_UTILITIES", category_detailed: "RENT_AND_UTILITIES_TELEPHONE" }), // 40 days ago
      row("2026-10-24", 1_000, { category: "FOOD_AND_DRINK", category_detailed: null }), // 41 days ago
      row("2026-12-03", 2_000, { category: "FOOD_AND_DRINK", pending: true }),
      row("2026-12-03", -50_000),
    ];
    expect(recentPayments(rows, "2026-12-04")).toEqual([
      { postedOn: "2026-12-04", amountCents: 50_000, category: "TRANSFER_OUT", categoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" },
      { postedOn: "2026-10-25", amountCents: 4_000, category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_TELEPHONE" },
    ]);
  });
});

describe("monthTransactions", () => {
  it("reads bigint strings", () => {
    expect(monthTransactions([{ posted_on: "2026-12-01", amount_cents: "90000", category: "TRANSFER_OUT", category_detailed: null, in_spending: true }])).toEqual([
      { postedOn: "2026-12-01", amountCents: 90_000, category: "TRANSFER_OUT", categoryDetailed: null, inSpending: true },
    ]);
  });
});

// Bench of #191 (Dec 7): pay with no merchant name, named only by the bank's
// line, was grouped by amount, so a raise split one job in two and the old
// group looked like it had stopped: "We couldn't find your paycheck".
describe("pay named only by the bank's line", () => {
  const line = (merchant: null, description: string) => ({ merchant_name: merchant, description });
  const fridays = Array.from({ length: 9 }, (_, k) => addDays("2026-08-07", 14 * k)); // Aug 7 to Nov 27

  it("keeps a raise in one stream, counted at the recent low", () => {
    // $500 × 7 then $800 × 2 (Nov 13, Nov 27). Recent (62 days to Dec 6): Oct 16, Oct 30, Nov 13, Nov 27: 500, 500, 800, 800: lowest $500; next payday Dec 11.
    const rows = fridays.map((d, k) => row(d, k >= 7 ? -80_000 : -50_000, line(null, "CAMPUS PAYROLL - Payroll Deposit PPD")));
    expect(incomeFromTransactions(rows, "2026-12-06").income).toMatchObject([{ cadence: "biweekly", amountCents: 50_000, nextDate: "2026-12-11" }]);
  });

  it("a real weekly campus job named only by its line: counted at the recent low", () => {
    const pay: [string, number][] = [
      ["2026-09-03", 9_500], ["2026-09-10", 9_500], ["2026-09-17", 9_500], ["2026-09-24", 9_500], ["2026-10-01", 9_500], ["2026-10-08", 9_500],
      ["2026-10-15", 23_037], ["2026-10-22", 19_879], ["2026-10-29", 20_330], ["2026-11-05", 18_074], ["2026-11-12", 23_940],
      ["2026-11-19", 23_940], ["2026-11-24", 27_550], ["2026-12-03", 13_110],
    ];
    const rows = pay.map(([date, cents]) => row(date, -cents, line(null, "Bostonuniversity - Payroll Deposit DEPOSIT")));
    // As above: the second lowest of the 8 regular recent paychecks, $180.74 (before Dec 7: $131.10).
    expect(incomeFromTransactions(rows, "2026-12-06").income).toMatchObject([{ cadence: "weekly", amountCents: 18_074, nextDate: "2026-12-10" }]);
  });

  it("two employers named only by their lines are two streams", () => {
    const a = fridays.map((d) => row(d, -50_000, line(null, "CAMPUS DINING PAYROLL")));
    const b = fridays.map((d) => row(addDays(d, 3), -30_000, line(null, "BOOKSTORE INC DIR DEP")));
    expect(incomeFromTransactions([...a, ...b], "2026-12-06").income).toHaveLength(2);
  });
});

// Ben, Dec 7: learn when each student's pay lands (early-pay banks post 1 to
// 2 days early) and expect it then; never call a paycheck late.
describe("when pay lands", () => {
  // Every other Friday from Aug 14 (8 paychecks, next Dec 4).
  const fridays = Array.from({ length: 8 }, (_, k) => addDays("2026-08-14", 14 * k));

  it("a bank that posts two days early for the last four paychecks: pay is expected two days early", () => {
    // Oct 9, Oct 23, Nov 6 and Nov 20 posted the Wednesday before (−2 each).
    const rows = fridays.map((d, k) => row(k >= 4 ? addDays(d, -2) : d, -50_000));
    const income = incomeFromTransactions(rows, "2026-12-01").income;
    expect(income).toMatchObject([{ cadence: "biweekly", nextDate: "2026-12-04", landsDays: -2 }]);
    // The walk expects it Wednesday Dec 2, not Friday Dec 4.
    const result = planSafeToSpend({ today: "2026-12-01", accounts: [{ kind: "cash", counted: true, balanceCents: 10_000 }], bills: [], savingsMonthlyCents: 0, income, spentThisMonthCents: null });
    expect(result.streams[0].nextPayday).toBe("2026-12-02");
  });

  it("one of the last four on the day keeps the schedule: pay is never expected before it has been coming", () => {
    // Oct 9, Oct 23 and Nov 6 two days early; Nov 20 on the Friday: the latest is 0.
    const rows = fridays.map((d, k) => row(k >= 4 && k < 7 ? addDays(d, -2) : d, -50_000));
    const [stream] = incomeFromTransactions(rows, "2026-12-01").income;
    expect(stream).toMatchObject({ nextDate: "2026-12-04" });
    expect(stream.landsDays).toBeUndefined();
  });

  it("a pending deposit on the day pay lands is that paycheck", () => {
    const rows = fridays.map((d, k) => row(k >= 4 ? addDays(d, -2) : d, -50_000));
    // Pending Wednesday Dec 2 for Friday Dec 4's pay (within 2 days of either): next counted is Dec 18.
    expect(incomeFromTransactions([...rows, row("2026-12-02", -50_000, { pending: true })], "2026-12-02").income[0].nextDate).toBe("2026-12-18");
  });
});
