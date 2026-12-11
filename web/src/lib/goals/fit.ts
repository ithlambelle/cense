// Created with Claude Code (2026-12-09). Whether a goal's monthly amount fits
// in the student's month. Ben, Dec 9: "we should just not allow students to
// set a goal that is not possible with their income." Found on staging Dec 8:
// a new account set "Trip, $1,500 by Jun 1" and Home then showed "$0 a day:
// Bills and savings are more than your pay" above "Your plan for Trip is set."
//
// Pure, shared by Pick a goal, Your plan's page and the two goal routes, so
// the screen and the server always agree. No money math of its own: every
// number is a field of safe to spend v2's plan (lib/safe-to-spend/plan.ts).
// leftMonthlyCents is pay less every bill and the savings goal, so adding the
// savings goal back is what a month leaves after the bills, which is what a
// goal can use (accepting a plan replaces the savings goal, it never adds to
// it). The same sum Home's goal step uses (lib/home/next-step.ts, #218).

import type { SafeToSpendPlan } from "@/lib/safe-to-spend/plan";

// The three fields of the planner's month the rule reads. Only these are sent
// to the browser on Pick a goal.
export type GoalMonth = Pick<SafeToSpendPlan, "incomeFound" | "leftMonthlyCents" | "savingsMonthlyCents">;

export type GoalFit =
  // Nothing to judge the goal against, so it is never blocked: safe to spend
  // v2 is off, the student has not answered the bill questions, or no pay was
  // found (not found yet, a thin or failed bank read).
  | { known: false }
  // needsCents: the goal's monthly amount. fitsCents: what a month leaves
  // after the bills, never below 0. A goal that needs exactly what fits fits.
  | KnownFit;
export type KnownFit = { known: true; fits: boolean; needsCents: number; fitsCents: number };

export function goalFit(monthlyCents: number, month: GoalMonth | null | undefined): GoalFit {
  if (!month || !month.incomeFound) return { known: false };
  const fitsCents = Math.max(0, month.leftMonthlyCents + month.savingsMonthlyCents);
  return { known: true, fits: monthlyCents <= fitsCents, needsCents: monthlyCents, fitsCents };
}

// The most a goal can be and still fit, over the months its plan has: what
// fits a month times the months. Saved with the same date, its monthly amount
// (plan.ts, monthlySetAside: the amount over the months, rounded up) is
// exactly what fits.
export function mostThatFits(fitsCents: number, months: number): number {
  return fitsCents * months;
}
