import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AccountView } from "@/components/account/account-view";
import { MarkResult } from "@/components/applications/mark-result";
import { WaitingView } from "@/components/applications/waiting-view";
import { CardDetailView } from "@/components/cards/card-detail-view";
import { CardListView } from "@/components/cards/card-list-view";
import { NoLetterView } from "@/components/denied/no-letter-view";
import { DeniedOptionsView } from "@/components/denied/options-view";
import { DeniedPlanScreen } from "@/components/denied/plan-view";
import { FixableView } from "@/components/denied/fixable-view";
import { ReminderSavedView } from "@/components/denied/reminder-saved-view";
import { ReminderSetup } from "@/components/denied/reminder-setup";
import { SecondLook } from "@/components/denied/second-look";
import { AddCardScreen } from "@/components/home/add-card-form";
import { addCardCatalog } from "@/lib/cards/add-card-catalog";
import { HowItAddsUp } from "@/components/safe-to-spend/how-it-adds-up";
import { MoneyHero } from "@/components/your-money/parts";
import { moneyAmount } from "@/lib/money";
import type { BillAnswer, SafeToSpendSum } from "@/lib/safe-to-spend/compute";
import { planSafeToSpend } from "@/lib/safe-to-spend/plan";
import { CardScreen } from "@/components/setup/card-screen";
import { cardRewards } from "@/lib/cards/rewards";
import { infoBoxes } from "@/lib/setup/card-screen";
import { findCard, listCards } from "@/lib/cards/catalog";
import { cardDisplayName } from "@/lib/copy/results";
import { localDevOnly } from "@/lib/dev-only";

import { PaymentRemindersPreview } from "./payment-reminders-preview";
import type { Application } from "@/lib/api/application";
import { OFFLINE_MESSAGE } from "@/lib/api-client/client";

export const metadata: Metadata = { title: "Screen preview", robots: { index: false } };

const SAMPLE_ID = "00000000-0000-4000-8000-000000000001";
const SAMPLE_APPLICATION: Application = {
  id: SAMPLE_ID,
  cardId: "discover-it-student-cash-back",
  cardName: "Discover it Student Cash Back",
  status: "applied",
  creditLimitCents: null,
  appliedAt: "2026-10-16T12:00:00Z",
  statusUpdatedAt: "2026-10-16T12:00:00Z",
};

// Signed-in screens on sample data, without signing in. Local development
// only: with a real session (as on a Vercel preview) some of these screens
// would save for the visitor, so the page is off outside local development.
const SCREENS = {
  "mark-result": () => <MarkResult application={SAMPLE_APPLICATION} />,
  "mark-result-from-card": () => (
    <MarkResult application={SAMPLE_APPLICATION} back={{ href: "/cards/discover-it-student-cash-back", label: "Card details" }} />
  ),
  waiting: () => <WaitingView application={SAMPLE_APPLICATION} />,
  "card-signed-in": () => {
    const card = findCard("discover-it-student-cash-back");
    return card ? <CardDetailView card={card} signedIn /> : null;
  },
  "card-tracked": () => {
    const card = findCard("discover-it-student-cash-back");
    return card ? <CardDetailView card={card} signedIn tracked={SAMPLE_APPLICATION} /> : null;
  },
  "cards-matched": () => (
    <CardListView cards={listCards()} signedIn yourMatch={{ name: "Discover it Student Cash Back", tier: "likely_fit" }} />
  ),
  // "Your cards" on the Cards tab: approved, applied, denied, and one added by hand with a long name.
  "cards-tracked": () => (
    <CardListView
      cards={listCards()}
      signedIn
      yourMatch={{ name: "Chase Freedom Rise", tier: "likely_fit" }}
      tracked={{
        cards: [
          { ...SAMPLE_APPLICATION, status: "approved", creditLimitCents: 50000 },
          { ...SAMPLE_APPLICATION, id: "00000000-0000-4000-8000-000000000002", cardId: "capital-one-quicksilver", cardName: "Capital One Quicksilver", status: "applied" },
          { ...SAMPLE_APPLICATION, id: "00000000-0000-4000-8000-000000000003", cardId: null, cardName: "Campus Federal Credit Union Student Rewards Visa", status: "rejected" },
        ],
        waitingOnLetter: [],
      }}
    />
  ),
  denied: () => <DeniedOptionsView applicationId={SAMPLE_ID} />,
  // The reason step as frame 144:2002 draws it, then mid-save and after a failed save.
  "denied-reason": () => (
    <DeniedOptionsView applicationId={SAMPLE_ID} preview={{ reason: "something_else", note: "Too many recent applications" }} />
  ),
  "denied-reason-saving": () => (
    <DeniedOptionsView
      applicationId={SAMPLE_ID}
      preview={{ reason: "something_else", note: "Too many recent applications", saving: "reason" }}
    />
  ),
  "denied-reason-error": () => (
    <DeniedOptionsView
      applicationId={SAMPLE_ID}
      preview={{ reason: "something_else", note: "Too many recent applications", error: { answer: "reason", message: OFFLINE_MESSAGE } }}
    />
  ),
  "denied-no-letter": () => <NoLetterView applicationId={SAMPLE_ID} />,
  // Shown on sample stars rather than loaded, so no session is needed.
  "denied-plan": () => <DeniedPlanScreen applicationId={SAMPLE_ID} start={{ done: [], state: "saved" }} />,
  "denied-plan-stars": () => (
    <DeniedPlanScreen applicationId={SAMPLE_ID} start={{ done: ["read_letter", "check_reports"], state: "saved" }} />
  ),
  "denied-plan-reason": () => (
    <DeniedPlanScreen
      applicationId={SAMPLE_ID}
      start={{ done: ["read_letter", "check_reports"], state: "saved" }}
      reason={{ reason: "no_credit_history", note: null }}
    />
  ),
  "denied-plan-reminder-set": () => (
    <DeniedPlanScreen
      applicationId={SAMPLE_ID}
      start={{ done: ["read_letter", "check_reports", "pause_applications", "build_credit"], state: "saved" }}
      reason={{ reason: "no_credit_history", note: null }}
      reminderDate="Apr 5, 2027"
    />
  ),
  reminder: () => <ReminderSetup applicationId={SAMPLE_ID} />,
  "reminder-saved": () => <ReminderSavedView applicationId={SAMPLE_ID} dateLabel="April 16, 2027" emailed />,
  fixable: () => <FixableView applicationId={SAMPLE_ID} />,
  "second-look": () => <SecondLook applicationId={SAMPLE_ID} />,
  "second-look-approved": () => <SecondLook applicationId={SAMPLE_ID} initialView="approved" />,
  "second-look-not-approved": () => <SecondLook applicationId={SAMPLE_ID} initialView="not-approved" />,
  account: () => <AccountView email="student@example.edu" card={{ ...SAMPLE_APPLICATION, status: "approved", creditLimitCents: 50000 }} />,
  "add-card": () => <AddCardScreen catalog={addCardCatalog()} />,
  // Sample answers held in the browser; saving never calls the API.
  "payment-reminders": () => <PaymentRemindersPreview outcome="saves" />,
  "payment-reminders-error": () => <PaymentRemindersPreview outcome="fails" />,
  // The screen a card on Home opens (Flow 2 Combined, 821:9043): two steps
  // done and the card's account found at the linked bank, or nothing done
  // and no bank (-new).
  "card-screen": () => cardScreenSample(true),
  "card-screen-new": () => cardScreenSample(false),
  // How it adds up with this month's rows (Ben, Dec 9: one chain): Maya from
  // plan.test.ts on Dec 4, with $300 spent. Open it with its button.
  "how-it-adds-up": () => howItAddsUpSample(),
} as const;

function howItAddsUpSample() {
  // Ben's Dec 9 numbers: $612.50 every two weeks, rent, phone and groceries
  // $950.38, Spotify found, a $166.67 goal, nothing spent by Dec 9. One
  // chain: $95.96 spending money, still to spend for 23 days, $4.17 a day.
  const bills: BillAnswer[] = [
    { bill: "rent", coveredBy: "me", monthlyCents: 65000, dueDay: 1 },
    { bill: "phone", coveredBy: "me", monthlyCents: 4000, dueDay: 15 },
    { bill: "groceries", coveredBy: "me", monthlyCents: 26038, dueDay: null },
  ];
  const plan = planSafeToSpend({
    today: "2026-12-09",
    accounts: [{ kind: "cash", counted: true, balanceCents: 200000 }],
    bills,
    savingsMonthlyCents: 16667,
    income: [{ name: "Campus cafe", familySupport: false, amountCents: 61250, cadence: "biweekly", nextDate: "2026-12-11" }],
    foundBills: [{ name: "Spotify", amountCents: 1199, nextDate: "2026-12-19", categoryDetailed: null }],
    spentThisMonthCents: 0,
  });
  const sum = { cashCents: 0, cardCents: 0, billsCents: 0, setAsideCents: 0, leftCents: 0, days: 30, dailyCents: 0 } as SafeToSpendSum;
  return (
    <div className="mx-auto max-w-phone p-6">
      <MoneyHero ariaLabel="Safe to spend" label="Safe to spend today:" amount={moneyAmount(plan.dailyCents)} unit=" a day" left="From your pay">
        <HowItAddsUp sum={sum} plan={plan} cardCount={0} bills={bills} today="2026-12-09" />
      </MoneyHero>
    </div>
  );
}

function cardScreenSample(started: boolean) {
  const card = findCard("discover-it-student-cash-back") ?? null;
  const links = { dates: "#dates", spendLimit: "#limit", autopay: "#autopay" };
  return (
    <CardScreen
      applicationId={SAMPLE_ID}
      cardName={card ? cardDisplayName(card) : "Student Cash Card"}
      brand="Discover"
      card={card}
      rewards={card ? cardRewards(card.id) : null}
      estimate={null}
      fit={null}
      progress={{ dates: started, autopay: started, spendLimit: started, reminders: false }}
      creditLimitCents={50000}
      spendLimitCents={started ? 15000 : null}
      mask={started ? "4821" : null}
      boxes={infoBoxes({
        today: "2026-12-09",
        statementClosingDay: started ? 18 : null,
        paymentDueDay: started ? 12 : null,
        spendLimitCents: started ? 15000 : null,
        autopayOn: started,
        bankCard: started ? { mask: "4821", balanceCents: 24000 } : null,
        links,
      })}
      removable={false}
    />
  );
}

export default async function PreviewPage({ searchParams }: { searchParams: Promise<{ screen?: string }> }) {
  if (!localDevOnly()) notFound();
  const { screen = "" } = await searchParams;
  // Own keys only, so ?screen=constructor finds nothing instead of crashing.
  if (!Object.hasOwn(SCREENS, screen)) notFound();
  return SCREENS[screen as keyof typeof SCREENS]();
}
