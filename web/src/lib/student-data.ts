import "server-only";

import {
  APPLICATION_DETAIL_FIELDS,
  APPLICATION_FIELDS,
  applicationDetailFromRow,
  applicationFromRow,
  type Application,
  type ApplicationDetail,
  type ApplicationDetailRow,
  type ApplicationRow,
} from "@/lib/api/application";
import { validAnswers } from "@/lib/api/quiz-answers";
import { quizAnswersSchema } from "@/lib/api/schemas";
import type { QuizAnswers } from "@/lib/quiz/questions";
import {
  calendarDate,
  REMINDER_SETTINGS_FIELDS,
  reminderSettingsFromRow,
  safeTimeZone,
  type ReminderSettings,
  type ReminderSettingsRow,
} from "@/lib/api/reminders";
import type { Budget } from "@/lib/api/budget";
import type { Goal } from "@/lib/api/goals";
import { coversMonth } from "@/lib/budget/lines";
import { loadBudget } from "@/lib/budget/store";
import type { Card } from "@/lib/cards/catalog";
import { loadGoal } from "@/lib/goals/store";
import type { Student } from "@/lib/api/auth";
import { findCard, listCards } from "@/lib/cards/catalog";
import { comingUpCardNames, type ComingUpCard } from "@/lib/home/coming-up";
import { firstStatementEmailUpcoming } from "@/lib/home/state";
import { answeredCount } from "@/lib/quiz/progress";
import { computeOfferedResult, type ResultView } from "@/lib/results/compute";
import { spendingProfile, type SpendingProfile } from "@/lib/results/value";
import { evaluateFit, type CardFit } from "@/lib/rules/fit-tier";

export type StudentSnapshot = {
  applications: Application[];
  quiz: ResultView;
  // How many quiz questions are answered, counted as the quiz counts them: it
  // reopens on the first unanswered one (0 before starting).
  quizAnswered: number;
};

// What a signed-in screen needs to decide what to show, read on the server
// with the student's own session (RLS limits every read to their rows). Both
// tables are readable by students; nothing here writes.
export async function loadStudentSnapshot(student: Student): Promise<StudentSnapshot> {
  const [applications, answers] = await Promise.all([loadApplications(student), readQuizAnswers(student, "snapshot_read")]);
  return {
    applications,
    // Never a card the student already has.
    quiz: computeOfferedResult(answers, listCards(), applications),
    quizAnswered: answeredCount(answers),
  };
}

// Every tracked card, most recently changed first, for screens that do not
// need the quiz (a card's page).
export async function loadApplications(student: Student): Promise<Application[]> {
  const { data, error } = await student.supabase
    .from("card_applications")
    .select(APPLICATION_FIELDS)
    .eq("student_id", student.studentId)
    .order("updated_at", { ascending: false });
  if (error) throw new Error("Could not read the student's cards.");
  return (data as ApplicationRow[]).map(applicationFromRow);
}

// Only the quiz result, for screens that show the match but not the tracked
// cards (the Cards tab).
export async function loadQuizResult(student: Student): Promise<ResultView> {
  const [applications, answers] = await Promise.all([loadApplications(student), readQuizAnswers(student, "result_read")]);
  return computeOfferedResult(answers, listCards(), applications);
}

// What a card's page needs from the student's quiz, from one read: how that
// card fits their answers (the tier and reasons Your match shows; null before
// the quiz is finished, or for a card the rules do not tier) and their
// spending answer, for the card's year-one estimate (null when they skipped it
// or gave no monthly band).
export async function loadCardQuiz(student: Student, card: Card): Promise<{ fit: CardFit | null; profile: SpendingProfile | null }> {
  const answers = await readQuizAnswers(student, "card_read");
  const parsed = quizAnswersSchema.safeParse(answers);
  const result = parsed.success ? evaluateFit(parsed.data, [card]) : null;
  const fit = result?.status === "complete" ? (result.cards.find((entry) => entry.cardId === card.id) ?? null) : null;
  return { fit, profile: spendingProfile(answers) };
}

// The student's answer to "Do you have credit in your own name?", or null
// before they give one (the denial plan words its first option by it).
export async function loadQuizStanding(student: Student): Promise<NonNullable<QuizAnswers["standing"]> | null> {
  const parsed = quizAnswersSchema.safeParse(await readQuizAnswers(student, "standing_read"));
  return parsed.success ? (parsed.data.standing ?? null) : null;
}

// Read the same way as GET /quiz: a draft the schema now rejects (an old
// field, a retired choice) keeps its valid answers, so Home matches what the
// quiz resumes from instead of treating the student as not started.
async function readQuizAnswers(student: Student, operation: string) {
  const draft = await student.supabase.from("quiz_drafts").select("answers").eq("student_id", student.studentId).maybeSingle();
  if (draft.error) throw new Error("Could not read the student's quiz.");
  const answers = validAnswers(draft.data?.answers ?? {});
  if (answers.dropped) console.warn(JSON.stringify({ event: "quiz_draft_invalid", operation }));
  return answers.kept;
}

// One tracked card, if it belongs to this student (RLS returns nothing otherwise).
export async function loadApplication(student: Student, applicationId: string): Promise<Application | null> {
  const { data, error } = await student.supabase
    .from("card_applications")
    .select(APPLICATION_FIELDS)
    .eq("id", applicationId)
    .eq("student_id", student.studentId)
    .maybeSingle();
  if (error) throw new Error("Could not read the student's card.");
  return data ? applicationFromRow(data as ApplicationRow) : null;
}

// Whether the student added this card themselves ("I already have a card").
// Only those can be removed (DELETE /applications/{id}); a card applied for
// through Cense is the record of what the issuer decided.
export async function addedByHand(student: Student, applicationId: string): Promise<boolean> {
  const { data, error } = await student.supabase
    .from("card_applications")
    .select("source")
    .eq("id", applicationId)
    .eq("student_id", student.studentId)
    .maybeSingle();
  if (error) throw new Error("Could not read the student's card.");
  return (data as { source: string } | null)?.source === "added";
}

// One tracked card with its denial reason and note, autopay and closing and
// due days, read as GET /applications/{id} reads it. Null when it is not this
// student's.
export async function loadApplicationDetail(student: Student, applicationId: string): Promise<ApplicationDetail | null> {
  const { data, error } = await student.supabase
    .from("card_applications")
    .select(APPLICATION_DETAIL_FIELDS)
    .eq("id", applicationId)
    .eq("student_id", student.studentId)
    .maybeSingle();
  if (error) throw new Error("Could not read the student's card.");
  return data ? applicationDetailFromRow(data as ApplicationDetailRow) : null;
}

// The student's reminder settings, read as GET /me/reminder-settings reads
// them. A student without a profile row yet gets the database defaults: every
// reminder on.
export async function loadReminderSettings(student: Student): Promise<ReminderSettings> {
  const { data, error } = await student.supabase
    .from("profiles")
    .select(REMINDER_SETTINGS_FIELDS)
    .eq("student_id", student.studentId)
    .maybeSingle();
  if (error) throw new Error("Could not read the student's reminder settings.");
  return data
    ? reminderSettingsFromRow(data as ReminderSettingsRow)
    : { emailsOn: true, statementClosing: true, paymentDue: true, checkAutopay: true, applicationUpdates: true };
}

// The ids of the student's denied cards still waiting on the issuer's letter
// (denial_reason no_letter_yet), so Home's "Your other cards" opens their
// denial options rather than their plan. Null when the read fails.
export async function loadWaitingOnLetter(student: Student): Promise<string[] | null> {
  const { data, error } = await student.supabase
    .from("card_applications")
    .select("id")
    .eq("student_id", student.studentId)
    .eq("status", "rejected")
    .eq("denial_reason", "no_letter_yet");
  if (error) {
    console.warn(JSON.stringify({ event: "waiting_on_letter_read_failed" }));
    return null;
  }
  return (data as { id: string }[]).map((row) => row.id);
}

// The ids of the student's denied cards still waiting on the issuer's letter
// (denial_reason no_letter_yet), so Home's "Your other cards" opens their
// denial options rather than their plan. Null when the read fails.
export async function loadWaitingOnLetter(student: Student): Promise<string[] | null> {
  const { data, error } = await student.supabase
    .from("card_applications")
    .select("id")
    .eq("student_id", student.studentId)
    .eq("status", "rejected")
    .eq("denial_reason", "no_letter_yet");
  if (error) {
    console.warn(JSON.stringify({ event: "waiting_on_letter_read_failed" }));
    return null;
  }
  return (data as { id: string }[]).map((row) => row.id);
}

// What Home's Coming up needs besides the bills (D1): every approved card with
// its closing and due days, limit and autopay, named as its rows name it, and
// the student's calendar date in their time zone (New York when none is
// saved), read as the reminders read it. Null when either read fails, so Home
// leaves Coming up out rather than failing.
export async function loadComingUpCards(student: Student): Promise<{ cards: ComingUpCard[]; today: string } | null> {
  const [applications, profile] = await Promise.all([
    student.supabase
      .from("card_applications")
      .select(APPLICATION_DETAIL_FIELDS)
      .eq("student_id", student.studentId)
      .eq("status", "approved"),
    student.supabase.from("profiles").select("time_zone").eq("student_id", student.studentId).maybeSingle(),
  ]);
  let rows: ApplicationDetail[];
  try {
    if (applications.error || profile.error) throw new Error("read failed");
    rows = (applications.data as ApplicationDetailRow[]).map(applicationDetailFromRow);
  } catch {
    console.warn(JSON.stringify({ event: "coming_up_read_failed" }));
    return null;
  }
  const names = comingUpCardNames(
    rows.map((row) => ({
      applicationId: row.id,
      cardName: row.cardName,
      brand: row.cardId ? (findCard(row.cardId)?.brand ?? null) : null,
    })),
  );
  const timeZone = safeTimeZone((profile.data as { time_zone: string | null } | null)?.time_zone);
  return {
    today: calendarDate(new Date().toISOString(), timeZone),
    cards: rows.map((row) => ({
      applicationId: row.id,
      name: names.get(row.id) ?? row.cardName,
      creditLimitCents: row.creditLimitCents,
      spendLimitCents: row.spendLimitCents,
      statementClosingDay: row.statementClosingDay,
      paymentDueDay: row.paymentDueDay,
      autopayStatus: row.autopayStatus === "on" || row.autopayStatus === "off" ? row.autopayStatus : "unknown",
    })),
  };
}

// What the payment reminder screen starts from: one card with its closing and
// due days, the student's reminder settings (the same reads as GET
// /applications/{id} and GET /me/reminder-settings), and whether this card's
// one first-statement email is still to come (firstStatementEmailUpcoming in
// lib/home/state.ts), read from its scheduled reminder. Null when the card is
// not theirs.
export async function loadReminderSetup(
  student: Student,
  applicationId: string,
): Promise<{ application: ApplicationDetail; settings: ReminderSettings; firstStatementEmail: boolean } | null> {
  const [application, settings, scheduled, profile] = await Promise.all([
    student.supabase
      .from("card_applications")
      .select(`${APPLICATION_DETAIL_FIELDS}, source`)
      .eq("id", applicationId)
      .eq("student_id", student.studentId)
      .maybeSingle(),
    loadReminderSettings(student),
    // At most one per card (refresh_reminders schedules it once).
    student.supabase
      .from("reminders")
      .select("occurrence, sent_at, attempts")
      .eq("card_application_id", applicationId)
      .eq("student_id", student.studentId)
      .eq("kind", "check_autopay")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    student.supabase.from("profiles").select("time_zone").eq("student_id", student.studentId).maybeSingle(),
  ]);
  if (application.error) throw new Error("Could not read the student's card.");
  if (scheduled.error || profile.error) throw new Error("Could not read the student's reminders.");
  if (!application.data) return null;
  const row = application.data as ApplicationDetailRow & { source: "application" | "added" };
  const detail = applicationDetailFromRow(row);
  const email = scheduled.data as { occurrence: string; sent_at: string | null; attempts: number } | null;
  const timeZone = safeTimeZone((profile.data as { time_zone: string | null } | null)?.time_zone);
  return {
    application: detail,
    settings,
    firstStatementEmail: firstStatementEmailUpcoming({
      source: row.source,
      autopayStatus: detail.autopayStatus,
      statementClosingDay: detail.statementClosingDay,
      checkAutopay: settings.checkAutopay,
      scheduled: email && { occurrence: email.occurrence, sentAt: email.sent_at, attempts: email.attempts },
      today: calendarDate(new Date().toISOString(), timeZone),
    }),
  };
}

// How far back the oldest transaction is looked for, as the post-link reading
// reads (bank-link/findings, READ_DAYS): far enough to reach the start of the
// last full month.
const HISTORY_DAYS = 124;

// What Home's next step needs besides safe to spend, the cards and the quiz
// (lib/home/next-step.ts): whether the student confirmed last month (Looks
// right), last month's budget only when the bank's history covers the whole
// month, and their goal. Read together, alongside Home's other reads. Null
// when any read fails, so Home leaves the step out rather than guess it.
export async function loadNextStepData(student: Student): Promise<{ budgetChecked: boolean; lastMonth: Budget | null; goal: Goal | null } | null> {
  const { supabase, studentId } = student;
  const [profile, budget, oldest, goal] = await Promise.all([
    supabase.from("profiles").select("budget_checked_at").eq("student_id", studentId).maybeSingle(),
    // The set-aside is not read here: the step compares money in and out only.
    loadBudget(student, 0),
    // Only the oldest date, so one row comes back.
    supabase.rpc("my_recent_transactions", { p_days: HISTORY_DAYS }).select("posted_on").order("posted_on", { ascending: true }).limit(1),
    loadGoal(student),
  ]);
  if (profile.error || !budget.ok || oldest.error || !goal.ok) {
    console.warn(JSON.stringify({ event: "next_step_read_failed" }));
    return null;
  }
  const first = ((oldest.data ?? []) as { posted_on: string }[])[0]?.posted_on ?? null;
  return {
    budgetChecked: (profile.data as { budget_checked_at: string | null } | null)?.budget_checked_at != null,
    lastMonth: coversMonth(budget.value.month, first) ? budget.value : null,
    goal: goal.value,
  };
}
