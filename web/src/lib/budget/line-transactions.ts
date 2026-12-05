// Created with Claude Code (2026-12-04). The student's own transactions behind
// one line of Your money, This month (US-14, PR #115): tapping Income or a
// spending line shows the payments that make up the bank's number for that
// month, never anywhere without that tap (D44).
//
// The rows come from my_transactions(month), whose in_income and in_spending
// flags are the database's own rules (plaid.is_income, plaid.is_spending), the
// ones income_by_month() and spending_by_detailed_category() count. Here they
// go to a line exactly as the totals do (lines.ts, categories.ts):
// - Income: every row flagged in_income, money in shown as a positive amount.
// - A spending line: every row flagged in_spending whose Plaid categories
//   censeCategory() puts on that line. Money out is positive; money in under
//   a category is a refund and is negative (D35). Money in with no category is
//   never a refund (D37), so it is not part of the line and is not listed.
// So the amounts add up to the line's bank number (bankCents), which a test
// checks against buildBudgetLines.

import { BUDGET_CATEGORIES, censeCategory, type CategoryKey } from "./categories";
import type { LineKey } from "./lines";

// One row of my_transactions(month).
export type MonthTransactionRow = {
  transaction_id: string;
  posted_on: string;
  merchant_name: string | null;
  description: string | null;
  // Plaid's sign: positive is money out, in cents. bigint may arrive as a string.
  amount_cents: number | string;
  category: string | null;
  category_detailed: string | null;
  in_income: boolean;
  in_spending: boolean;
};

export type LineTransaction = {
  // YYYY-MM-DD
  postedOn: string;
  name: string;
  // What the row adds to the line: money in for income, money out for a
  // spending line, a refund below zero.
  amountCents: number;
};

const LABELS: Record<CategoryKey, string> = Object.fromEntries(BUDGET_CATEGORIES.map((category) => [category.key, category.label])) as Record<CategoryKey, string>;

export function lineLabel(line: LineKey): string {
  return line === "income" ? "Income" : LABELS[line];
}

// The name a student reads: the merchant, else the bank's own line, else the
// line's label.
export function transactionName(row: Pick<MonthTransactionRow, "merchant_name" | "description">, line: LineKey): string {
  return row.merchant_name?.trim() || row.description?.trim() || lineLabel(line);
}

// The rows behind one line, newest first as the database sends them.
export function lineTransactions(rows: MonthTransactionRow[], line: LineKey): LineTransaction[] {
  const picked: LineTransaction[] = [];
  for (const row of rows) {
    const cents = Number(row.amount_cents);
    if (line === "income") {
      if (row.in_income) picked.push({ postedOn: row.posted_on, name: transactionName(row, line), amountCents: -cents });
      continue;
    }
    if (!row.in_spending) continue;
    if (censeCategory(row.category, row.category_detailed) !== line) continue;
    // Money in with no category is not a refund (D37): the totals leave it out.
    if (cents < 0 && row.category === null) continue;
    picked.push({ postedOn: row.posted_on, name: transactionName(row, line), amountCents: cents });
  }
  return picked;
}
