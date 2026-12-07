// Created with Claude Code (2026-12-04). What safe to spend v2 reads from the
// student's own transactions, as pure functions the server calls
// (loadSafeToSpend) and the tests check.
import "server-only";

import { detectRecurringTransactions, type RecurringTransaction } from "@/lib/budget/recurring";

import { foundBillsFrom, incomeStreams, withPendingPaychecks, type FoundBill, type IncomeStream, type MonthTransaction, type Payment } from "./plan";

// Less history than this (right after linking, before Plaid's first full
// sync) is too little to say there is no paycheck: income is unknown, not
// none. The same three weeks the bank findings wait for (findings.ts).
export const MIN_HISTORY_DAYS = 21;

const DAY_MS = 86_400_000;

// Money in that is never pay, by Plaid's detailed category: a savings
// account's monthly interest (12 cents is not a paycheck), dividends and a
// tax refund. Left out before detection, so safe to spend alone is affected.
export const NOT_PAY = new Set(["INCOME_INTEREST_EARNED", "INCOME_DIVIDENDS", "INCOME_TAX_REFUND"]);

// How far back recentPayments looks: rent paid up to 10 days before a due
// date that is up to 7 days past (plan.ts, paidEarlyDays and LATE_DAYS).
const PAYMENT_DAYS = 17;

export type IncomeRead = { income: IncomeStream[]; foundBills: FoundBill[]; payments: Payment[]; incomeRead: "ok" | "too_new" };

// The student's posted payments (money out) from the last 17 days, for the
// planner to see a bill already paid.
export function recentPayments(rows: readonly RecurringTransaction[], today: string): Payment[] {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - PAYMENT_DAYS * DAY_MS).toISOString().slice(0, 10);
  return rows
    .filter((row) => !row.pending && row.amount_cents > 0 && row.posted_on >= from && row.posted_on <= today)
    .map((row) => ({ postedOn: row.posted_on, amountCents: row.amount_cents, category: row.category, categoryDetailed: row.category_detailed ?? null }));
}

// The income streams on a schedule, with any paycheck already pending moved
// past, the monthly bills found, and the recent payments, or "too_new" when
// the bank has not sent three weeks yet. Pay is read with the detector's
// lenientIncome, so a late, holiday-shifted, skipped or varying paycheck is
// still pay; interest and dividends never are.
export function incomeFromTransactions(rows: readonly RecurringTransaction[], today: string): IncomeRead {
  const payments = recentPayments(rows, today);
  const posted = rows.filter((row) => !row.pending);
  const oldest = posted.reduce<string | null>((min, row) => (min === null || row.posted_on < min ? row.posted_on : min), null);
  if (oldest === null || (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${oldest}T00:00:00Z`)) / DAY_MS < MIN_HISTORY_DAYS) {
    return { income: [], foundBills: [], payments, incomeRead: "too_new" };
  }
  const read = rows.filter((row) => !(row.amount_cents < 0 && NOT_PAY.has(row.category_detailed ?? "")));
  const pending = read.filter((row) => row.pending && row.amount_cents < 0 && (row.category === "INCOME" || row.category === "TRANSFER_IN"));
  const candidates = detectRecurringTransactions(read, today, { lenientIncome: true });
  return { income: withPendingPaychecks(incomeStreams(candidates), pending), foundBills: foundBillsFrom(candidates), payments, incomeRead: "ok" };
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
