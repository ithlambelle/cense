import "server-only";

import type { Student } from "@/lib/api/auth";
import type { Budget, LineTransactions } from "@/lib/api/budget";
import type { StoreResult } from "@/lib/plaid/store";
import type { BillAnswer } from "@/lib/safe-to-spend/compute";

import { CATEGORY_KEYS, type DetailedTotal } from "./categories";
import { lineTransactions, type MonthTransactionRow } from "./line-transactions";
import { buildBudgetLines, lastFullMonth, summarize, type LineKey } from "./lines";

// Every read and write behind Your money's This month tab, with the
// student's own session (supabase/migrations/20261113120000_your_money_budget.sql).

const LINE_KEYS = new Set<string>(["income", ...CATEGORY_KEYS]);

type IncomeRow = { month: string; income_cents: number | string };
type DetailedRow = { category: string | null; category_detailed: string | null; out_cents: number | string; in_cents: number | string };
type TypedRow = { line: string; amount_cents: number | string };

// What the budget is built from: the database's rows for the last full month,
// before the student's safe-to-spend answers are applied (budgetFromRows).
export type BudgetRows = { month: string; incomeRows: IncomeRow[]; detailedRows: DetailedRow[]; typedRows: TypedRow[]; recentCount: number };

// The budget's reads alone. They need nothing from the safe-to-spend answers,
// so a page can start them alongside its other reads (Your money does) and
// build the budget once the answers are in.
export async function readBudgetRows(student: Student, now: Date = new Date()): Promise<StoreResult<BudgetRows>> {
  const month = lastFullMonth(now);
  const { supabase, studentId } = student;
  // Three months back, so the last full month is in the window whatever the
  // database's own date is at a month's edge.
  const [income, detailed, recent, typed] = await Promise.all([
    supabase.rpc("income_by_month", { p_months: 3 }),
    supabase.rpc("spending_by_detailed_category", { p_month: month }),
    supabase.rpc("spending_by_category", { p_months: 3 }),
    supabase.from("budget_amounts").select("line, amount_cents").eq("student_id", studentId),
  ]);
  const error = income.error ?? detailed.error ?? recent.error ?? typed.error;
  if (error) return { ok: false, error };
  return {
    ok: true,
    value: {
      month,
      incomeRows: (income.data ?? []) as IncomeRow[],
      detailedRows: (detailed.data ?? []) as DetailedRow[],
      typedRows: (typed.data ?? []) as TypedRow[],
      recentCount: ((recent.data ?? []) as unknown[]).length,
    },
  };
}

// The budget for the student's last full month. `setAsideCents` and `bills`
// come from their safe-to-spend answers, already read by the page: the
// set-aside is the saving line, and a bill the bank did not show is added to
// its line. Without `bills`, the lines are the bank's and the typed numbers.
export async function loadBudget(
  student: Student,
  setAsideCents: number,
  now: Date = new Date(),
  bills: BillAnswer[] = [],
): Promise<StoreResult<Budget>> {
  const rows = await readBudgetRows(student, now);
  if (!rows.ok) return rows;
  return { ok: true, value: budgetFromRows(rows.value, setAsideCents, bills) };
}

// The budget from its rows and the student's answers, as loadBudget describes.
export function budgetFromRows({ month, incomeRows, detailedRows, typedRows, recentCount }: BudgetRows, setAsideCents: number, bills: BillAnswer[]): Budget {
  const monthIncome = incomeRows.find((row) => row.month === month);
  const totals: DetailedTotal[] = detailedRows.map((row) => ({
    category: row.category,
    categoryDetailed: row.category_detailed,
    outCents: Number(row.out_cents),
    inCents: Number(row.in_cents),
  }));
  const typedAmounts: Partial<Record<LineKey, number>> = {};
  for (const row of typedRows) {
    if (LINE_KEYS.has(row.line)) typedAmounts[row.line as LineKey] = Number(row.amount_cents);
  }
  const lines = buildBudgetLines({
    month,
    incomeCents: monthIncome ? Number(monthIncome.income_cents) : null,
    totals,
    typed: typedAmounts,
    setAsideCents,
    bills,
    hasBankData: incomeRows.length > 0 || detailedRows.length > 0 || recentCount > 0,
  });
  return { ...lines, ...summarize(lines) };
}

// Saves the student's own number for one line. False when they have no
// linked bank (the row needs one: foreign_key_violation).
export async function saveBudgetLine(student: Student, line: LineKey, amountCents: number): Promise<StoreResult<boolean>> {
  const { error } = await student.supabase
    .from("budget_amounts")
    .upsert({ student_id: student.studentId, line, amount_cents: amountCents, updated_at: new Date().toISOString() }, { onConflict: "student_id,line" });
  if (error?.code === "23503") return { ok: true, value: false };
  if (error) return { ok: false, error };
  return { ok: true, value: true };
}

// Deletes the student's own number for one line, so it follows the bank's
// again. Deleting a line with no row is not an error.
export async function deleteBudgetLine(student: Student, line: LineKey): Promise<StoreResult<null>> {
  const { error } = await student.supabase.from("budget_amounts").delete().eq("student_id", student.studentId).eq("line", line);
  if (error) return { ok: false, error };
  return { ok: true, value: null };
}

// The student's own posted transactions behind one line for one month
// (my_transactions, 20261204130000_my_transactions.sql), with the student's
// own session, so the database only ever returns their rows.
export async function loadLineTransactions(student: Student, month: string, line: LineKey): Promise<StoreResult<LineTransactions>> {
  const { data, error } = await student.supabase.rpc("my_transactions", { p_month: month });
  if (error) return { ok: false, error };
  const transactions = lineTransactions((data ?? []) as MonthTransactionRow[], line);
  const totalCents = transactions.reduce((sum, row) => sum + row.amountCents, 0);
  return { ok: true, value: { line, month, totalCents, transactions } };
}
