import { apiRequest, failureMessage, isUnauthorized, type ApiFailure } from "./client";
import { savePlanStep } from "./plans";

// Saving the payment reminder screen (US-08, Figma 144:1822): the card's two
// days, the student's reminder choices, then the "Set a payment reminder"
// star on Home. Three requests, in that order, each only after the one before
// it worked, so the star never lights for reminders that were not saved.
// When the days are new or changed, a fourth asks for the confirmation email;
// it never fails the save, which is already done.

export type CardDays = { statementClosingDay: number; paymentDueDay: number };

// The two toggles the frame draws. Reminder settings belong to the student,
// not the card (GET and PATCH /me/reminder-settings), so they apply to every
// approved card they track. The third email, the autopay check after a new
// card's first statement, is switched on and off in Reminder settings.
export type ReminderChoices = { paymentDue: boolean; statementClosing: boolean };

// Which request failed. Everything before it was saved.
export type SetupStage = "days" | "choices" | "star";

export type ReminderSetupSave =
  // emailed: the confirmation email was sent, so the screen may say so.
  | { kind: "ok"; emailed: boolean }
  | { kind: "signed-out" }
  | { kind: "failed"; stage: SetupStage; message: string };

// A day of the month typed by the student: a whole number from 1 to 31, or null.
export function parseDay(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d{1,2}$/.test(trimmed)) return null;
  const day = Number(trimmed);
  return day >= 1 && day <= 31 ? day : null;
}

// Says what was saved before the failure, then the reason, so a student never
// has to guess whether their dates are in.
const SAVED_BEFORE: Record<SetupStage, string> = {
  days: "",
  choices: "Your dates are saved, but your reminder choices are not. ",
  star: "Your reminders are saved, but Home did not mark this step done. ",
};

function failed(stage: SetupStage, failure: ApiFailure): ReminderSetupSave {
  if (isUnauthorized(failure)) return { kind: "signed-out" };
  return { kind: "failed", stage, message: `${SAVED_BEFORE[stage]}${failureMessage(failure)}` };
}

export async function saveReminderSetup({
  applicationId,
  days,
  creditLimitCents,
  choices,
  savedChoices,
  emailsOn = true,
  confirm = false,
}: {
  applicationId: string;
  days: CardDays;
  // The bank's credit limit the student confirmed with the days ("Check your
  // card's dates"); left out everywhere else, so the saved limit is untouched.
  creditLimitCents?: number;
  choices: ReminderChoices;
  // The choices as last saved. Only the ones that differ are sent.
  savedChoices: ReminderChoices;
  // False after the student unsubscribed from an email's link.
  emailsOn?: boolean;
  // The days are new or changed: email the student a confirmation.
  confirm?: boolean;
}): Promise<ReminderSetupSave> {
  // Saving the days makes the database schedule this card's reminders.
  const daysResult = await apiRequest("patch", "/applications/{id}", {
    pathParams: { id: applicationId },
    body: creditLimitCents === undefined ? days : { ...days, creditLimitCents },
  });
  if (!daysResult.ok) return failed("days", daysResult);

  const changed: Partial<ReminderChoices & { emailsOn: boolean }> = {};
  if (choices.paymentDue !== savedChoices.paymentDue) changed.paymentDue = choices.paymentDue;
  if (choices.statementClosing !== savedChoices.statementClosing) changed.statementClosing = choices.statementClosing;
  // Saving with a reminder on turns reminder emails back on after an
  // unsubscribe (Ben, 2026-10-24): the student just asked for them here.
  if (!emailsOn && (choices.paymentDue || choices.statementClosing)) changed.emailsOn = true;
  if (Object.keys(changed).length > 0) {
    const choicesResult = await apiRequest("patch", "/me/reminder-settings", { body: changed });
    if (!choicesResult.ok) return failed("choices", choicesResult);
  }

  // The star means a payment reminder is on: with the due-date email off it
  // is put out, so Home never shows the step done without a reminder.
  const star = await savePlanStep(applicationId, "first_month", "payment_reminder", choices.paymentDue);
  if (star.kind === "signed-out") return star;
  if (star.kind === "failed") return { kind: "failed", stage: "star", message: `${SAVED_BEFORE.star}${star.message}` };
  if (!confirm) return { kind: "ok", emailed: false };
  const confirmation = await apiRequest("post", "/applications/{id}/reminder-confirmation", {
    pathParams: { id: applicationId },
  });
  return { kind: "ok", emailed: confirmation.ok && confirmation.data.confirmation === "sent" };
}
