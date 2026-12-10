// Created with Claude Code (2026-12-09). The rules of the card screen that
// opens from a card on Home (Flow 2 Combined, Figma D1 821:9043 and D2
// 821:9122): how many of the first month's stars are lit, the line under
// the count, the four boxes, and which linked bank account is this card.
// Pure, so each rule is table-tested (card-screen.test.ts).

import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import { moneyAmount } from "@/lib/money";
import { daysBetween, monthDay } from "@/lib/reminders/in-app";
import { nextOnDay } from "@/lib/reminders/schedule";

import type { SetupProgress } from "./progress";

// The first month's three stars, in their order on Home and on this screen.
export type FirstMonthStep = "autopay" | "spendLimit" | "reminders";
export const FIRST_MONTH_STEPS: readonly FirstMonthStep[] = ["autopay", "spendLimit", "reminders"];

export function litCount(progress: SetupProgress): number {
  return FIRST_MONTH_STEPS.filter((step) => progress[step]).length;
}

// The first step not done yet, which the list shows as Up next.
export function upNext(progress: SetupProgress): FirstMonthStep | null {
  return FIRST_MONTH_STEPS.find((step) => !progress[step]) ?? null;
}

// The line under "Your first month: 2 of 3" (821:9050): what lights the next
// star, or that all three are lit.
export function heroLine(progress: SetupProgress): string {
  const next = upNext(progress);
  if (next === null) return "All three stars are lit";
  const last = litCount(progress) === FIRST_MONTH_STEPS.length - 1;
  const action = next === "autopay" ? "Turn on autopay" : next === "spendLimit" ? "Set a spend limit" : "Choose your reminders";
  return `${action} to light the ${last ? "last" : "next"} star`;
}

// The linked bank's account for this card, when it is clearly the same card,
// the rule card dates from the bank follow (lib/plaid/liabilities.ts): the
// student has one approved card, its bank is linked and active, and that bank
// has exactly one card account. `sameBank` is passed in, so this stays free of
// server code. Null otherwise: a box never guesses which card is which.
export type BankCard = { mask: string | null; balanceCents: number };

export function bankCardFor({
  card,
  approvedCards,
  safeToSpend,
  sameBank,
}: {
  card: { card_id: string | null; card_name: string | null };
  approvedCards: number;
  safeToSpend: SafeToSpend | null;
  sameBank: (institutionName: string, card: { card_id: string | null; card_name: string | null }) => boolean;
}): BankCard | null {
  if (approvedCards !== 1 || !safeToSpend) return null;
  const banks = safeToSpend.banks.filter((bank) => bank.status === "active" && sameBank(bank.institutionName, card));
  if (banks.length !== 1) return null;
  const accounts = safeToSpend.accounts.filter((account) => account.bankId === banks[0].id && account.kind === "card");
  if (accounts.length !== 1) return null;
  return { mask: accounts[0].mask, balanceCents: accounts[0].balanceCents };
}

// One of the four boxes (821:9068): a label, a value in the number font, and
// an optional line under it. `href` makes the box open where it is changed.
export type InfoBox = { label: string; value: string; unit?: string; sub?: string; href?: string };

// "in 31 days", "tomorrow" or "today".
export function inDays(from: string, to: string): string {
  const days = daysBetween(from, to);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

// The four boxes, in the frame's order. The frame's first box is the
// statement balance, which Cense does not read (the privacy policy names the
// balance owed, not the statement): with the card's account at the linked
// bank, the box is that balance; without it, when the statement closes.
export function infoBoxes({
  today,
  statementClosingDay,
  paymentDueDay,
  spendLimitCents,
  autopayOn,
  bankCard,
  links,
}: {
  today: string;
  statementClosingDay: number | null;
  paymentDueDay: number | null;
  spendLimitCents: number | null;
  autopayOn: boolean;
  bankCard: BankCard | null;
  links: { dates: string; spendLimit: string; autopay: string };
}): InfoBox[] {
  const dated = (label: string, day: number | null): InfoBox => {
    if (day === null) return { label, value: "Not added", sub: "Add your dates", href: links.dates };
    const next = nextOnDay(day, today);
    return { label, value: monthDay(next), sub: inDays(today, next), href: links.dates };
  };
  const first: InfoBox = bankCard
    ? // A card's balance owed is stored as a positive amount.
      { label: "Balance", value: moneyAmount(Math.max(bankCard.balanceCents, 0)), sub: "From your bank" }
    : dated("Statement closes", statementClosingDay);
  return [
    first,
    dated("Due", paymentDueDay),
    spendLimitCents === null
      ? { label: "Spend limit", value: "Not set", sub: "Set one", href: links.spendLimit }
      : { label: "Spend limit", value: moneyAmount(spendLimitCents), unit: "a month", href: links.spendLimit },
    { label: "Autopay", value: autopayOn ? "On" : "Off", href: links.autopay },
  ];
}
