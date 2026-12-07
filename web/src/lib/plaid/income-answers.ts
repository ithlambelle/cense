// Created with Claude Code (2026-12-07). The student's income answers (safe
// to spend v2.1, phase 3): "the least you're sure you'll make in a month" and
// what they said about a payer ("Is this your paycheck?", "How often are you
// paid?"). Read with the student's own session (row level security); saved
// and undone only by the server, with the service role, for the student in
// the verified session (Dec 8: with the student's own session the API's
// checks, the 3-month average cap and payer keys from the current reading,
// could be skipped by calling the functions directly). Tables and functions:
// supabase/migrations/20261207130000_income_answers.sql.
//
// Until Ben applies that migration the tables and functions are missing: the
// read answers "missing" and no question is shown (it could not be saved), so
// safe to spend works exactly as before.
import "server-only";

import type { Student } from "@/lib/api/auth";
import { todayDate } from "@/lib/api/safe-to-spend";
import { PAYCHECK_ANSWERS, type IncomeAnswers, type PaycheckAnswer } from "@/lib/safe-to-spend/income-questions";
import { createServiceClient } from "@/lib/supabase/service";

// A table or function the Data API does not know (not applied yet):
// PostgREST's own codes, or Postgres's when it reaches the database.
const MISSING = new Set(["PGRST205", "PGRST202", "42P01", "42883"]);
type DatabaseError = { code?: string; message: string };

export type AnswersRead = { ok: true; value: IncomeAnswers } | { ok: false; missing: boolean; error: DatabaseError };

const isAnswer = (value: unknown): value is PaycheckAnswer => typeof value === "string" && (PAYCHECK_ANSWERS as readonly string[]).includes(value);

// Both answers, read together. A row of an unknown shape is left out, never thrown.
export async function readIncomeAnswers(student: Student): Promise<AnswersRead> {
  const [least, paychecks] = await Promise.all([
    student.supabase.from("income_answers").select("least_monthly_cents").eq("student_id", student.studentId).maybeSingle(),
    student.supabase.from("paycheck_answers").select("payer_key, answer, answered_at").eq("student_id", student.studentId),
  ]);
  const error = least.error ?? paychecks.error;
  if (error) return { ok: false, missing: MISSING.has(error.code ?? ""), error };
  const cents = Number((least.data as { least_monthly_cents: number | string } | null)?.least_monthly_cents ?? NaN);
  const answers = new Map<string, PaycheckAnswer>();
  // The day each was answered, on the student's calendar (todayDate): a Yes
  // counts from then in this month's pace (Dec 8).
  const answeredOn = new Map<string, string>();
  for (const row of (paychecks.data ?? []) as { payer_key: unknown; answer: unknown; answered_at?: unknown }[]) {
    if (typeof row.payer_key !== "string" || !isAnswer(row.answer)) continue;
    answers.set(row.payer_key, row.answer);
    const at = typeof row.answered_at === "string" ? new Date(row.answered_at) : null;
    if (at && Number.isFinite(at.getTime())) answeredOn.set(row.payer_key, todayDate(at));
  }
  return { ok: true, value: { leastMonthlyCents: Number.isSafeInteger(cents) && cents >= 0 ? cents : null, paychecks: answers, answeredOn } };
}

// saved; not_linked (no bank, nothing saved); missing (not applied yet, or
// no service role key here: nothing can be saved).
export type SaveOutcome = { ok: true; value: "saved" | "not_linked" | "missing" } | { ok: false; error: DatabaseError };

type Saver = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DatabaseError | null }> };
function serverSaver(serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()): Saver | null {
  return serviceRoleKey ? (createServiceClient(serviceRoleKey) as unknown as Saver) : null;
}

// The route has checked the student's session and the answer first.
async function save(student: Student, name: string, args: Record<string, unknown>, server: Saver | null): Promise<SaveOutcome> {
  if (!server) return { ok: true, value: "missing" };
  const { data, error } = await server.rpc(name, { p_student_id: student.studentId, ...args });
  if (error && MISSING.has(error.code ?? "")) return { ok: true, value: "missing" };
  if (error) return { ok: false, error };
  return { ok: true, value: data === true ? "saved" : "not_linked" };
}

export function saveLeastIncome(student: Student, leastMonthlyCents: number, server = serverSaver()): Promise<SaveOutcome> {
  return save(student, "save_least_income_as", { p_least_monthly_cents: leastMonthlyCents }, server);
}

// bankId: the bank the payer's pay lands in (bank_items.id), so its
// disconnect takes this answer and no other (Dec 8); null when unknown.
export function savePaycheckAnswer(student: Student, payerKey: string, answer: PaycheckAnswer, bankId: string | null, server = serverSaver()): Promise<SaveOutcome> {
  return save(student, "save_paycheck_answer_as", { p_payer_key: payerKey, p_answer: answer, p_bank_id: bankId }, server);
}

// Undoes an answer about one payer (Profile, "Paychecks you answered", Dec
// 8): "saved" when one was deleted, "not_linked" when there was none.
export function deletePaycheckAnswer(student: Student, payerKey: string, server = serverSaver()): Promise<SaveOutcome> {
  return save(student, "delete_paycheck_answer_as", { p_payer_key: payerKey }, server);
}
