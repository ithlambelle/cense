import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PaymentReminderSetup } from "@/components/reminders/payment-reminder-setup";
import { applicationIdSchema } from "@/lib/api/schemas";
import { findCard } from "@/lib/cards/catalog";
import { cardRewards } from "@/lib/cards/rewards";
import { loadCardBankDetails } from "@/lib/plaid/liabilities";
import { paymentRemindersPath, remindersBackLink } from "@/lib/routes";
import { requireStudent } from "@/lib/session";
import { reminderStepSaved } from "@/lib/setup/card-setup";
import { loadReminderSetup } from "@/lib/student-data";

export const metadata: Metadata = { title: "Never miss a payment | CENSE" };

// Payment reminders for one card (US-08). Any of the student's cards opens:
// for one that is not approved, saving shows the API's own reason. Opened
// from the card's page (?from=card, with that page's own origin in
// card_from), Back and a finished save return there; otherwise Home, where
// the reminder star is.
//
// The card's days as its linked bank gives them are read here, when the
// screen opens, and go only to the screen (US-15 part 2): nothing from the
// bank is saved until the student saves it. No bank, a different bank, a slow
// bank or any failure leaves the screen as it was.
export default async function PaymentRemindersPage({ params, searchParams }: PageProps<"/applications/[id]/reminders">) {
  const { id } = await params;
  const { from, card_from: cardFrom } = await searchParams;
  if (!applicationIdSchema.safeParse(id).success) notFound();
  const student = await requireStudent(paymentRemindersPath(id));
  const [setup, bank, confirmed] = await Promise.all([
    loadReminderSetup(student, id),
    loadCardBankDetails(student, id),
    // Unsure whether reminders were saved: open on the fields, as before.
    reminderStepSaved(student, id).catch(() => true),
  ]);
  if (!setup) notFound();
  const { cardId, cardName } = setup.application;
  const back = remindersBackLink(from, cardFrom, setup.application.cardId, id);
  return (
    <PaymentReminderSetup
      applicationId={id}
      statementClosingDay={setup.application.statementClosingDay}
      paymentDueDay={setup.application.paymentDueDay}
      savedChoices={{ paymentDue: setup.settings.paymentDue, statementClosing: setup.settings.statementClosing }}
      emailsOn={setup.settings.emailsOn}
      firstStatementEmail={setup.firstStatementEmail}
      autopayOn={setup.application.autopayStatus === "on"}
      email={student.email}
      back={back}
      doneHref={back.href}
      bank={bank}
      confirmed={confirmed}
      card={{ name: cardName, art: cardId ? (cardRewards(cardId)?.image ?? null) : null, brand: cardId ? (findCard(cardId)?.brand ?? null) : null }}
      creditLimitCents={setup.application.creditLimitCents}
    />
  );
}
