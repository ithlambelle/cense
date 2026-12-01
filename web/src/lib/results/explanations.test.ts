import { describe, expect, it } from "vitest";
import { ongoingExplanation } from "./explanations";
import { fixtureRate, fixtureRewards } from "./rewards.fixtures";
const profile = { categories: [], band: "200_to_500" } as const;
describe("ongoing rewards explanation", () => {
  it("removes introductory rates and bonuses without changing the catalog", () => {
    const card = fixtureRewards([fixtureRate(1, "all", { yearOneAmount: 2 })], {
      bonus: { summary: "Cashback Match", valueCents: null, spendCents: null, withinDays: 365 },
    });
    const before = structuredClone(card);
    expect(ongoingExplanation(card, { ...profile, categories: [] })).toEqual({ ongoingRewardsCents: 4200 });
    expect(card).toEqual(before);
  });
  it("keeps unknowns unknown rather than showing zero", () => {
    expect(ongoingExplanation(null, null).ongoingRewardsCents).toBeNull();
    expect(ongoingExplanation(fixtureRewards([fixtureRate(1, "all")]), null).ongoingRewardsCents).toBeNull();
    const points = fixtureRewards([fixtureRate(1, "all", { unit: "points_per_dollar" })], { kind: "points", pointValueCents: null });
    expect(ongoingExplanation(points, { ...profile, categories: [] }).ongoingRewardsCents).toBeNull();
  });
  it("preserves conditional-rate exclusions", () => {
    const card = fixtureRewards([fixtureRate(1, "all"), fixtureRate(10, "all", { requires: "portal" })]);
    expect(ongoingExplanation(card, { ...profile, categories: [] }).ongoingRewardsCents).toBe(4200);
  });
});
