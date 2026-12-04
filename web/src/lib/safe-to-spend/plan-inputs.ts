// Created with Claude Code (2026-12-04). What safe to spend v2 reads from the
// student's own transactions, as pure functions the server calls
// (loadSafeToSpend) and the tests check.
import "server-only";

import { detectRecurringTransactions, type RecurringTransaction } from "@/lib/budget/recurring";

import { foundBillsFrom, incomeStreams, withPendingPaychecks, type FoundBill, type IncomeStream, type MonthTransaction } from "./plan";

// Less history than this (right after linking, before Plaid's first full
// sync) is too little to say there is no paycheck: income is unknown, not
// none. The same three weeks the bank findings wait for (findings.ts).
export const MIN_HISTORY_DAYS = 21;

const DAY_MS = 86_400_000;

export type IncomeRead = { income: IncomeStream[]; foundBills: FoundBill[]; incomeRead: "ok" | "too_new" };

// The income streams on a schedule, with any paycheck already pending moved
// past, and the monthly bills found, or "too_new" when the bank has not sent
// three weeks yet.
export function incomeFromTransactions(rows: readonly RecurringTransaction[], today: string): IncomeRead {
  const posted = rows.filter((row) => !row.pending);
  const oldest = posted.reduce<string | null>((min, row) => (min === null || row.posted_on < min ? row.posted_on : min), null);
  if (oldest === null || (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${oldest}T00:00:00Z`)) / DAY_MS < MIN_HISTORY_DAYS) {
    return { income: [], foundBills: [], incomeRead: "too_new" };
  }
  const pending = rows.filter((row) => row.pending && row.amount_cents < 0 && (row.category === "INCOME" || row.category === "TRANSFER_IN"));
  const candidates = detectRecurringTransactions(rows, today);
  return { income: withPendingPaychecks(incomeStreams(candidates), pending), foundBills: foundBillsFrom(candidates), incomeRead: "ok" };
}

// my_transactions() rows (bigint amounts may arrive as strings).
export type MyTransactionRow = {
  posted_on: string;
  amount_cents: number | string;
  category: string | null;
  category_detailed: string | null;
  in_spending: boolean;
};

export function monthTransactions(rows: readonly MyTransactionRow[]): MonthTransaction[] {
  return rows.map((row) => ({
    postedOn: row.posted_on,
    amountCents: Number(row.amount_cents),
    category: row.category,
    categoryDetailed: row.category_detailed,
    inSpending: row.in_spending,
  }));
}
