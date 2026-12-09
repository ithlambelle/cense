import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { YourPlan } from "@/components/goals/your-plan";
import { planMonthLines } from "@/components/safe-to-spend/month-lines";
import { loadBudget } from "@/lib/budget/store";
import { planSummary } from "@/lib/goals/plan";
import { autopayApplicationId, loadGoal } from "@/lib/goals/store";
import { plaidConfig } from "@/lib/plaid/config";
import { loadSafeToSpend } from "@/lib/plaid/store";
import { autopayStepsPath, openedFromAccount, ROUTES, safeToSpendSetupPath, startGoalPath, startPlanPath } from "@/lib/routes";
import { requireStudent } from "@/lib/session";

export const metadata: Metadata = { title: "Your plan | CENSE" };

// Created with Claude Code (2026-11-26). Your plan (US-17, Demo Day step 5,
// Gap Plan slice 6): the saved goal's monthly set-aside beside a month's money
// in and bills, then Accept or Edit. Read from what is saved, so a reload
// shows the same plan. With no goal, Pick a goal; with no answers yet, the
// questions, since the plan needs the bills. Opened from Profile's Goal and
// plan row (?from=account), the flag is kept and its way out is Profile.
export default async function StartPlanPage({ searchParams }: PageProps<"/start/plan">) {
  const fromAccount = openedFromAccount((await searchParams).from);
  const student = await requireStudent(startPlanPath(fromAccount));
  if (!plaidConfig()) notFound();
  const [money, goal] = await Promise.all([loadSafeToSpend(student), loadGoal(student)]);
  if (!money.ok) throw new Error("Could not read the student's bank link.");
  if (!goal.ok) throw new Error("Could not read the student's goal.");
  if (!money.value) redirect(ROUTES.safeToSpendConnect);
  if (!money.value.answered) redirect(safeToSpendSetupPath());
  if (!goal.value) redirect(startGoalPath(undefined, fromAccount));

  // Safe to spend v2: the month How it adds up shows on Home, looking forward
  // (the pay the planner counts, the bills we found), with this goal's
  // set-aside, so the plan never says a different month than Home (Ben, Dec 8).
  const plan = money.value.plan;
  const month = plan
    ? planMonthLines(plan, money.value.bills, Boolean(money.value.income?.paycheckQuestion), goal.value.monthlyCents)
    : null;

  // Today's model: a month's money in is last month's, as This month shows
  // it. Left out when it cannot be read or the bank has shown none and none
  // was typed.
  let income: number | null = null;
  if (!month) {
    const budget = await loadBudget(student, money.value.setAsideCents);
    if (!budget.ok) console.warn(JSON.stringify({ event: "goal_plan_budget_read_failed" }));
    income = budget.ok && (budget.value.hasBankData || budget.value.income.typed) ? budget.value.income.amountCents : null;
  }

  // Pay off my card links autopay on a card that has none yet. Extra: a failed
  // read leaves the link out.
  let autopayHref: string | null = null;
  if (goal.value.preset === "pay_off_card") {
    const autopay = await autopayApplicationId(student);
    if (!autopay.ok) console.warn(JSON.stringify({ event: "goal_plan_autopay_read_failed" }));
    else if (autopay.value) autopayHref = autopayStepsPath(autopay.value);
  }

  return (
    <YourPlan
      autopayHref={autopayHref}
      goal={goal.value}
      previousSetAsideCents={money.value.setAsideCents}
      summary={planSummary({ incomeCents: income, bills: money.value.bills, setAsideCents: goal.value.monthlyCents })}
      month={month}
      fromAccount={fromAccount}
    />
  );
}
