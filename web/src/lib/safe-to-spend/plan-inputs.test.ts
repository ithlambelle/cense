// Created with Claude Code (2026-12-04).
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { RecurringTransaction } from "@/lib/budget/recurring";

import { incomeFromTransactions, MIN_HISTORY_DAYS, monthTransactions } from "./plan-inputs";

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
    expect(incomeFromTransactions([], "2026-12-03")).toEqual({ income: [], foundBills: [], incomeRead: "too_new" });
    // Oldest Nov 20: 13 days. A pending row alone never counts as history.
    expect(incomeFromTransactions([row("2026-11-20", 2_000, { category: "FOOD_AND_DRINK" }), row("2026-10-01", -50_000, { pending: true })], "2026-12-03").incomeRead).toBe("too_new");
    // Oldest Nov 12: 21 days is enough, and no paycheck is no income.
    expect(incomeFromTransactions([row("2026-11-12", 2_000, { category: "FOOD_AND_DRINK" })], "2026-12-03")).toEqual({ income: [], foundBills: [], incomeRead: "ok" });
  });
});

describe("monthTransactions", () => {
  it("reads bigint strings", () => {
    expect(monthTransactions([{ posted_on: "2026-12-01", amount_cents: "90000", category: "TRANSFER_OUT", category_detailed: null, in_spending: true }])).toEqual([
      { postedOn: "2026-12-01", amountCents: 90_000, category: "TRANSFER_OUT", categoryDetailed: null, inSpending: true },
    ]);
  });
});
