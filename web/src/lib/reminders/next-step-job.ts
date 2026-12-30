// Created with Claude Code (2026-12-09). The next step email's part of the
// daily job, run after the card reminders (job.ts) with the same Resend
// call, unsubscribe link, one-a-day rule and reminder_sent copy to analytics.
//
// The database decides who is due and enforces the rules
// (claim_next_step_emails, 20261209120000_next_step_emails.sql): 3 days
// waited, never the same step twice, one in 14 days, never on a day a
// reminder went out, never after unsubscribing or with the kind turned off,
// and never a step already done. This sends exactly what the claim returns.
//
// Card reminders always come first. This runs only after they are sent, and
// asks for no more than NEXT_STEP_EMAIL_LIMIT and no more than the room the
// card reminders left under their own limit of 50 a run, so a run never
// sends more email than it could before this existed (Resend's free plan
// sends 100 a day in all).
//
// Never throws: a failure here is logged and reported, and can never undo or
// fail the card reminders already sent. Logs carry counts and codes only.
import "server-only";

import { captureServer, type ServerEvent, withAnalyticsOn } from "@/lib/analytics-server";
import { NEXT_STEP_IDS, type NextStepId } from "@/lib/home/next-step";
import type { ServiceClient } from "@/lib/supabase/service";

import { CLAIM_LIMIT, deliverEmail, SEND_INTERVAL_MS, TIME_BUDGET_MS, unsubscribeUrlFor, type ReminderJobConfig, type SendOutcome } from "./job";
import { buildNextStepEmail, NEXT_STEP_EMAIL_KIND, NEXT_STEP_EMAIL_LIMIT, NEXT_STEP_EMAIL_STEPS } from "./next-step-email";
import { nextStepEmailsOn } from "./next-step-record";

export type NextStepJobResult = {
  // NEXT_STEP_EMAILS is on. When false nothing below ran.
  on: boolean;
  claimed: number;
  sent: number;
  failed: number;
  // sent through Resend but not marked sent; retried after the 15-minute
  // claim window, with Resend's idempotency key guarding a second send
  unconfirmed: number;
  // claimed but not attempted because the run ran out of time; released
  deferred: number;
  // released for the last time (its third attempt): never tried again
  abandoned: number;
  // the claim itself failed (the database down, or the migration not applied)
  claimFailed: boolean;
};

export type NextStepJobOptions = {
  // The switch (NEXT_STEP_EMAILS); a test passes it.
  enabled?: boolean;
  // How many card reminders this run claimed: their emails went first, and
  // they count against the run's limit.
  remindersClaimed: number;
  // When the run began, on the same clock as `now` (the cron route's start).
  startedAt?: number;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  capture?: (events: ServerEvent[]) => Promise<void>;
};

export type ClaimedNextStepRow = { email_id: string; student_id: string; step: string; email: string };

// How many next step emails a run may claim after `remindersClaimed` card
// reminders: the small limit, or the room left under the run's 50 if less.
export function nextStepEmailRoom(remindersClaimed: number): number {
  return Math.max(0, Math.min(NEXT_STEP_EMAIL_LIMIT, CLAIM_LIMIT - Math.max(0, remindersClaimed)));
}

function log(event: string, fields: Record<string, unknown>, level: "log" | "error" = "log"): void {
  console[level](JSON.stringify({ event, ...fields }));
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const isStep = (value: string): value is NextStepId => (NEXT_STEP_IDS as readonly string[]).includes(value);

export async function runNextStepEmails(
  supabase: ServiceClient,
  config: ReminderJobConfig,
  { enabled = nextStepEmailsOn(), remindersClaimed, startedAt, fetch: fetchImpl = fetch, sleep = defaultSleep, now = Date.now, capture = captureServer }: NextStepJobOptions,
): Promise<NextStepJobResult> {
  const result: NextStepJobResult = { on: enabled, claimed: 0, sent: 0, failed: 0, unconfirmed: 0, deferred: 0, abandoned: 0, claimFailed: false };
  // Off: the database is never asked.
  if (!enabled) return result;
  const started = startedAt ?? now();
  const room = nextStepEmailRoom(remindersClaimed);
  // No room under the run's limit, or no time left: none is claimed, so none
  // uses one of its 3 attempts. They wait for tomorrow's run.
  if (room === 0 || now() - started > TIME_BUDGET_MS) {
    log("next_step_job", { ...result });
    return result;
  }

  let rows: ClaimedNextStepRow[];
  try {
    const claim = await supabase.rpc("claim_next_step_emails", { p_limit: room, p_steps: [...NEXT_STEP_EMAIL_STEPS] });
    if (claim.error) throw Object.assign(new Error("claim failed"), { code: claim.error.code });
    rows = (claim.data ?? []) as ClaimedNextStepRow[];
  } catch (error) {
    log("database_error", { operation: "next_step_claim", code: (error as { code?: string }).code ?? "unexpected" }, "error");
    return { ...result, claimFailed: true };
  }
  result.claimed = rows.length;
  const sent: ServerEvent<"reminder_sent">[] = [];

  // Claimable again on the student's next day. True from the database means
  // that was its last attempt.
  async function release(row: ClaimedNextStepRow): Promise<void> {
    try {
      const released = await supabase.rpc("release_next_step_email", { p_id: row.email_id });
      if (released.error) {
        log("database_error", { operation: "next_step_release", code: released.error.code }, "error");
      } else if (released.data === true) {
        result.abandoned += 1;
        log("next_step_abandoned", { step: row.step }, "error");
      }
    } catch {
      log("database_error", { operation: "next_step_release", code: "unexpected" }, "error");
    }
  }

  for (const [index, row] of rows.entries()) {
    if (now() - started > TIME_BUDGET_MS) {
      await release(row);
      result.deferred += 1;
      continue;
    }
    // Resend's rate: also after the card reminder just before the first one.
    if (index > 0 || remindersClaimed > 0) await sleep(SEND_INTERVAL_MS);

    let outcome: SendOutcome;
    try {
      // A step this build does not know (a newer database): nothing is sent.
      if (!isStep(row.step)) throw Object.assign(new Error("unknown step"), { name: "unknown_step" });
      const unsubscribeUrl = unsubscribeUrlFor(row.student_id, config);
      outcome = await deliverEmail(
        buildNextStepEmail(row.step, { appUrl: config.appUrl, unsubscribeUrl }),
        { to: row.email, idempotencyKey: `next-step-${row.email_id}`, unsubscribeUrl },
        config,
        fetchImpl,
      );
    } catch (error) {
      outcome = { ok: false, status: null, code: error instanceof Error ? error.name : "build_failed" };
    }

    if (!outcome.ok) {
      log("next_step_send_failed", { step: row.step, status: outcome.status, code: outcome.code }, "error");
      await release(row);
      result.failed += 1;
      continue;
    }

    // marked sent, tried twice so a passing blip does not leave it unconfirmed
    let marked: { data: unknown; error: { code?: string } | null };
    try {
      marked = await supabase.rpc("mark_next_step_email_sent", { p_id: row.email_id });
      if (marked.error) marked = await supabase.rpc("mark_next_step_email_sent", { p_id: row.email_id });
    } catch {
      marked = { data: null, error: { code: "unexpected" } };
    }
    if (marked.error || marked.data !== true) {
      log("next_step_mark_sent_failed", { code: marked.error?.code ?? "not_marked" }, "error");
      result.unconfirmed += 1;
      continue;
    }
    result.sent += 1;
    // A copy of the row now marked sent: the row id is the event id.
    sent.push({ event: "reminder_sent", studentId: row.student_id, properties: { kind: NEXT_STEP_EMAIL_KIND }, uuid: row.email_id });
  }

  // one profile read for every student sent to; never fails the run
  try {
    await capture(await withAnalyticsOn(supabase, sent));
  } catch {
    log("next_step_analytics_failed", {}, "error");
  }
  log("next_step_job", { ...result });
  return result;
}
