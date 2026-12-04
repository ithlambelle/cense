// Created with Claude Code (2026-12-04).
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { RecurringTransaction } from "@/lib/budget/recurring";

import { addDays } from "@/lib/reminders/schedule";

import { planSafeToSpend } from "./plan";
import { incomeFromTransactions, MIN_HISTORY_DAYS, monthTransactions, recentPayments } from "./plan-inputs";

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
    // Oldest Nov 12: 21 days is enough, and no paycheck is no income.
    expect(incomeFromTransactions([row("2026-11-12", 2_000, { category: "FOOD_AND_DRINK" })], "2026-12-03")).toEqual({ income: [], foundBills: [], payments: [], incomeRead: "ok" });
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

  it("hourly pay that varies ($260 to $510 every two weeks) is a paycheck, counted at the lowest", () => {
    const amounts = [42_000, 26_000, 51_000, 38_000, 30_000, 45_000];
    const pays = amounts.map((amount, k) => row(addDays("2026-09-04", 14 * k), -amount));
    expect(incomeFromTransactions(pays, "2026-11-20").income).toMatchObject([{ cadence: "biweekly", amountCents: 26_000 }]);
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

describe("recentPayments", () => {
  it("is money out posted in the last 10 days, today included", () => {
    const rows = [
      row("2026-12-04", 50_000, { category: "TRANSFER_OUT", category_detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
      row("2026-11-24", 4_000, { category: "RENT_AND_UTILITIES", category_detailed: "RENT_AND_UTILITIES_TELEPHONE" }),
      row("2026-11-23", 1_000, { category: "FOOD_AND_DRINK", category_detailed: null }), // 11 days ago
      row("2026-12-03", 2_000, { category: "FOOD_AND_DRINK", pending: true }),
      row("2026-12-03", -50_000),
    ];
    expect(recentPayments(rows, "2026-12-04")).toEqual([
      { postedOn: "2026-12-04", amountCents: 50_000, category: "TRANSFER_OUT", categoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" },
      { postedOn: "2026-11-24", amountCents: 4_000, category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_TELEPHONE" },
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
