// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/analytics", () => ({ SENSITIVE: "ph-sensitive" }));
import { GoalImpactPreview } from "./impact-preview";
const impact = { beforeDailyCents: 1000, afterDailyCents: 900, beforeSetAsideCents: 0, afterSetAsideCents: 3000, uncoveredCents: 0, days: 30, refreshedAt: "2026-11-30T15:00:00Z" };
describe("goal impact preview", () => {
  it("names the before/after, source date and planned status", () => {
    render(<GoalImpactPreview impact={impact} targetDate="2027-05-30" />);
    expect(screen.getByText("Current daily room")).toBeTruthy();
    expect(screen.getByText("$10")).toBeTruthy();
    expect(screen.getByText("$9")).toBeTruthy();
    expect(screen.getByText(/does not move money/)).toBeTruthy();
    expect(screen.getByText(/bank read from November 30, 2026/)).toBeTruthy();
  });
  it("explains a cash shortfall with an edit option", () => {
    render(<GoalImpactPreview impact={{ ...impact, afterDailyCents: 0, uncoveredCents: 10_000 }} targetDate="2027-05-30" />);
    expect(screen.getByText(/leaves \$100 uncovered/)).toBeTruthy();
    expect(screen.getByText(/edit the amount or date/)).toBeTruthy();
  });
});
