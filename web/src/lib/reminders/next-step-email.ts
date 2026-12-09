// Created with Claude Code (2026-12-09). The next step email: one short
// email when the step Home shows a student has waited a few days and they
// have not been back (CJ, Nov 23: sure about finding a card, "not sure about
// after"; every other email is about a card). It names the step in Home's
// own words and opens Home, which always shows the step as it stands now.
//
// Email is not private, so nothing here is about the student's money: no
// amount, balance, date, bank or card name, and nothing read from the bank.
// Only the step's title (Home's, lib/home/copy.ts) and one plain line. The
// same layout, sign-off, Reminder settings and Unsubscribe links as every
// reminder email (email.ts).

import { NEXT_STEP_COPY } from "@/lib/home/copy";
import type { NextStepId } from "@/lib/home/next-step";
import { REMINDER_PARAM, ROUTES } from "@/lib/routes";

import { emailBold, emailParagraph, layoutEmail, openCenseButton, type ReminderEmail, type ReminderEmailLinks } from "./email";

// The email's kind: in its links (so a visit from it is counted, as for the
// card reminders) and in analytics (reminder_sent, reminder_email_clicked).
export const NEXT_STEP_EMAIL_KIND = "next_step";

// The most next step emails one daily run sends. Small on purpose: Resend's
// free plan sends 100 emails a day across sign-in codes, confirmations and
// card reminders, and card reminders always go first (next-step-job.ts).
export const NEXT_STEP_EMAIL_LIMIT = 10;

// The steps an email goes out for. "Cover the essentials first" is left out:
// its title says something about the student's month in an inbox, and it is
// worked out from last month's spending, which changes when the month does
// while the daily job reads no transactions to check it again.
export const NEXT_STEP_EMAIL_STEPS: readonly NextStepId[] = [
  "link_bank",
  "check_budget",
  "turn_on_autopay",
  "start_emergency_fund",
  "find_a_card",
  "your_goals",
];

// Each step's title, exactly as Home's card says it, and one plain line.
// Where Home's own why line has no figure or name in it, it is used as is.
export const NEXT_STEP_EMAIL_COPY: Record<NextStepId, { title: string; line: string }> = {
  link_bank: { title: NEXT_STEP_COPY.linkBank.title, line: NEXT_STEP_COPY.linkBank.why },
  check_budget: { title: NEXT_STEP_COPY.checkBudget.title, line: "Penny reads your pay and bills. A quick look makes sure they're right." },
  cover_essentials: { title: NEXT_STEP_COPY.coverEssentials.title, line: "Rent, bills and food come first. See how your month adds up." },
  turn_on_autopay: { title: NEXT_STEP_COPY.turnOnAutopay.title, line: "Paying at least the minimum on time avoids late fees and protects your credit." },
  start_emergency_fund: { title: NEXT_STEP_COPY.emergencyFund.title, line: "A small cushion means a surprise bill doesn't have to go on a card." },
  find_a_card: { title: NEXT_STEP_COPY.findCard.title, line: NEXT_STEP_COPY.findCard.whyNoBank },
  your_goals: { title: NEXT_STEP_COPY.goals.title, line: "Saving for something? Cense builds a plan around your bills." },
};

// "Your next step" is the eyebrow over the step on Home's card.
export function nextStepEmailSubject(step: NextStepId): string {
  return `Your next step: ${NEXT_STEP_EMAIL_COPY[step].title}`;
}

// Home, marked with the email's kind so the visit is counted (ReminderArrival
// on Home) and the mark then dropped. Nothing about the student is in it.
export const NEXT_STEP_EMAIL_PATH = `${ROUTES.home}?${REMINDER_PARAM}=${NEXT_STEP_EMAIL_KIND}`;

export function buildNextStepEmail(step: NextStepId, links: ReminderEmailLinks): ReminderEmail {
  const { title, line } = NEXT_STEP_EMAIL_COPY[step];
  const lead = "Hey, your next step is waiting on Home:";
  return layoutEmail(
    {
      subject: nextStepEmailSubject(step),
      preview: line,
      parts: [emailParagraph(`${lead} ${title}.`, `${lead} ${emailBold(title)}.`), emailParagraph(line), openCenseButton],
    },
    { kind: NEXT_STEP_EMAIL_KIND, why: "next step emails are on", buttonPath: NEXT_STEP_EMAIL_PATH },
    links,
  );
}
