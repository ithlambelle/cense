// Created with Claude Code (2026-11-10). The card list grouped by bank (S13):
// one section per brand, as students know it ("Discover", not "Capital One,
// N.A."). Ben, Nov 10: Capital One and Discover "should probably be close
// together", so Discover keeps its own section, placed right after Capital One,
// with a note that Capital One now issues it (cards.json's issuingBank).

import type { Card } from "./catalog";

export type BankGroup = {
  bank: string;
  // One short line under the bank's name, or null.
  note: string | null;
  cards: Card[];
};

// A brand that now belongs to another bank: shown right after that bank.
const PART_OF: Record<string, string> = { Discover: "Capital One" };

const NOTES: Record<string, string> = {
  // Dec 1: Discover's apply and preapproval pages are Capital One's now.
  Discover: "Now part of Capital One. Applications go through Capital One.",
};

const starterCount = (group: BankGroup) => group.cards.filter((card) => card.catalogRole === "recommend").length;

// Banks with cards made for starting out come first, the most of those first,
// then the most cards, then by name. Inside a bank, those cards come first,
// each part in catalog order.
export function groupCardsByBank(cards: Card[]): BankGroup[] {
  const byBank = new Map<string, Card[]>();
  // A card the issuer no longer opens is left out of browsing.
  for (const card of cards.filter((entry) => entry.openToNewApplicants)) {
    const list = byBank.get(card.brand) ?? [];
    list.push(card);
    byBank.set(card.brand, list);
  }

  const groups: BankGroup[] = [...byBank].map(([bank, list]) => ({
    bank,
    note: NOTES[bank] ?? null,
    cards: [
      ...list.filter((card) => card.catalogRole === "recommend"),
      ...list.filter((card) => card.catalogRole !== "recommend"),
    ],
  }));
  groups.sort(
    (a, b) =>
      starterCount(b) - starterCount(a) || b.cards.length - a.cards.length || a.bank.localeCompare(b.bank, "en"),
  );

  // Each brand sits right after the bank it is part of, in the order above.
  const isChild = (group: BankGroup) => Boolean(PART_OF[group.bank] && byBank.has(PART_OF[group.bank]));
  return groups
    .filter((group) => !isChild(group))
    .flatMap((group) => [group, ...groups.filter((child) => isChild(child) && PART_OF[child.bank] === group.bank)]);
}

// A section id for the bank's heading ("bank-capital-one").
export function bankSectionId(bank: string): string {
  return `bank-${bank.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}
