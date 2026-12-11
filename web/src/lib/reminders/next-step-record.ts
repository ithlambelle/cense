// Created with Claude Code (2026-12-09). How the next step email knows which
// step a student is on without the daily job working it out: Home tells the
// database each time it is opened (record_next_step,
// supabase/migrations/20261209120000_next_step_emails.sql), with the
// student's own session, exactly the step it showed. The job has no student
// session, cannot ask whether a student may link a bank (lib/plaid/pilot.ts)
// and must not read balances or transactions on a schedule, so it never
// decides the step itself.
import "server-only";

import type { Student } from "@/lib/api/auth";
import { NEXT_STEPS_SETTING_FIELD } from "@/lib/api/reminders";
import type { NextStep, NextStepId } from "@/lib/home/next-step";

// The switch for the whole feature. NEXT_STEP_EMAILS=on turns on Home's
// recording, the daily job's sending and the "Your next step" row in
// Reminder settings; anything else, or unset, and none of them runs and the
// database is never asked (so the app is the same before and after the
// migration is applied). Server only, read from Vercel's environment
// variables, like SAFE_TO_SPEND_MODEL.
export function nextStepEmailsOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.NEXT_STEP_EMAILS?.trim() === "on";
}

// The step to record for the email: the one Home shows, or null when it
// shows none or there is nothing left to do on it. "Your goals" with an
// accepted plan is Home's resting state ("Your plan is set. Change it
// anytime."), not something to come back for.
export function stepToRecord(step: Pick<NextStep, "id"> | null, goalAccepted: boolean): NextStepId | null {
  if (!step) return null;
  if (step.id === "your_goals" && goalAccepted) return null;
  return step.id;
}

// Tells the database the step Home showed (null: none). Never throws and
// never fails Home: a failed call (the database down, or the migration not
// applied) is logged with its code only.
export async function recordNextStep(student: Pick<Student, "supabase">, step: NextStepId | null): Promise<void> {
  try {
    const { error } = await student.supabase.rpc("record_next_step", { p_step: step });
    if (error) console.warn(JSON.stringify({ event: "next_step_record_failed", code: error.code ?? null }));
  } catch {
    console.warn(JSON.stringify({ event: "next_step_record_failed", code: "unexpected" }));
  }
}

// The student's "Your next step" setting for Reminder settings, or null when
// the email is switched off or the read fails: the screen then shows no row
// for it and is otherwise as it was.
export async function loadNextStepsSetting(student: Pick<Student, "supabase" | "studentId">): Promise<boolean | null> {
  if (!nextStepEmailsOn()) return null;
  try {
    const { data, error } = await student.supabase.from("profiles").select(NEXT_STEPS_SETTING_FIELD).eq("student_id", student.studentId).maybeSingle();
    if (error || !data) return null;
    const value = (data as { remind_next_steps?: unknown }).remind_next_steps;
    return typeof value === "boolean" ? value : null;
  } catch {
    return null;
  }
}
