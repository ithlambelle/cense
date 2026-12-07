// Created with Claude Code (2026-12-07). The student's transaction reads for
// safe to spend, every row of each, in pages.
//
// Why (review of phase 2, Dec 7): PostgREST answers at most max_rows rows a
// request (1,000, supabase/config.toml), and says nothing when it cuts a
// list. my_recent_transactions answered a heavy student's first 1,000 rows
// only, newest first, so their older pay (income detection) and the pay found
// as of the 1st (this month's pace) were silently cut off. So each read asks
// for 1,000 rows at a time, in a fixed order, until a page comes back short.
import "server-only";

import type { Student } from "@/lib/api/auth";
import type { RecurringTransaction } from "@/lib/budget/recurring";
import type { MyTransactionRow } from "@/lib/safe-to-spend/plan-inputs";

// The API's max_rows: a page shorter than this is the last.
export const PAGE_ROWS = 1000;
// A sane upper bound (20,000 rows), so a list that never ends can never hold
// a page load. The functions read here cap themselves lower
// (my_recent_transactions: 5,000 rows).
export const MAX_PAGES = 20;

type DatabaseError = { code?: string; message: string };
type Read<T> = { ok: true; value: T } | { ok: false; error: DatabaseError };
type Page<T> = PromiseLike<{ data: T[] | null; error: DatabaseError | null }>;

// `page(from, to)` reads rows from to to, both included, in a fixed order
// (the caller's .order(...).range(from, to)). The first error is the answer:
// a half-read list is never passed off as the whole.
export async function readAllPages<T>(page: (from: number, to: number) => Page<T>): Promise<Read<T[]>> {
  const rows: T[] = [];
  for (let index = 0; index < MAX_PAGES; index += 1) {
    const from = index * PAGE_ROWS;
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error) return { ok: false, error };
    const got = data ?? [];
    rows.push(...got);
    if (got.length < PAGE_ROWS) break;
  }
  return { ok: true, value: rows };
}

// The student's own transactions from the last p_days, in the detector's shape
// (my_recent_transactions(), 20261121120000), newest first. Read in pages of
// 1,000 (readAllPages: the API cuts a list at 1,000 rows without saying so,
// and a heavy student's older pay was lost, Dec 7). bigint amounts may arrive
// as strings, so each goes through Number().
export async function recentTransactions(student: Student, days: number): Promise<Read<RecurringTransaction[]>> {
  const read = await readAllPages<Omit<RecurringTransaction, "amount_cents"> & { amount_cents: number | string }>((from, to) =>
    student.supabase.rpc("my_recent_transactions", { p_days: days }).order("posted_on", { ascending: false }).order("transaction_id").range(from, to),
  );
  if (!read.ok) return read;
  return { ok: true, value: read.value.map((row) => ({ ...row, amount_cents: Number(row.amount_cents) })) };
}

// This month's posted transactions by This month's rule (my_transactions(),
// 20261204130000), every page of them, for spending since the 1st.
export async function monthTransactionRows(student: Student, month: string): Promise<Read<MyTransactionRow[]>> {
  return readAllPages<MyTransactionRow>((from, to) =>
    student.supabase.rpc("my_transactions", { p_month: month }).order("posted_on", { ascending: false }).order("transaction_id").range(from, to),
  );
}
