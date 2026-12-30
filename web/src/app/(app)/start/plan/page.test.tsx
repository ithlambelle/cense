// Created with Claude Code (2026-12-09). Your plan cannot be reached around
// the rule that a goal must fit after the bills (Ben, Dec 9; lib/goals/fit.ts):
// a plan that is not set yet and does not fit goes back to Pick a goal, from a
// deep link as from anywhere else. A plan already set stays readable.
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Goal } from "@/lib/api/goals";

// redirect() ends the render by throwing, as Next's does.
const redirect = vi.hoisted(() =>
  vi.fn((to: string) => {
    throw new Error(`redirect:${to}`);
  }),
);
vi.mock("next/navigation", () => ({ redirect, notFound: () => { throw new Error("notFound"); } }));
vi.mock("@/lib/session", () => ({ requireStudent: async () => ({ studentId: "s", email: null, supabase: {} }) }));
vi.mock("@/lib/plaid/config", () => ({ plaidConfig: () => ({}) }));
vi.mock("@/components/goals/your-plan", () => ({ YourPlan: () => null }));
// The month's lines are Your plan's own business (month-lines.ts has its tests);
// this file only checks where the page sends the student.
vi.mock("@/components/safe-to-spend/month-lines", () => ({ planMonthLines: () => null }));
vi.mock("@/lib/budget/store", () => ({ loadBudget: async () => ({ ok: false, error: { code: "x", message: "x" } }) }));

const money = vi.hoisted(() => ({ loadSafeToSpend: vi.fn() }));
vi.mock("@/lib/plaid/store", () => money);
const goals = vi.hoisted(() => ({ loadGoal: vi.fn(), autopayApplicationId: vi.fn(async () => ({ ok: true, value: null })) }));
vi.mock("@/lib/goals/store", () => goals);

import StartPlanPage from "./page";

// Trip, $1,500 by Jun 1: $250 a month, saved and not accepted.
const TRIP: Goal = { preset: "trip", name: "Trip", amountCents: 150_000, targetDate: "2027-06-01", dateChosen: true, monthlyCents: 25_000, acceptedMonthlyCents: null, updatedAt: "2026-12-08T15:00:00.000Z" };
type Month = { incomeFound: boolean; leftMonthlyCents: number; savingsMonthlyCents: number };

function given(goal: Goal, month: Month | undefined, setAsideCents = 0) {
  goals.loadGoal.mockResolvedValue({ ok: true, value: goal });
  money.loadSafeToSpend.mockResolvedValue({ ok: true, value: { answered: true, setAsideCents, bills: [], plan: month } });
}

// Where the page sends the student, or null when it shows Your plan.
async function target(from?: string): Promise<string | null> {
  try {
    await StartPlanPage({ params: Promise.resolve({}), searchParams: Promise.resolve(from ? { from } : {}) } as Parameters<typeof StartPlanPage>[0]);
  } catch (error) {
    return String((error as Error).message).replace("redirect:", "");
  }
  return null;
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("StartPlanPage, a plan must fit after the bills", () => {
  it("sends a plan that is not set and needs more than fits back to Pick a goal, keeping where it was opened from", async () => {
    given(TRIP, { incomeFound: true, leftMonthlyCents: 18_000, savingsMonthlyCents: 0 });
    expect(await target()).toBe("/start/goal");
    expect(await target("account")).toBe("/start/goal?from=account");
  });

  it("shows a plan that fits, exactly what fits included", async () => {
    given(TRIP, { incomeFound: true, leftMonthlyCents: 25_000, savingsMonthlyCents: 0 });
    expect(await target()).toBeNull();
    // Another savings goal now is replaced by the plan, so it counts as room.
    given(TRIP, { incomeFound: true, leftMonthlyCents: 5_000, savingsMonthlyCents: 20_000 }, 20_000);
    expect(await target()).toBeNull();
  });

  it("shows the plan when there is nothing to judge it against: safe to spend v2 off, or no pay found", async () => {
    given(TRIP, undefined);
    expect(await target()).toBeNull();
    given(TRIP, { incomeFound: false, leftMonthlyCents: -95_000, savingsMonthlyCents: 0 });
    expect(await target()).toBeNull();
  });

  it("keeps a plan that is set readable after it stops fitting: nothing is deleted or changed", async () => {
    given({ ...TRIP, acceptedMonthlyCents: 25_000 }, { incomeFound: true, leftMonthlyCents: -7_000, savingsMonthlyCents: 25_000 }, 25_000);
    expect(await target()).toBeNull();
  });

  it("sends back a plan accepted once whose set-aside was changed since, when accepting it again would not fit", async () => {
    given({ ...TRIP, acceptedMonthlyCents: 25_000 }, { incomeFound: true, leftMonthlyCents: 8_000, savingsMonthlyCents: 10_000 }, 10_000);
    expect(await target()).toBe("/start/goal");
  });

  it("never sends Pay off my card back: it sets nothing aside", async () => {
    given({ ...TRIP, preset: "pay_off_card", name: "Pay off my card", monthlyCents: 0 }, { incomeFound: true, leftMonthlyCents: -12_000, savingsMonthlyCents: 0 });
    expect(await target()).toBeNull();
  });
});
