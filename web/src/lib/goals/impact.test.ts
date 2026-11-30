import { describe, expect, it } from "vitest";
import { computeSafeToSpend } from "../safe-to-spend/compute";
import { goalImpact } from "./impact";
const snapshot = { status: "active" as const, answered: true, refreshedAt: "2026-11-30T15:00:00Z", cashCents: 30_000, cardCents: 0, billsCents: 0, setAsideCents: 0, days: 30 as const };
describe("goal impact", () => {
  it("shows the real trade-off without mutating the current snapshot", () => {
    const original = structuredClone(snapshot);
    expect(goalImpact(snapshot, 3_000)).toMatchObject({ beforeDailyCents: 1_000, afterDailyCents: 900, beforeSetAsideCents: 0, afterSetAsideCents: 3_000, uncoveredCents: 0 });
    expect(snapshot).toEqual(original);
  });
  it("replaces an existing reserve rather than adding it twice", () => {
    expect(goalImpact({ ...snapshot, setAsideCents: 3_000 }, 6_000)).toMatchObject({ beforeDailyCents: 900, afterDailyCents: 800 });
  });
  it.each([0, 1, 3_001, 30_000, 40_000])("agrees with the existing money calculation for %i cents", proposed => {
    const input = { accounts: [{ name: "Checking", mask: null, kind: "cash" as const, balanceCents: 124_000 }, { name: "Card", mask: null, kind: "card" as const, balanceCents: 31_000 }], bills: [{ bill: "rent" as const, coveredBy: "me" as const, monthlyCents: 65_000, dueDay: 31 }], setAsideCents: 5_000, today: 30 };
    const current = computeSafeToSpend(input);
    const next = computeSafeToSpend({ ...input, setAsideCents: proposed });
    const preview = goalImpact({ ...snapshot, ...current }, proposed)!;
    expect(preview.beforeDailyCents).toBe(current.dailyCents);
    expect(preview.afterDailyCents).toBe(next.dailyCents);
    expect(preview.uncoveredCents).toBe(Math.max(0, -next.leftCents));
  });
  it("shows the full shortfall even when both daily numbers clamp to zero", () => {
    expect(goalImpact({ ...snapshot, cashCents: -500 }, 1_000)).toMatchObject({ beforeDailyCents: 0, afterDailyCents: 0, uncoveredCents: 1_500 });
  });
  it("refuses unavailable data and invalid amounts", () => {
    for (const change of [{ status: "reconnect_needed" as const }, { answered: false }, { refreshedAt: null }, { refreshedAt: "invalid" }]) expect(goalImpact({ ...snapshot, ...change }, 1_000)).toBeNull();
    for (const n of [-1, 0.5, Infinity, 10_000_001]) expect(goalImpact(snapshot, n)).toBeNull();
  });
});
