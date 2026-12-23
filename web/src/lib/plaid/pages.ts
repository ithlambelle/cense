// Created with Claude Code (2026-12-07). The student's transaction reads for
// safe to spend, every row of each, in pages.
//
// Why (review of phase 2, Dec 7): PostgREST answers at most max_rows rows a
// request (1,000, supabase/config.toml), and says nothing when it cuts a
// list. my_recent_transactions answered a heavy student's first 1,000 rows
// only, newest first, so their older pay (income detection) and the pay found
// as of the 1st (this month's pace) were silently cut off. So each read asks
// for 1,000 rows at a time, in a fixed order, until a page comes back short.
//
// Audit, Dec 8: my_recent_transactions itself stops at 5,000 rows, and a
// read that stopped at its last page still said ok, so the 2 years read for
// bills every few months found them in a cut list. And with offsets, a sync
// landing between two pages repeats rows at the page edge (or skips them).
// Now the recent read pages by keyset (my_recent_transactions_page,
// 20261207120000_long_cycle_bills.sql: each page after the last row of the
// one before), rows are kept once by transaction id, and a read that stops
// at its page cap says partial, so a caller that needs every row (bills
// every few months) can skip rather than save a wrong set. Until that
// migration is applied, my_recent_transactions is read as before, and its
// 5,000th row means partial.
import "server-only";

import type { Student } from "@/lib/api/auth";
import { isBucketMove } from "@/lib/budget/bucket-move";
import type { RecurringTransaction } from "@/lib/budget/recurring";
import type { MyTransactionRow } from "@/lib/safe-to-spend/plan-inputs";

// The API's max_rows: a page shorter than this is the last.
export const PAGE_ROWS = 1000;
// A sane upper bound (20,000 rows), so a list that never ends can never hold
// a page load. The recent read by keyset goes to RECENT_MAX_PAGES.
export const MAX_PAGES = 20;
// The recent read by keyset: 30,000 rows, 2 years of a very heavy student.
export const RECENT_MAX_PAGES = 30;
// my_recent_transactions' own cap (20261121120000), read until the keyset one is applied.
export const OLD_RECENT_CAP = 5000;

type DatabaseError = { code?: string; message: string };
// partial: the read stopped at its cap with more rows likely; the rows read are right but not all.
type Read<T> = { ok: true; value: T; partial: boolean } | { ok: false; error: DatabaseError };
type Page<T> = PromiseLike<{ data: T[] | null; error: DatabaseError | null }>;

// A function the Data API does not know (not applied yet).
const FUNCTION_MISSING = "PGRST202";

// Each row once: by transaction id, or the whole row when it has none.
function once<T>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const id = (row as { transaction_id?: unknown }).transaction_id;
    const key = typeof id === "string" && id !== "" ? `id:${id}` : `row:${JSON.stringify(row)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// `page(from, to)` reads rows from to to, both included, in a fixed order
// (the caller's .order(...).range(from, to)). The first error is the answer:
// a half-read list is never passed off as the whole. `cap`: the function's
// own row cap, when it has one (reaching it is a partial read).
export async function readAllPages<T>(page: (from: number, to: number) => Page<T>, cap = Infinity): Promise<Read<T[]>> {
  const rows: T[] = [];
  let partial = true;
  for (let index = 0; index < MAX_PAGES; index += 1) {
    const from = index * PAGE_ROWS;
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error) return { ok: false, error };
    const got = data ?? [];
    rows.push(...got);
    if (got.length < PAGE_ROWS) {
      partial = false;
      break;
    }
  }
  return { ok: true, value: once(rows), partial: partial || rows.length >= cap };
}

type RecentRow = Omit<RecurringTransaction, "amount_cents"> & { amount_cents: number | string };

// Each row once, amounts as numbers, moves between savings buckets left out
// (Dec 23): they are never pay or a bill.
const recentRows = (rows: readonly RecentRow[]): RecurringTransaction[] =>
  once(rows).filter((row) => !isBucketMove(row.description)).map((row) => ({ ...row, amount_cents: Number(row.amount_cents) }));

// The student's own transactions from the last p_days, in the detector's
// shape, newest first. By keyset, 1,000 a page, up to RECENT_MAX_PAGES; until
// that function is applied, by offset from my_recent_transactions(), as
// before. bigint amounts may arrive as strings, so each goes through Number().
export async function recentTransactions(student: Student, days: number): Promise<Read<RecurringTransaction[]>> {
  const rows: RecentRow[] = [];
  let partial = true;
  for (let index = 0; index < RECENT_MAX_PAGES; index += 1) {
    const last = rows[rows.length - 1];
    const { data, error } = await student.supabase.rpc("my_recent_transactions_page", {
      p_days: days,
      p_before_posted_on: last ? last.posted_on : null,
      p_after_transaction_id: last ? last.transaction_id : null,
    });
    if (error && error.code === FUNCTION_MISSING && index === 0) return oldRecentTransactions(student, days);
    if (error) return { ok: false, error };
    const got = (data ?? []) as RecentRow[];
    rows.push(...got);
    if (got.length < PAGE_ROWS) {
      partial = false;
      break;
    }
  }
  return { ok: true, value: recentRows(rows), partial };
}

async function oldRecentTransactions(student: Student, days: number): Promise<Read<RecurringTransaction[]>> {
  const read = await readAllPages<RecentRow>(
    (from, to) => student.supabase.rpc("my_recent_transactions", { p_days: days }).order("posted_on", { ascending: false }).order("transaction_id").range(from, to),
    OLD_RECENT_CAP,
  );
  if (!read.ok) return read;
  return { ok: true, value: recentRows(read.value), partial: read.partial };
}

// This month's posted transactions by This month's rule (my_transactions(),
// 20261204130000), every page of them, for spending since the 1st, each once
// by transaction id.
export async function monthTransactionRows(student: Student, month: string): Promise<Read<MyTransactionRow[]>> {
  return readAllPages<MyTransactionRow>((from, to) =>
    student.supabase.rpc("my_transactions", { p_month: month }).order("posted_on", { ascending: false }).order("transaction_id").range(from, to),
  );
}
