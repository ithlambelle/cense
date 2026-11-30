"use client";

import Image from "next/image";
import { GoalImpactPreview } from "./impact-preview";
import type { GoalImpact } from "@/lib/goals/impact";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { GroupHeading, ReadRow, TotalRow } from "@/components/your-money/parts";
import { BACK_CONTROL } from "@/components/ui/app-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { SENSITIVE, track } from "@/lib/analytics";
import type { Goal } from "@/lib/api/goals";
import { acceptGoalPlan } from "@/lib/api-client/goals";
import { formatIsoDate } from "@/lib/dates";
import { PLAN_COPY } from "@/lib/goals/copy";
import type { PlanSummary } from "@/lib/goals/plan";
import { moneyAmount } from "@/lib/money";
import { ROUTES, signInPath } from "@/lib/routes";
import { MAX_MONTHLY_CENTS } from "@/lib/safe-to-spend/compute";
import { useIsMounted } from "@/lib/use-is-mounted";
import { cn } from "@/lib/utils";

// Created with Claude Code (2026-11-26). Your plan (US-17, Demo Day step 5,
// Gap Plan slice 6): the goal, then a month in four lines (money in, bills,
// the set-aside, what is left), with Accept plan and Edit. Accept saves the
// set-aside as the student's monthly savings goal (D40) and nothing else, so
// safe to spend on Home and This month change with it, then Home. Pay off my
// card sets nothing aside (safe to spend already holds the card balance back)
// and says the step instead. Per month, not per paycheck: pay frequency is not
// saved anywhere yet.
// No Figma frame exists for it; the rows are Looks right?'s and This month's.
export function YourPlan({
  goal,
  impactPreview = null,
  previousSetAsideCents,
  summary,
  autopayHref = null,
}: {
  goal: Goal;
  impactPreview?: GoalImpact | null;
  // Pay off my card's step: autopay setup for an approved card without it.
  autopayHref?: string | null;
  previousSetAsideCents: number;
  summary: PlanSummary;
}) {
  const router = useRouter();
  const isMounted = useIsMounted();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { monthlyCents, targetDate } = goal;
  const tooMuch = monthlyCents > MAX_MONTHLY_CENTS;
  const replaces = previousSetAsideCents > 0 && previousSetAsideCents !== monthlyCents;
  const short = summary.leftCents !== null && summary.leftCents < 0;
  const card = goal.preset === "pay_off_card";

  function done() {
    track("goal_plan_saved", { preset: goal.preset });
    router.replace(ROUTES.home);
  }

  async function accept() {
    if (pending || tooMuch) return;
    setPending(true);
    setError(null);
    const result = await acceptGoalPlan(monthlyCents);
    if (!isMounted()) return;
    if (result.kind === "ok") {
      track("goal_plan_saved", { preset: goal.preset });
      // Home, where safe to spend now leaves the set-aside out. Replace: the
      // plan is saved, so Back never reopens it.
      router.replace(ROUTES.home);
      router.refresh();
      return;
    }
    setPending(false);
    if (result.kind === "signed-out") return router.replace(signInPath(ROUTES.startPlan));
    // Saved again in another tab: show that plan instead of accepting it unseen.
    if (result.code === "plan_changed") {
      setError(PLAN_COPY.changed);
      router.refresh();
      return;
    }
    setError(result.message);
  }

  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        {/* Back replaces this step with Pick a goal, as the setup questions'
            arrow does, so the steps never stack in history. */}
        <header className="box-content flex h-14 items-center px-6 pt-8">
          <Link href={ROUTES.startGoal} replace aria-label="Back to Pick a goal" className={cn(BACK_CONTROL, "focus-visible:outline-ring")}>
            <Image src="/icons/arrow-left-dark.svg" alt="" width={48} height={48} />
          </Link>
        </header>
        <main className="flex flex-1 flex-col gap-4 px-6 pt-3 pb-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-heading text-h3 font-medium text-navy">{PLAN_COPY.title}</h1>
            <p className={cn(SENSITIVE, "text-body-m text-indigo-black")}>
              {card
                ? PLAN_COPY.cardLine(goal.name, moneyAmount(goal.amountCents))
                : PLAN_COPY.goalLine(goal.name, moneyAmount(goal.amountCents), formatIsoDate(targetDate) ?? targetDate)}
            </p>
          </div>

          {card ? (
            <>
              <ul className="flex list-disc flex-col gap-2 pl-5 text-body-m text-indigo-black">
                <li>{PLAN_COPY.cardHeld}</li>
                <li>{PLAN_COPY.cardStep}</li>
              </ul>
              {autopayHref ? (
                <Link href={autopayHref} className={cn(buttonVariants({ variant: "secondary" }), "self-start px-0")}>
                  {PLAN_COPY.cardAutopay}
                </Link>
              ) : null}
              <div className="flex-1" />
              <div className="flex flex-col gap-2">
                <Button type="button" onClick={done}>
                  {PLAN_COPY.cardDone}
                </Button>
                <Link href={ROUTES.startGoal} replace className={buttonVariants({ variant: "secondary" })}>
                  {PLAN_COPY.edit}
                </Link>
              </div>
            </>
          ) : (
            <>
              <section aria-labelledby="plan-month" className="flex flex-col gap-1">
                <GroupHeading id="plan-month">{PLAN_COPY.monthHeading}</GroupHeading>
                <ul className="flex flex-col">
                  {summary.incomeCents !== null ? <ReadRow label={PLAN_COPY.income} value={moneyAmount(summary.incomeCents)} /> : null}
                  <ReadRow label={PLAN_COPY.bills} value={moneyAmount(summary.billsCents)} />
                  <ReadRow label={PLAN_COPY.setAside} value={moneyAmount(summary.setAsideCents)} />
                  {summary.leftCents !== null ? (
                    <TotalRow label={short ? PLAN_COPY.short : PLAN_COPY.left} value={moneyAmount(Math.abs(summary.leftCents))} />
                  ) : null}
                </ul>
              </section>

              {impactPreview ? <GoalImpactPreview impact={impactPreview} targetDate={targetDate} /> : null}
              {replaces ? <p className={cn(SENSITIVE, "text-body-s text-indigo-black/70")}>{PLAN_COPY.replaces(moneyAmount(previousSetAsideCents))}</p> : null}
              {tooMuch ? <ErrorMessage>{PLAN_COPY.tooMuch}</ErrorMessage> : null}

              <div className="flex-1" />
              {error ? <ErrorMessage>{error}</ErrorMessage> : null}
              <div className="flex flex-col gap-2">
                <Button type="button" pending={pending} disabled={tooMuch} onClick={accept}>
                  {PLAN_COPY.accept}
                </Button>
                <Link href={ROUTES.startGoal} replace className={buttonVariants({ variant: "secondary" })}>
                  {PLAN_COPY.edit}
                </Link>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
