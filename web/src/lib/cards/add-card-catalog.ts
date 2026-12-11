// Created with Claude Code (2026-12-10). The catalog as Add a card sees it:
// each card's id, the name students know it by, its art and a one-line
// rewards summary, so a card picked from the list shows what it brings. Only
// these fields reach the browser, not the catalog's facts.
import { listCards } from "@/lib/cards/catalog";
import { cardRewards } from "@/lib/cards/rewards";
import type { CatalogChoice } from "@/lib/cards/match";
import { rewardsSummary } from "@/lib/copy/card-details";
import { cardDisplayName } from "@/lib/copy/results";

export function addCardCatalog(): CatalogChoice[] {
  return listCards().map((card) => {
    const rewards = cardRewards(card.id);
    return { id: card.id, name: cardDisplayName(card), image: rewards?.image ?? null, rewards: rewards ? rewardsSummary(rewards) : null };
  });
}
