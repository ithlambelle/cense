import { describe, expect, it } from "vitest";
import { listCards } from "../cards/catalog";
import type { QuizAnswers } from "../quiz/questions";
import { computeOfferedResult, computeResult, type ResultView } from "./compute";

const cards = listCards();
const base = { under21: true, incomeBand: "under_5k", student: true, standing: "limited", recentDenial: false, canDeposit: false } as const;
const spending = { spendingCategories: ["groceries"], spendingBand: "200_to_500" } as const;
function options(view: ResultView) {
  if (view.kind !== "match") throw new Error(`Expected a match, got ${view.kind}`);
  return view.options;
}

describe("student options with the real catalog", () => {
  it.each([
    ["food_and_dining", "capital-one-savor-students"],
    ["groceries", "capital-one-savor-students"],
    ["gas_and_rides", "discover-it-student-chrome"],
    ["travel_home", "capital-one-quicksilver-students"],
    ["shopping_and_subscriptions", "capital-one-quicksilver-students"],
  ] as const)("uses %s spending to compare eligible student cards", (category, expected) => {
    const shown = options(computeResult({ ...base, spendingCategories: [category], spendingBand: "200_to_500" }, cards));
    expect(shown[0].card.id).toBe(expected);
    expect(new Set(shown.map(o => o.card.brand)).size).toBe(3);
    expect(shown.every(o => o.fit.tier === "likely_fit" && !o.card.secured && o.card.annualFeeCents === 0)).toBe(true);
  });

  it("keeps no-history students out of the limited-history top pick", () => {
    const shown = options(computeResult({ ...base, ...spending, standing: "none" }, cards));
    expect(shown[0].card.id).toContain("discover-it-student");
    expect(shown.some(o => o.card.id === "chase-freedom-rise")).toBe(true);
    expect(shown.every(o => o.fit.tier === "likely_fit" && !o.card.secured)).toBe(true);
  });

  it.each(["limited", "established"] as const)("prefers less required history after a recent denial (%s)", (standing) => {
    const shown = options(computeResult({ ...base, standing, recentDenial: true, spendingCategories: ["food_and_dining"], spendingBand: "200_to_500" }, cards));
    expect(shown[0].card.id).toBe("discover-it-student-chrome");
  });

  it("preserves the existing fallback when spending is skipped", () => {
    expect(options(computeResult(base, cards))[0].card.id).toBe("discover-it-student-cash-back");
  });

  it("does not promote rewards past denial, rebuilding, deposit or income rules", () => {
    for (const overrides of [{ recentDenial: true }, { standing: "damaged" }, { student: false }] satisfies Partial<QuizAnswers>[]) {
      const answers = { ...base, ...spending, ...overrides };
      const shown = options(computeResult(answers, cards));
      expect(shown.every(o => o.card.depositMinCents === 0)).toBe(true);
      if (answers.recentDenial) expect(shown.every(o => o.fit.tier === "stretch")).toBe(true);
      if (answers.standing === "damaged") expect(shown[0].card.okForRebuilding).toBe(true);
      if (!answers.student) expect(shown.every(o => !o.card.studentsOnly)).toBe(true);
    }
    expect(computeResult({ ...base, ...spending, incomeBand: "none" }, cards).kind).toBe("no_card");
  });

  it("excludes an owned top pick and remains deterministic for shuffled catalog data", () => {
    const answers = { ...base, ...spending };
    const shown = options(computeOfferedResult(answers, cards, [{ cardId: "capital-one-savor-students", cardName: "", status: "approved" }]));
    expect(shown.some(o => o.card.id === "capital-one-savor-students")).toBe(false);
    expect(computeResult(answers, [...cards].reverse())).toEqual(computeResult(answers, cards));
  });
});
