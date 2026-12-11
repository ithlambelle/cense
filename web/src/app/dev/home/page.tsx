import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { HomeView } from "@/components/home/home-view";
import { listCards } from "@/lib/cards/catalog";
import { devPagesEnabled } from "@/lib/dev-only";
import type { Application } from "@/lib/api/application";
import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import { calendarDate } from "@/lib/api/reminders";
import { comingUpRows } from "@/lib/home/coming-up";
import { homeState, type CardDetail } from "@/lib/home/state";
import { addDays } from "@/lib/reminders/schedule";
import { computeResult } from "@/lib/results/compute";

export const metadata: Metadata = { title: "Home preview", robots: { index: false } };

const ALL_SIX = { under21: true, incomeBand: "under_5k", student: true, standing: "none", recentDenial: false, canDeposit: true };

const SAMPLE_ID = "00000000-0000-4000-8000-000000000001";
const SECOND_ID = "00000000-0000-4000-8000-000000000002";

function app(status: Application["status"], extra: Partial<Application> = {}): Application {
  return {
    id: SAMPLE_ID,
    cardId: "discover-it-student-cash-back",
    cardName: "Discover it Student Cash Back",
    status,
    creditLimitCents: null,
    appliedAt: new Date().toISOString(),
    statusUpdatedAt: new Date().toISOString(),
    ...extra,
  };
}

// The leading card's denial reason and autopay for each sample.
const DETAILS: Record<string, CardDetail> = {
  rejected: { denialReason: null, denialReasonNote: null, autopayStatus: "unknown", autopayPaymentType: null, statementClosingDay: null, paymentDueDay: null, spendLimitCents: null },
  denied: { denialReason: "no_credit_history", denialReasonNote: null, autopayStatus: "unknown", autopayPaymentType: null, statementClosingDay: null, paymentDueDay: null, spendLimitCents: null },
  waiting: { denialReason: "no_letter_yet", denialReasonNote: null, autopayStatus: "unknown", autopayPaymentType: null, statementClosingDay: null, paymentDueDay: null, spendLimitCents: null },
};

// Coming up for the approved sample (D1): its statement closes in 4 days and
// its payment is due in 20, autopay not on; no bank, so no bills. With a bank
// (&bank=1): Spotify found in it in 2 days, pay in 9 and rent in 12, so the
// payment due falls past the four rows.
function sampleComingUp(bank: boolean) {
  const today = calendarDate(new Date().toISOString(), "America/New_York");
  const day = (days: number) => Number(addDays(today, days).slice(8));
  return comingUpRows({
    today,
    cards: [{ applicationId: SAMPLE_ID, name: "Discover", creditLimitCents: 50000, statementClosingDay: day(4), paymentDueDay: day(20), autopayStatus: "off" }],
    bills: bank ? [{ bill: "rent", coveredBy: "me", monthlyCents: 65000, dueDay: day(12) }] : [],
    ...(bank
      ? {
          paychecks: [{ date: addDays(today, 9), amountCents: 48000 }],
          found: { foundBills: [{ name: "Spotify", amountCents: 1199, nextDate: addDays(today, 2) }], longBills: [] },
        }
      : {}),
  });
}

// A sample linked bank: checking and a student credit card.
function sampleBankWithCard(): SafeToSpend {
  const bankId = "00000000-0000-4000-8000-0000000000b1";
  const linkedAt = new Date().toISOString();
  return {
    institutionName: "Sample Bank",
    status: "active",
    linkedAt,
    refreshedAt: linkedAt,
    answered: true,
    banks: [{ id: bankId, institutionName: "Sample Bank", status: "active", linkedAt, refreshedAt: linkedAt, bankUpdateAt: null }],
    accounts: [
      { bankId, accountId: "chk", name: "Checking", mask: "0000", kind: "cash", subtype: "checking", balanceCents: 105_000, counted: true },
      { bankId, accountId: "crd", name: "Student card", mask: "4242", kind: "card", subtype: "credit card", balanceCents: 0, counted: null },
    ],
    bills: [],
    setAsideCents: 0,
    cashCents: 105_000,
    cardCents: 0,
    billsCents: 0,
    leftCents: 105_000,
    days: 30,
    dailyCents: 3_500,
  };
}

// Every Home state on sample data, without signing in.
// ?state=no_quiz (default), started, matched, stretch, no_card, applied,
// rejected (no reason yet), denied (with a reason), waiting (no letter yet),
// approved, several.
// Add &bank=1 to approved for Coming up with a bank linked, &celebrate=1 to
// approved for the arrival from Mark result, and &lit= for that many stars
// (0 to 3 approved, 0 to 5 denied). The approved and denied cards use sample
// stars and save nothing.
// Add &bank=card for a sample linked bank that shows a credit card (audit M4).
export default async function HomePreviewPage({ searchParams }: { searchParams: Promise<{ state?: string; celebrate?: string; lit?: string; bank?: string }> }) {
  if (!devPagesEnabled()) notFound();
  const { state = "no_quiz", celebrate, lit, bank } = await searchParams;
  const sampleStars = Math.min(5, Math.max(0, Number.parseInt(lit ?? "0", 10) || 0));
  const cards = listCards();
  const none = computeResult(undefined, cards);
  const views = {
    no_quiz: homeState([], none, 0),
    started: homeState([], computeResult({ under21: true }, cards), 1),
    matched: homeState([], computeResult(ALL_SIX, cards), 1),
    stretch: homeState([], computeResult({ ...ALL_SIX, recentDenial: true }, cards), 1),
    no_card: homeState([], computeResult({ ...ALL_SIX, incomeBand: "none" }, cards), 1),
    applied: homeState([app("applied")], none, 1),
    rejected: homeState([app("rejected")], none, 1),
    denied: homeState([app("rejected")], none, 1),
    waiting: homeState([app("rejected")], none, 1),
    approved: homeState([app("approved", { creditLimitCents: 50000 })], none, 1),
    // Two approved cards and one applied (Ben, Dec 10): both approved cards
    // keep their full module; only the applied one is a row.
    two_cards: homeState(
      [
        app("approved", { creditLimitCents: 50000 }),
        app("approved", { id: SECOND_ID, cardId: "chase-freedom-rise", cardName: "Chase Freedom Rise", creditLimitCents: 30000, statusUpdatedAt: "2026-11-01T00:00:00Z" }),
        app("applied", { id: "00000000-0000-4000-8000-000000000003", cardId: "chime-card", cardName: "Chime Card", statusUpdatedAt: "2026-10-01T00:00:00Z" }),
      ],
      none,
      1,
    ),
    several: homeState(
      [
        app("rejected", { id: "00000000-0000-4000-8000-000000000002", cardName: "Capital One Platinum Secured", statusUpdatedAt: "2026-10-01T00:00:00Z" }),
        app("applied"),
      ],
      none,
      0,
    ),
  };
  // Own keys only, so ?state=constructor falls back instead of crashing.
  return (
    <HomeView
      state={Object.hasOwn(views, state) ? views[state as keyof typeof views] : views.no_quiz}
      initial="M"
      detail={Object.hasOwn(DETAILS, state) ? DETAILS[state] : null}
      celebrateId={celebrate ? SAMPLE_ID : null}
      sampleStars={sampleStars}
      otherDetails={state === "two_cards" ? { [SECOND_ID]: { ...DETAILS.rejected, autopayStatus: "on" } } : {}}
      comingUp={state === "approved" ? sampleComingUp(bank === "1") : []}
      safeToSpend={bank === "card" ? sampleBankWithCard() : undefined}
    />
  );
}
