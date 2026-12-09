"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import type { MonthLines } from "@/components/safe-to-spend/month-lines";
import { GroupHeading, ReadRow, TotalRow } from "@/components/your-money/parts";
import { BACK_CONTROL } from "@/components/ui/app-header";
import { Button, ButtonChevron, buttonVariants } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { SENSITIVE, track } from "@/lib/analytics";
import type { Goal } from "@/lib/api/goals";
import { acceptGoalPlan } from "@/lib/api-client/goals";
import { formatIsoDate } from "@/lib/dates";
import { PLAN_COPY } from "@/lib/goals/copy";
import type { PlanSummary } from "@/lib/goals/plan";
import { moneyAmount } from "@/lib/money";
import { ROUTES, signInPath, startGoalPath, startPlanPath } from "@/lib/routes";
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
// With safe to spend v2 on (Dec 8), the month is How it adds up's own lines
// (month-lines.ts) with this goal's set-aside, so the plan and Home always
// show the same month, looking forward: the pay the planner counts, never
// last month's actual pay, and the bills we found too.
export function YourPlan({
  goal,
  previousSetAsideCents,
  summary,
  month = null,
  autopayHref = null,
  fromAccount = false,
}: {
  goal: Goal;
  // Pay off my card's step: autopay setup for an approved card without it.
  autopayHref?: string | null;
  previousSetAsideCents: number;
  summary: PlanSummary;
  // Safe to spend v2's month, shown instead of `summary`. Null: today's model.
  month?: MonthLines | null;
  // Opened from Profile's Goal and plan row: Back and Edit keep the flag, and
  // the last button returns to Profile instead of Home.
  fromAccount?: boolean;
}) {
  const exit = fromAccount ? ROUTES.settings : ROUTES.home;
  const editHref = startGoalPath(undefined, fromAccount);
  const router = useRouter();
  const isMounted = useIsMounted();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { monthlyCents, targetDate } = goal;
  const tooMuch = monthlyCents > MAX_MONTHLY_CENTS;
  const replaces = previousSetAsideCents > 0 && previousSetAsideCents !== monthlyCents;
  const short = summary.leftCents !== null && summary.leftCents < 0;
  const card = goal.preset === "pay_off_card";
  // Accepted and still in force: the set-aside is what this plan wrote. Seen
  // again later (Profile, Home's See your plan), it says so and Done leaves,
  // instead of asking to accept it a second time.
  const saved = goal.acceptedMonthlyCents === monthlyCents && previousSetAsideCents === monthlyCents;

  function done() {
    track("goal_plan_saved", { preset: goal.preset });
    router.replace(exit);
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
      router.replace(exit);
      router.refresh();
      return;
    }
    setPending(false);
    if (result.kind === "signed-out") return router.replace(signInPath(startPlanPath(fromAccount)));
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
          <Link href={editHref} replace aria-label="Back to Pick a goal" className={cn(BACK_CONTROL, "focus-visible:outline-ring")}>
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
                <Link href={editHref} replace className={buttonVariants({ variant: "secondary" })}>
                  {PLAN_COPY.edit}
                </Link>
              </div>
            </>
          ) : (
            <>
              <section aria-labelledby="plan-month" className="flex flex-col gap-1">
                <GroupHeading id="plan-month">{PLAN_COPY.monthHeading}</GroupHeading>
                <ul className="flex flex-col">
                  {month ? (
                    <>
                      {/* Two paychecks are two "Pay" lines: keyed by place too. */}
                      {month.lines.map((line, index) => (
                        <ReadRow key={`${index}-${line.label}`} label={line.label} sub={line.sub} value={line.value} />
                      ))}
                      <TotalRow label={month.total.label} value={month.total.value} />
                    </>
                  ) : (
                    <>
                      {summary.incomeCents !== null ? <ReadRow label={PLAN_COPY.income} value={moneyAmount(summary.incomeCents)} /> : null}
                      <ReadRow label={PLAN_COPY.bills} value={moneyAmount(summary.billsCents)} />
                      <ReadRow label={PLAN_COPY.setAside} value={moneyAmount(summary.setAsideCents)} />
                      {summary.leftCents !== null ? (
                        <TotalRow label={short ? PLAN_COPY.short : PLAN_COPY.left} value={moneyAmount(Math.abs(summary.leftCents))} />
                      ) : null}
                    </>
                  )}
                </ul>
              </section>

              {saved ? <p className="text-body-s text-indigo-black/70">{PLAN_COPY.saved}</p> : null}
              {replaces ? <p className={cn(SENSITIVE, "text-body-s text-indigo-black/70")}>{PLAN_COPY.replaces(moneyAmount(previousSetAsideCents))}</p> : null}
              {tooMuch ? <ErrorMessage>{PLAN_COPY.tooMuch}</ErrorMessage> : null}

              <div className="flex-1" />
              {error ? <ErrorMessage>{error}</ErrorMessage> : null}
              <div className="flex flex-col gap-2">
                {saved ? (
                  <Link href={exit} replace className={buttonVariants()}>
                    {PLAN_COPY.done}
                    <ButtonChevron />
                  </Link>
                ) : (
                  <Button type="button" pending={pending} disabled={tooMuch} onClick={accept}>
                    {PLAN_COPY.accept}
                  </Button>
                )}
                <Link href={editHref} replace className={buttonVariants({ variant: "secondary" })}>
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
