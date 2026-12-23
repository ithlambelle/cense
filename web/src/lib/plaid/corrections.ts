// Created with Claude Code (2026-12-23). A student's corrections to what
// counts as spending (transaction_corrections,
// 20261223120000_transaction_corrections.sql): read with their own session,
// saved and undone only by the server for the student in the verified session,
// as income answers are. Until the migration is applied the table is missing:
// nothing is left out and the screen offers no correction.
import "server-only";

import type { Student } from "@/lib/api/auth";
import { NO_CORRECTIONS, spendingLists, type Correction, type Corrections, type SpendingLists } from "@/lib/budget/corrections";
import type { MonthTransactionRow } from "@/lib/budget/line-transactions";
import { payerKey } from "@/lib/budget/recurring";
import { monthSpending, type SpendingPart } from "@/lib/safe-to-spend/plan";
import { monthTransactions } from "@/lib/safe-to-spend/plan-inputs";
import { createServiceClient } from "@/lib/supabase/service";

import { monthTransactionRows, readAllPages } from "./pages";

const MISSING = new Set(["PGRST205", "PGRST202", "42P01", "42883"]);
type DatabaseError = { code?: string; message: string };
type Result<T> = { ok: true; value: T } | { ok: false; error: DatabaseError };

// available: false until the migration is applied.
export type CorrectionsRead = { corrections: Corrections; available: boolean };

type CorrectionRow = { transaction_id: string; left_out_cents: number | string; for_transaction_id: string | null };

export async function readCorrections(student: Student): Promise<Result<CorrectionsRead>> {
  const read = await readAllPages<CorrectionRow>((from, to) =>
    student.supabase.from("transaction_corrections").select("transaction_id, left_out_cents, for_transaction_id").eq("student_id", student.studentId).order("transaction_id").range(from, to),
  );
  if (!read.ok) return MISSING.has(read.error.code ?? "") ? { ok: true, value: { corrections: NO_CORRECTIONS, available: false } } : read;
  const corrections = new Map<string, Correction>();
  for (const row of read.value) {
    const cents = Number(row.left_out_cents);
    if (Number.isSafeInteger(cents) && cents > 0) corrections.set(row.transaction_id, { leftOutCents: cents, forId: row.for_transaction_id });
  }
  return { ok: true, value: { corrections, available: true } };
}

// What the browser calls a transaction: an HMAC with the server's own secret
// (payerKey), bound to the student. Never the bank's id.
export const transactionKey = (studentId: string, transactionId: string) => payerKey(`transaction\n${studentId}\n${transactionId}`);

// One month as the planner read it, for the list behind its number.
export type MonthRead = CorrectionsRead & { month: string; rows: MonthTransactionRow[]; parts: SpendingPart[]; cents: number };

export type MonthSpending = SpendingLists & {
  month: string;
  totalCents: number;
  available: boolean;
  // Some of the month's payments are for bills, which are budgeted already.
  hasBills: boolean;
  // Each key's transaction id. Server only: never sent.
  ids: ReadonlyMap<string, string>;
};

const nextMonth = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10);

// `planned`: this month as the planner read it, so the list is the number's
// own. Any other month is every payment This month's lines count.
export async function loadMonthSpending(student: Student, month: string, planned: MonthRead | null): Promise<Result<MonthSpending>> {
  let read = planned?.month === month ? planned : null;
  let later: MonthTransactionRow[] = [];
  if (read === null) {
    const [rows, after, corrections] = await Promise.all([monthTransactionRows(student, month), monthTransactionRows(student, nextMonth(month)), readCorrections(student)]);
    if (!rows.ok) return rows;
    if (!after.ok) return after;
    if (!corrections.ok) return corrections;
    later = after.value as MonthTransactionRow[];
    const { cents, parts } = monthSpending(monthTransactions(rows.value, corrections.value.corrections), []);
    read = { month, rows: rows.value as MonthTransactionRow[], parts, cents, ...corrections.value };
  }
  const ids = new Map([...read.rows, ...later].map((row) => [transactionKey(student.studentId, row.transaction_id), row.transaction_id]));
  const lists = spendingLists(read.rows, read.parts, read.corrections, (id) => transactionKey(student.studentId, id), later);
  return { ok: true, value: { ...lists, month, totalCents: read.cents, available: read.available, hasBills: read.parts.includes("bill"), ids } };
}

export type CorrectionOutcome = Result<"saved" | "not_found" | "missing">;
type Saver = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DatabaseError | null }> };
function serverSaver(serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()): Saver | null {
  return serviceRoleKey ? (createServiceClient(serviceRoleKey) as unknown as Saver) : null;
}

async function call(name: string, args: Record<string, unknown>, server: Saver | null): Promise<CorrectionOutcome> {
  if (!server) return { ok: true, value: "missing" };
  const { data, error } = await server.rpc(name, args);
  if (error) return MISSING.has(error.code ?? "") ? { ok: true, value: "missing" } : { ok: false, error };
  return { ok: true, value: data === true ? "saved" : "not_found" };
}

export function saveCorrection(student: Student, transactionId: string, what: { leftOutCents: number } | { paidBackBy: string[]; mostCents: number }, server = serverSaver()): Promise<CorrectionOutcome> {
  return call(
    "save_transaction_correction_as",
    {
      p_student_id: student.studentId,
      p_transaction_id: transactionId,
      p_left_out_cents: "leftOutCents" in what ? what.leftOutCents : what.mostCents,
      p_paid_back_by: "paidBackBy" in what ? what.paidBackBy : null,
    },
    server,
  );
}

export function undoCorrection(student: Student, transactionId: string, server = serverSaver()): Promise<CorrectionOutcome> {
  return call("delete_transaction_correction_as", { p_student_id: student.studentId, p_transaction_id: transactionId }, server);
}
