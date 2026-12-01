import type { QuizAnswers } from "../quiz/questions";
import { cardsToOffer, rankedFit } from "../results/compute";
import type { Card } from "./catalog";
// First eligible candidate per brand in the existing global ranking. Does
// not invent picks for banks with no fit or recommend cards already owned.
export function bankHighlights(answers: QuizAnswers, cards: Card[], applications: Parameters<typeof cardsToOffer>[1]): Record<string, string> {
  const offered = cardsToOffer(cards, applications);
  const { result } = rankedFit(answers, offered);
  if (result.status !== "complete") return {};
  const highlights: Record<string, string> = {};
  for (const id of result.ranking) {
    const card = offered.find(card => card.id === id);
    if (card && !highlights[card.brand]) highlights[card.brand] = id;
  }
  return highlights;
}
