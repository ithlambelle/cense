import type { Application, ApplicationDetail } from "../api/application";
import type { ReminderSettings } from "../api/reminders";
import { monthDay } from "../reminders/in-app";
import { addDays, nextOnDay } from "../reminders/schedule";
import type { ResultOption, ResultView } from "../results/compute";
import { applicationPath, cardSetupPath, deniedPath } from "../routes";

export type HomeState =
  // No complete quiz and nothing tracked. `answered` is how many questions are
  // answered (0 before starting); the quiz reopens on the next one.
  | { kind: "no_quiz"; answered: number }
  // A complete quiz with a match, and nothing tracked yet. Home shows the top
  // match; the other options are on the result.
  | { kind: "matched"; result: ResultOption }
  // A complete quiz where no listed card fits, and nothing tracked yet.
  | { kind: "no_card"; reason: string | null }
  // At least one tracked card. `primary` sets the next step; `others` are listed below.
  | { kind: "tracking"; primary: Application; others: Application[] };

// The leading card's own fields Home reads beyond the list: the denial reason
// and note for a denied card, autopay, the saved due day and the spend limit
// for an approved one.
export type CardDetail = Pick<
  ApplicationDetail,
  "denialReason" | "denialReasonNote" | "autopayStatus" | "autopayPaymentType" | "statementClosingDay" | "paymentDueDay" | "spendLimitCents"
>;

// The reminder settings the reminder star depends on.
export type StarSettings = Pick<ReminderSettings, "paymentDue" | "statementClosing" | "emailsOn">;
export const ALL_REMINDERS_ON: StarSettings = { paymentDue: true, statementClosing: true, emailsOn: true };

// Whether a card's payment reminder is really on: its due day is saved, the
// due-date email is on and reminder emails are not off. With autopay on, no
// due-date email goes out for the card (claim_due_reminders skips it), so it
// is both days saved and the statement email on instead. The reminder star
// on Home and on the plan needs this as well as its saved step. The settings
// cover every card, so turning an email off from another card, or in
// Reminder settings, puts this card's star out too (Reminders audit R-08);
// turning it back on lights it again, as the step is still saved.
export function paymentReminderOn(
  detail: Pick<ApplicationDetail, "autopayStatus" | "statementClosingDay" | "paymentDueDay"> | null,
  settings: StarSettings,
): boolean {
  if (!detail || !settings.emailsOn) return false;
  if (detail.autopayStatus === "on") {
    return detail.statementClosingDay !== null && detail.paymentDueDay !== null && settings.statementClosing;
  }
  return detail.paymentDueDay !== null && settings.paymentDue;
}

// When a set-up card's next statement closes ("Dec 12"), from its saved
// closing day and the student's calendar date (YYYY-MM-DD), found the way the
// reminder emails find it. Today counts, as the statement closes today. Null
// when either is missing.
export function nextStatementLabel(statementClosingDay: number | null, today: string | null): string | null {
  if (statementClosingDay === null || today === null || !Number.isInteger(statementClosingDay)) return null;
  if (statementClosingDay < 1 || statementClosingDay > 31) return null;
  return monthDay(nextOnDay(statementClosingDay, today));
}

// The card's first-statement email (check_autopay) as scheduled, if it is.
export type FirstStatementEmail = { occurrence: string; sentAt: string | null; attempts: number };

// Whether that one email is still to come, so the setup screen can name it.
// Only for a card the student just got (source "application"), with the email
// on and autopay not on; then either the card's days are not saved yet (it is
// scheduled when they are), or it is scheduled, not sent, has tries left and
// is inside its window: 3 days after the first statement closed, the
// database's rule. Once it has gone, or its window has passed, the screen no
// longer promises it. `today` is the student's calendar date (YYYY-MM-DD).
export function firstStatementEmailUpcoming({
  source,
  autopayStatus,
  statementClosingDay,
  checkAutopay,
  scheduled,
  today,
}: {
  source: "application" | "added";
  autopayStatus: string;
  statementClosingDay: number | null;
  checkAutopay: boolean;
  scheduled: FirstStatementEmail | null;
  today: string;
}): boolean {
  if (source !== "application" || !checkAutopay || autopayStatus === "on") return false;
  if (statementClosingDay === null) return true;
  return scheduled !== null && scheduled.sentAt === null && scheduled.attempts < 3 && addDays(scheduled.occurrence, 3) >= today;
}

// What an approved card's page says about its payment reminders: not set
// until its days are saved, then on while any of its two emails is on.
export type ReminderStatus = "on" | "off" | "not_set";

export function reminderStatus(
  detail: Pick<ApplicationDetail, "statementClosingDay" | "paymentDueDay">,
  settings: Pick<ReminderSettings, "emailsOn" | "statementClosing" | "paymentDue">,
): ReminderStatus {
  if (detail.statementClosingDay === null || detail.paymentDueDay === null) return "not_set";
  return settings.emailsOn && (settings.paymentDue || settings.statementClosing) ? "on" : "off";
}

// Only an approved or denied leading card needs them.
export function needsDetail(state: HomeState): state is Extract<HomeState, { kind: "tracking" }> {
  return state.kind === "tracking" && state.primary.status !== "applied";
}

// What Home shows (plan default P-2, 2026-10-16). Tracked cards always win
// over the quiz: once a student has applied or added a card, that is their
// next step. Among tracked cards the most recently changed one leads, so the
// newest decision is what Home talks about. Ties keep the API's order.
export function homeState(applications: Application[], quiz: ResultView, quizAnswered: number): HomeState {
  if (applications.length > 0) {
    const [primary, ...others] = byLatestChange(applications);
    return { kind: "tracking", primary, others };
  }
  if (quiz.kind === "match") return { kind: "matched", result: quiz.options[0] };
  if (quiz.kind === "no_card") return { kind: "no_card", reason: quiz.reason };
  return { kind: "no_quiz", answered: quizAnswered };
}

// Home's order for tracked cards: the most recently changed first, so the one
// Home leads with is first and "Your other cards" follow. Ties keep the order
// given. The Cards tab lists every tracked card in this order too.
export function byLatestChange(applications: Application[]): Application[] {
  return [...applications].sort((a, b) => Date.parse(b.statusUpdatedAt) - Date.parse(a.statusUpdatedAt));
}

// A tracked card's status, in the words of the designers' status pill.
export const STATUS_PILLS: Record<Application["status"], string> = {
  applied: "APPLIED",
  approved: "APPROVED",
  // Ben, 2026-10-23 (Flow 2 C9).
  rejected: "NOT APPROVED",
};

// Where a tracked card that Home does not lead with opens. Each card opens
// where its next step is: an applied card Mark result, a denied card its
// five-step plan (or the denial options while it waits on the letter), as
// Home's own denied card does, and an approved card its setup list, as Home's
// approved card does (persona walk, Nov 25: a second card opened the old
// first-month plan, and a denied one the reason question again). Here rather
// than in home-view.tsx so the public Cards tab can use it without loading
// Home's screen.
export function otherCardHref(application: Application, waitingOnLetter: readonly string[]): string {
  if (application.status === "applied") return applicationPath(application.id);
  if (application.status === "rejected") {
    return deniedPath(waitingOnLetter.includes(application.id) ? "options" : "plan", application.id);
  }
  return cardSetupPath(application.id);
}

// Every card a student tracks, in Home's order (the one Home leads with
// first), and the ids of the denied ones still waiting on the issuer's letter.
export type TrackedCards = { cards: Application[]; waitingOnLetter: readonly string[] };

// Which approved card the first-month plan is for: the one asked for (from
// Home's "Your other cards"), or else the most recently changed approved card.
// A card that is not approved, or not this student's, is never shown.
export function planApplication(applications: Application[], requestedId: string | null): Application | null {
  const approved = applications
    .filter((application) => application.status === "approved")
    .sort((a, b) => Date.parse(b.statusUpdatedAt) - Date.parse(a.statusUpdatedAt));
  return approved.find((application) => application.id === requestedId) ?? approved[0] ?? null;
}

// The tracked card a card's page shows the status of: the most recently
// changed one for that card still open to update (applied or approved), or
// else the most recent. Null when the student does not track that card.
export function cardApplication(applications: Application[], cardId: string): Application | null {
  const forCard = applications
    .filter((application) => application.cardId === cardId)
    .sort((a, b) => Date.parse(b.statusUpdatedAt) - Date.parse(a.statusUpdatedAt));
  return forCard.find((application) => application.status !== "rejected") ?? forCard[0] ?? null;
}

// Home celebrates a card once, on the arrival from Mark result that just
// approved it (?celebrate=<id>). Any other id, or a card that is not the one
// Home leads with, is ignored.
export function celebrating(state: HomeState, celebrateId: string | null): boolean {
  return state.kind === "tracking" && state.primary.status === "approved" && state.primary.id === celebrateId;
}

// The letter in the profile circle. There is no saved name yet (display_name
// arrives with #41), so it is the first letter of the email for now.
export function profileInitial(email: string | null): string {
  return email?.trim().charAt(0).toUpperCase() ?? "";
}
