import { expect, it } from "vitest";
import { bankHighlights } from "./bank-highlights";
import { listCards } from "./catalog";
it("does not fabricate matches for an incomplete quiz or cards the student owns", () => {
 const cards = listCards(); expect(bankHighlights({}, cards, [])).toEqual({});
 const answers = { under21: true, incomeBand: "under_5k", student: true, standing: "none", recentDenial: false, canDeposit: true } as const;
 const first = bankHighlights(answers, cards, []); const owned = Object.values(first);
 const next = bankHighlights(answers, cards, owned.map(cardId => ({ cardId, status: "approved", cardName: "" })));
 expect(Object.values(next).every(id => !owned.includes(id))).toBe(true);
 for (const [brand, id] of Object.entries(first)) expect(cards.find(card => card.id === id)?.brand).toBe(brand);
});
