// Created with Claude Code (2026-12-09). The rule that a goal must fit in the
// student's month (Ben, Dec 9): judged only when pay was found, against what
// the planner's own month leaves after the bills, with the boundary allowed.
import { describe, expect, it } from "vitest";

import type { BillAnswer } from "@/lib/safe-to-spend/compute";
import { planSafeToSpend } from "@/lib/safe-to-spend/plan";

import { goalFit, mostThatFits, type GoalMonth } from "./fit";
import { monthlySetAside, monthsLeft, planAtSave } from "./plan";

const month = (leftMonthlyCents: number, savingsMonthlyCents = 0, incomeFound = true): GoalMonth => ({ incomeFound, leftMonthlyCents, savingsMonthlyCents });

describe("goalFit", () => {
  it.each([
    // [what it shows, the goal a month, left a month, savings goal now, fits, what fits]
    ["well under what is left", 10_000, 18_000, 0, true, 18_000],
    ["exactly what is left: allowed", 18_000, 18_000, 0, true, 18_000],
    ["one cent more than is left", 18_001, 18_000, 0, false, 18_000],
    ["the staging walk: $250 a month against $180", 25_000, 18_000, 0, false, 18_000],
    ["the savings goal now is replaced, so it counts as room", 25_000, 5_000, 20_000, true, 25_000],
    ["the same plan already saved: left is 0 with it counted", 25_000, 0, 25_000, true, 25_000],
    ["a saved plan that stopped fitting: left below 0 with it counted", 25_000, -7_000, 25_000, false, 18_000],
    ["bills use all the pay: nothing fits", 1, 0, 0, false, 0],
    ["bills are more than the pay: what fits is never below 0", 5_000, -40_000, 0, false, 0],
    ["Pay off my card sets nothing aside, so it always fits", 0, -40_000, 0, true, 0],
  ])("%s", (_name, monthlyCents, leftMonthlyCents, savingsMonthlyCents, fits, fitsCents) => {
    expect(goalFit(monthlyCents, month(leftMonthlyCents, savingsMonthlyCents))).toEqual({ known: true, fits, needsCents: monthlyCents, fitsCents });
  });

  it.each([
    ["safe to spend v2 is off, or the questions are not answered: no month", null],
    ["no bank linked: no month", undefined],
    ["no pay found (not found yet, a thin or failed read)", month(-95_000, 0, false)],
  ])("does not judge when %s", (_name, unknown) => {
    expect(goalFit(1_000_000, unknown)).toEqual({ known: false });
  });
});

// The numbers are the planner's own: nothing here adds pay or bills up again.
describe("goalFit on the planner's month", () => {
  const BILLS: BillAnswer[] = [
    { bill: "rent", coveredBy: "me", monthlyCents: 85_000, dueDay: 27 },
    { bill: "phone", coveredBy: "me", monthlyCents: 4_500, dueDay: 6 },
    { bill: "tuition", coveredBy: "none", monthlyCents: null, dueDay: null },
    { bill: "groceries", coveredBy: "me", monthlyCents: 5_538, dueDay: null },
    { bill: "car", coveredBy: "none", monthlyCents: null, dueDay: null },
  ];
  // Jordan on staging: $612.50 every two weeks, counted 2 a month ($1,225),
  // bills $950.38, Spotify $11.99 found in the bank. $262.63 is left.
  const jordan = (savingsMonthlyCents: number, overrides: Partial<Parameters<typeof planSafeToSpend>[0]> = {}) =>
    planSafeToSpend({
      today: "2026-12-08",
      accounts: [{ kind: "cash", counted: true, balanceCents: 164_000 }],
      bills: BILLS,
      savingsMonthlyCents,
      income: [{ name: "Brightway Cafe", familySupport: false, amountCents: 61_250, cadence: "biweekly", nextDate: "2026-12-21" }],
      foundBills: [{ name: "Spotify", amountCents: 1_199, nextDate: "2027-01-02", categoryDetailed: null }],
      spentThisMonthCents: 0,
      ...overrides,
    });

  it("what fits is pay less every bill the planner counts, whatever the savings goal is now", () => {
    for (const savings of [0, 16_667, 30_000]) {
      expect(goalFit(16_667, jordan(savings))).toEqual({ known: true, fits: true, needsCents: 16_667, fitsCents: 26_263 });
    }
    expect(goalFit(26_263, jordan(0))).toMatchObject({ fits: true });
    expect(goalFit(26_264, jordan(0))).toMatchObject({ fits: false, fitsCents: 26_263 });
  });

  it("a goal that fits leaves the planner's month at $0 or more once it is the savings goal, and one that does not leaves it below", () => {
    expect(jordan(26_263).leftMonthlyCents).toBe(0);
    expect(jordan(26_264).leftMonthlyCents).toBe(-1);
  });

  it("does not judge when the planner found no pay, could not read it, or the bank is too new", () => {
    expect(goalFit(1_000_000, jordan(0, { income: [] }))).toEqual({ known: false });
    expect(goalFit(1_000_000, jordan(0, { incomeRead: "failed" }))).toEqual({ known: false });
    expect(goalFit(1_000_000, jordan(0, { incomeRead: "too_new" }))).toEqual({ known: false });
  });

  it("judges against the least the student is sure to make when that is the pay the planner counts", () => {
    const plan = jordan(0, { income: [], leastMonthlyCents: 110_000 });
    // $1,100 less $950.38 of bills and $11.99 found.
    expect(goalFit(13_763, plan)).toMatchObject({ known: true, fits: true, fitsCents: 13_763 });
    expect(goalFit(13_764, plan)).toMatchObject({ known: true, fits: false });
  });

  it("judges against income typed on This month when the planner counts it", () => {
    const plan = jordan(0, { typed: { income: { monthlyCents: 140_000, typedOn: "2026-11-20" }, needs: {} } });
    expect(goalFit(43_763, plan)).toMatchObject({ fits: true, fitsCents: 43_763 });
    expect(goalFit(43_764, plan)).toMatchObject({ fits: false });
  });
});

describe("mostThatFits", () => {
  it("is what fits a month times the months", () => {
    expect(mostThatFits(18_000, 6)).toBe(108_000);
    expect(mostThatFits(18_000, 1)).toBe(18_000);
    expect(mostThatFits(0, 6)).toBe(0);
  });

  it("saved with the same months, it needs exactly what fits, and a cent more does not fit", () => {
    for (const [fitsCents, months] of [[18_000, 6], [17_999, 7], [1, 360], [26_263, 5]] as const) {
      const most = mostThatFits(fitsCents, months);
      expect(monthlySetAside(most, months)).toBe(fitsCents);
      expect(monthlySetAside(most + 1, months)).toBe(fitsCents + 1);
    }
  });

  it("agrees with the plan a save writes for a date, and for none", () => {
    const today = "2026-12-09";
    for (const targetDate of ["2027-06-01", "2027-06-09", null]) {
      const most = mostThatFits(18_000, monthsLeft(today, targetDate));
      expect(planAtSave({ preset: "trip", amountCents: most, targetDate }, today).monthlyCents).toBe(18_000);
    }
  });
});
