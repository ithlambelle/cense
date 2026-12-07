// Created with Claude Code (2026-12-07). Bills every 3, 6 or 12 months, found
// on the server after a bank sync and saved, so safe to spend never reads 2
// years on Home (Ben, Dec 7: "the site is too slow already"). The reading
// itself is pure (lib/safe-to-spend/long-bills.ts); this file reads and
// writes. Table and function: supabase/migrations/20261207120000_long_cycle_bills.sql.
//
// When: after a refresh or a link has synced at least one bank, at most once
// every LONG_BILLS_EVERY_HOURS (Home refreshes every hour; a bill every few
// months does not change that fast), and at once after a new link, whose
// history has just arrived. Best effort: a failure is logged and never stops
// the refresh, and safe to spend keeps the last bills saved.
//
// Until Ben applies the migration the table and the function are missing:
// the read answers no bills and the save is skipped, silently (the app then
// works exactly as before).
import "server-only";

import type { Student } from "@/lib/api/auth";
import { todayDate } from "@/lib/api/safe-to-spend";
import type { RecurringTransaction } from "@/lib/budget/recurring";
import { findLongCycleBills, LONG_READ_DAYS, longBillsFromJson } from "@/lib/safe-to-spend/long-bills";
import type { LongBill } from "@/lib/safe-to-spend/plan";
import { createServiceClient } from "@/lib/supabase/service";

// A table the Data API does not know (not applied yet): PostgREST's own code,
// or Postgres's when it reaches the database.
const TABLE_MISSING = new Set(["PGRST205", "42P01"]);
const FUNCTION_MISSING = "PGRST202";
export const LONG_BILLS_EVERY_HOURS = 20;
// my_recent_transactions answers at most this many rows a request (the API's
// max_rows, supabase/config.toml), and 5,000 in all: read in pages.
const PAGE_ROWS = 1000;
const MAX_PAGES = 5;

type Saved = { bills: LongBill[]; checkedAt: string | null };

// The student's saved bills every few months, with their own session (row
// level security: their row only). A missing table or row is no bills.
export async function readLongBills(student: Student): Promise<{ ok: true; value: Saved } | { ok: false; missing: boolean }> {
  const { data, error } = await student.supabase.from("long_cycle_bills").select("bills, checked_at").eq("student_id", student.studentId).maybeSingle();
  if (error) return { ok: false, missing: TABLE_MISSING.has(error.code ?? "") };
  const row = data as { bills: unknown; checked_at: string } | null;
  return { ok: true, value: { bills: longBillsFromJson(row?.bills), checkedAt: row?.checked_at ?? null } };
}

// Up to 2 years of the student's own rows, newest first, in pages.
async function twoYears(student: Student): Promise<RecurringTransaction[] | null> {
  const rows: RecurringTransaction[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await student.supabase
      .rpc("my_recent_transactions", { p_days: LONG_READ_DAYS })
      .order("posted_on", { ascending: false })
      .order("transaction_id")
      .range(page * PAGE_ROWS, page * PAGE_ROWS + PAGE_ROWS - 1);
    if (error) return null;
    const got = (data ?? []) as (Omit<RecurringTransaction, "amount_cents"> & { amount_cents: number | string })[];
    rows.push(...got.map((row) => ({ ...row, amount_cents: Number(row.amount_cents) })));
    if (got.length < PAGE_ROWS) break;
  }
  return rows;
}

type Saver = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string } | null }> };

function serverSaver(serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()): Saver | null {
  return serviceRoleKey ? (createServiceClient(serviceRoleKey) as unknown as Saver) : null;
}

export type LongBillsOutcome = "saved" | "fresh" | "missing" | "not_configured" | "failed";

// Finds the student's bills every few months again and saves them, unless
// they were found in the last LONG_BILLS_EVERY_HOURS (`force`: a new link).
// Only the server writes the table: save_long_cycle_bills, service role only,
// for the student in the verified session.
export async function refreshLongBills(
  student: Student,
  { force = false, today = todayDate(), now = Date.now(), server = serverSaver() }: { force?: boolean; today?: string; now?: number; server?: Saver | null } = {},
): Promise<LongBillsOutcome> {
  try {
    const saved = await readLongBills(student);
    if (!saved.ok) {
      if (!saved.missing) console.warn(JSON.stringify({ event: "long_bills_read_failed" }));
      return saved.missing ? "missing" : "failed";
    }
    const checked = saved.value.checkedAt === null ? NaN : Date.parse(saved.value.checkedAt);
    if (!force && now - checked < LONG_BILLS_EVERY_HOURS * 3_600_000) return "fresh";
    if (!server) return "not_configured";
    const rows = await twoYears(student);
    if (rows === null) {
      console.warn(JSON.stringify({ event: "long_bills_read_failed", read: "transactions" }));
      return "failed";
    }
    const bills = findLongCycleBills(rows, today, saved.value.bills);
    const { error } = await server.rpc("save_long_cycle_bills", { p_student_id: student.studentId, p_bills: bills });
    if (error?.code === FUNCTION_MISSING) return "missing";
    if (error) {
      // The code only: never a merchant or an amount.
      console.warn(JSON.stringify({ event: "long_bills_save_failed", code: error.code ?? null }));
      return "failed";
    }
    return "saved";
  } catch {
    console.warn(JSON.stringify({ event: "long_bills_failed" }));
    return "failed";
  }
}
