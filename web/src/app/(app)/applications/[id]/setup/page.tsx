// Created with Claude Code (2026-11-08).
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CardScreen } from "@/components/setup/card-screen";
import { CardSetupList } from "@/components/setup/card-setup-list";
import { todayDate } from "@/lib/api/safe-to-spend";
import { applicationIdSchema } from "@/lib/api/schemas";
import { findCard } from "@/lib/cards/catalog";
import { cardRewards } from "@/lib/cards/rewards";
import { cardDisplayName } from "@/lib/copy/results";
import { sameBank } from "@/lib/plaid/liabilities";
import { loadSafeToSpend } from "@/lib/plaid/store";
import { estimateYearOne, type YearOneEstimate } from "@/lib/results/value";
import { autopayOnPath, autopayStepsPath, cardSetupPath, paymentRemindersPath, spendLimitPath } from "@/lib/routes";
import type { CardFit } from "@/lib/rules/fit-tier";
import { requireStudent } from "@/lib/session";
import { bankCardFor, infoBoxes } from "@/lib/setup/card-screen";
import { loadCardSetup } from "@/lib/setup/card-setup";
import { reminderStatus } from "@/lib/home/state";
import { addedByHand, loadApplications, loadCardQuiz, loadReminderSettings } from "@/lib/student-data";
import { UI_VERSION } from "@/lib/ui-version";

export const metadata: Metadata = { title: "Your card | CENSE" };

// The screen a card on Home opens, for one of the student's approved cards.
// Flow 2 Combined (D1 821:9043, D2 821:9122) since Dec 9; the setup list (I1,
// US-10) when UI_VERSION.cardScreen is "list". Read on the server, so the
// stars are right on every arrival, Back included.
export default async function CardSetupPage({ params }: PageProps<"/applications/[id]/setup">) {
  const { id } = await params;
  if (!applicationIdSchema.safeParse(id).success) notFound();
  const student = await requireStudent(cardSetupPath(id));
  const [setup, removable] = await Promise.all([loadCardSetup(student, id), addedByHand(student, id)]);
  if (!setup) notFound();
  const { application } = setup;

  if (UI_VERSION.cardScreen === "list") {
    return (
      <CardSetupList
        applicationId={id}
        cardName={application.cardName}
        brand={setup.brand}
        cardId={application.cardId}
        creditLimitCents={application.creditLimitCents}
        spendLimitCents={application.spendLimitCents}
        progress={setup.progress}
        removable={removable}
      />
    );
  }

  const card = application.cardId ? (findCard(application.cardId) ?? null) : null;
  const rewards = card ? cardRewards(card.id) : null;
  // The card's account at the linked bank (its last four digits and balance),
  // and the student's fit and estimate for Card details. The screen still
  // works without any of them.
  // A card outside the catalog shows its own dates, autopay and limit under
  // Card details, with its reminders.
  const [applications, bank, quiz, settings] = await Promise.all([
    loadApplications(student),
    loadSafeToSpend(student).catch(() => null),
    card
      ? loadCardQuiz(student, card).catch(() => {
          console.warn(JSON.stringify({ event: "card_quiz_read_failed" }));
          return null;
        })
      : Promise.resolve(null),
    card ? Promise.resolve(null) : loadReminderSettings(student),
  ]);
  const bankCard = bankCardFor({
    card: { card_id: application.cardId, card_name: application.cardName },
    approvedCards: applications.filter((entry) => entry.status === "approved").length,
    safeToSpend: bank?.ok ? bank.value : null,
    sameBank,
  });
  const fit: CardFit | null = quiz?.fit ?? null;
  const estimate: YearOneEstimate | null = quiz ? estimateYearOne(rewards, quiz.profile) : null;
  const boxes = infoBoxes({
    today: todayDate(),
    statementClosingDay: application.statementClosingDay,
    paymentDueDay: application.paymentDueDay,
    spendLimitCents: application.spendLimitCents,
    autopayOn: application.autopayStatus === "on",
    bankCard,
    links: {
      dates: paymentRemindersPath(id, "setup"),
      spendLimit: spendLimitPath(id, application.creditLimitCents, undefined, undefined, application.spendLimitCents),
      autopay: application.autopayStatus === "on" ? autopayOnPath(id) : autopayStepsPath(id),
    },
  });
  return (
    <CardScreen
      applicationId={id}
      cardName={card ? cardDisplayName(card) : application.cardName}
      brand={setup.brand}
      card={card}
      detail={card ? null : application}
      reminders={settings ? reminderStatus(application, settings) : null}
      rewards={rewards}
      estimate={estimate}
      fit={fit}
      progress={setup.progress}
      creditLimitCents={application.creditLimitCents}
      spendLimitCents={application.spendLimitCents}
      mask={bankCard?.mask ?? null}
      boxes={boxes}
      removable={removable}
    />
  );
}
