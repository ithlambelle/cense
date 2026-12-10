// Created with Claude Code (2026-12-08). What a linked bank already tells the
// card quiz (audit M4; interviews: Aryan, Mikhaela, Abhi): the pay Cense found
// and whether the bank shows a credit card. Only defaults the student sees and
// confirms: nothing here is saved, and the rules (lib/rules/fit-tier.ts) only
// ever see the answer the student taps.

import { moneyAmount } from "@/lib/money";

import type { Question, QuizAnswers } from "./questions";

export type FromBank = {
  // The pay found on a schedule, a year (family money included, as the
  // income question's own help line counts it). Null when none was found.
  annualIncomeCents: number | null;
  // The bank shows a credit card (an account of Plaid type credit).
  hasCard: boolean;
};

export type BankPay = { cadence: "weekly" | "biweekly" | "semimonthly" | "monthly"; amountCents: number };

// Paychecks in a year, not in the shortest month: $612.50 every two weeks is
// $15,925 a year, not 2 x 12 paychecks.
const PER_YEAR: Record<BankPay["cadence"], number> = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 };

export function annualIncomeCents(streams: readonly BankPay[]): number | null {
  const total = streams.reduce((sum, stream) => sum + Math.max(0, stream.amountCents) * PER_YEAR[stream.cadence], 0);
  return total > 0 ? total : null;
}

// The income choice for a yearly amount, on the same $5,000 and $15,000
// lines as the choices' labels. No pay found is never "None": the bank may
// simply not see it.
export function incomeChoiceId(annualCents: number | null): string | null {
  if (annualCents === null || annualCents <= 0) return null;
  if (annualCents < 500_000) return "under-5k";
  return annualCents <= 1_500_000 ? "5k-to-15k" : "over-15k";
}

// The answer shown picked before the student taps, only where nothing is
// saved: income from the pay found. Tapping it saves it, as any answer.
// Credit history is never picked for them: a card's age and payment record
// are not in the bank's balances.
export function fromBankChoiceId(question: Question, answers: QuizAnswers, fromBank: FromBank | null): string | null {
  if (!fromBank || question.field !== "incomeBand" || answers.incomeBand !== undefined) return null;
  return incomeChoiceId(fromBank.annualIncomeCents);
}

// To the nearest $100, so the line reads as the rough guess the question asks for.
const roughly = (cents: number) => Math.max(10_000, Math.round(cents / 10_000) * 10_000);

// The "From your bank" line under a question, or null.
export function fromBankNote(question: Question, fromBank: FromBank | null): string | null {
  if (!fromBank) return null;
  if (question.field === "incomeBand" && fromBank.annualIncomeCents !== null) {
    return `From your bank: about ${moneyAmount(roughly(fromBank.annualIncomeCents))} a year.`;
  }
  if (question.field === "standing" && fromBank.hasCard) return "From your bank: you have a credit card.";
  return null;
}
