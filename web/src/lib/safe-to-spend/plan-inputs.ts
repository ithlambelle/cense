// Created with Claude Code (2026-12-04). What safe to spend v2 reads from the
// student's own transactions, as pure functions the server calls
// (loadSafeToSpend) and the tests check.
import "server-only";

import { detectRecurringTransactions, type RecurringTransaction } from "@/lib/budget/recurring";

import { isCounted, type BalanceRow } from "./compute";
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
//
// countedAccounts: the Plaid account ids that count toward safe to spend
// (countedAccountIds). Pay into any other account is left out: a direct
// deposit split between checking and savings counted the savings part as
// spending money (audit, Dec 6). Bills are read from every account. Left
// out (null): every account's pay counts.
export function incomeFromTransactions(rows: readonly RecurringTransaction[], today: string, countedAccounts: ReadonlySet<string> | null = null): IncomeRead {
  const payments = recentPayments(rows, today);
  const posted = rows.filter((row) => !row.pending);
  const oldest = posted.reduce<string | null>((min, row) => (min === null || row.posted_on < min ? row.posted_on : min), null);
  if (oldest === null || (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${oldest}T00:00:00Z`)) / DAY_MS < MIN_HISTORY_DAYS) {
    return { income: [], foundBills: [], payments, incomeRead: "too_new" };
  }
  const read = rows.filter((row) => !(row.amount_cents < 0 && NOT_PAY.has(row.category_detailed ?? "")));
  const counts = (accountId: string) => countedAccounts === null || countedAccounts.has(accountId);
  const pending = read.filter((row) => row.pending && row.amount_cents < 0 && (row.category === "INCOME" || row.category === "TRANSFER_IN") && counts(row.account_id));
  // Every row goes to the detector, so a transfer between the student's own
  // accounts is still matched and left out; only the pay it finds is filtered.
  const candidates = detectRecurringTransactions(read, today, { lenientIncome: true });
  const pay = candidates.filter((candidate) => candidate.kind !== "income" || counts(candidate.accountId));
  return { income: withPendingPaychecks(incomeStreams(pay), pending), foundBills: foundBillsFrom(candidates), payments, incomeRead: "ok" };
}

// The income streams the detector found as of the 1st of today's month
// (plan.ts, step 8): the same reading as incomeFromTransactions, run on the
// rows posted before the 1st, as if it were the 1st. `days` is how far back
// today's reading looks (V2_READ_DAYS): the rows given must reach that far
// before the 1st, so this reading sees the same rows on every day of the
// month and gives the same pace all month. Empty when there was too little
// history then, or no paycheck: today's pace prices the month instead.
export function monthIncomeFromTransactions(rows: readonly RecurringTransaction[], today: string, days: number, countedAccounts: ReadonlySet<string> | null = null): IncomeStream[] {
  const first = `${today.slice(0, 7)}-01`;
  const from = new Date(Date.parse(`${first}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);
  const before = rows.filter((row) => !row.pending && row.posted_on < first && row.posted_on >= from);
  const read = incomeFromTransactions(before, first, countedAccounts);
  return read.incomeRead === "ok" ? read.income : [];
}

// The Plaid account ids of the accounts that count toward safe to spend, or
// null when an account's id is unknown (a row saved before account ids were
// kept): then which account a paycheck lands in cannot be told, and all pay
// counts, as before.
export function countedAccountIds(accounts: readonly (Pick<BalanceRow, "kind" | "counted"> & { accountId: string | null })[]): ReadonlySet<string> | null {
  if (accounts.some((account) => account.kind !== "card" && !account.accountId)) return null;
  return new Set(accounts.filter((account) => isCounted(account) && account.accountId).map((account) => account.accountId!));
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
