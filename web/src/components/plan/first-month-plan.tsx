"use client";

import Check from "@gravity-ui/icons/Check";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { legacyCard } from "@/components/legacy/answer-card";
import { AppHeader } from "@/components/ui/app-header";
import { BottomNav, NAV_LAYER } from "@/components/ui/bottom-nav";
import { Button, buttonVariants } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { ProgressBar } from "@/components/ui/progress-bar";
import { StatusPill } from "@/components/ui/status-pill";
import { SENSITIVE } from "@/lib/analytics";
import { saveAutopay } from "@/lib/api-client/applications";
import { loadPlanSteps } from "@/lib/api-client/plans";
import type { Application } from "@/lib/api/application";
import { moneyAmount } from "@/lib/money";
import { SPEND_LIMIT_PERCENT, SPEND_LIMIT_SOURCE, suggestedSpendLimitCents } from "@/lib/plan/spend-limit";
import { paymentRemindersPath, ROUTES, signInPath, spendLimitPath } from "@/lib/routes";
import { useLoaded, type LoadOutcome } from "@/lib/use-loaded";
import { UI_VERSION } from "@/lib/ui-version";
import { cn } from "@/lib/utils";

type ActionKey = "autopay" | "spendLimit" | "paymentReminder";
type PlanActions = Record<ActionKey, boolean>;

// Only autopay is ticked here, as the card's own autopay status (US-10), saved
// with PATCH /applications/{id} as on Home, so both agree. The spend limit and
// the reminder open their screens, which save them.

const ACTIONS: { key: ActionKey; title: string; detail: string }[] = [
  { key: "autopay", title: "Turn on autopay", detail: "Set autopay for at least the minimum payment, or the full statement balance if your bank account can always cover it." },
  // The same star as Home's and card setup's "Set a spend limit" (US-10).
  { key: "spendLimit", title: "Set a spend limit", detail: "Use the monthly spending guide above as your limit to try." },
  { key: "paymentReminder", title: "Set a payment reminder", detail: "Use the due date on your card statement." },
];

// The Design System's List row, Tinted (273:2196, as on 371:9692): an Off-white
// tile with no outline, 14px corners, the title Inter Medium 16 and the detail
// Regular 14 at 70%. The outlined row is archived with the old answer cards and
// follows the same switch.
const LEGACY_ROW = UI_VERSION.choiceCard === "legacy";
const ACTION_ROW = LEGACY_ROW
  ? legacyCard.planAction
  : "flex w-full items-center gap-3 rounded-[14px] bg-off-white px-3.5 py-3 text-left hover:bg-off-white-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-colors motion-safe:duration-200";

const NONE_DONE: PlanActions = { autopay: false, spendLimit: false, paymentReminder: false };

type SaveState = "loading" | "saved" | "failed";

type SavedPlan = { actions: PlanActions; state: "saved" };

// The reminder action opens the reminder screen, which saves the card's days and
// then the step; a step without a reminder that is really on (saved days, the
// due-date email on, emails not off) is not done. The spend limit is done when
// the card has one saved, as on Home.
function loadPlan(applicationId: string, reminderOn: boolean, autopayOn: boolean, spendLimitSet: boolean) {
  return async (): Promise<LoadOutcome<SavedPlan>> => {
    const result = await loadPlanSteps(applicationId, "first_month");
    if (result.kind === "ok") {
      return {
        status: "ready",
        data: {
          actions: {
            autopay: autopayOn,
            spendLimit: spendLimitSet,
            paymentReminder: reminderOn && result.done.has("payment_reminder"),
          },
          state: "saved",
        },
      };
    }
    if (result.kind === "signed-out") return "signed-out";
    return { status: "failed", message: result.message };
  };
}

// Your first-month plan (S20), from the lo-fi board 219:2. Progress is saved
// as plan steps. The suggested monthly spending limit is 30% of the card's
// credit limit (US-04, lib/plan/spend-limit.ts).
export function FirstMonthPlan({
  application,
  paymentReminderOn = false,
  autopayOn = false,
  spendLimitSet = false,
}: {
  application: Application;
  paymentReminderOn?: boolean;
  autopayOn?: boolean;
  // The card has a saved spend limit.
  spendLimitSet?: boolean;
}) {
  // useLoaded needs a load with one identity per application.
  const load = useMemo(
    () => loadPlan(application.id, paymentReminderOn, autopayOn, spendLimitSet),
    [application.id, paymentReminderOn, autopayOn, spendLimitSet],
  );
  // The return-path allow-list does not include this page, so Home it is.
  const { loaded, retry } = useLoaded(load, signInPath(ROUTES.home));
  const start: { actions: PlanActions; state: SaveState } =
    loaded.status === "ready"
      ? loaded.data
      : { actions: { ...NONE_DONE, autopay: autopayOn, spendLimit: spendLimitSet }, state: loaded.status };
  // A key per load state, so the checks start again from what was loaded.
  return (
    <PlanScreen
      key={loaded.status}
      application={application}
      start={start}
      onRetry={loaded.status === "failed" ? retry : null}
    />
  );
}

function PlanScreen({
  application,
  start,
  onRetry,
}: {
  application: Application;
  start: { actions: PlanActions; state: SaveState };
  onRetry: (() => void) | null;
}) {
  const router = useRouter();
  const [actions, setActions] = useState<PlanActions>(start.actions);
  // Fixed for this load: the screen is keyed on the load state.
  const state: SaveState = start.state;
  const [error, setError] = useState<string | null>(null);
  // Autopay's save is in flight; it is locked until its answer arrives.
  const [saving, setSaving] = useState(false);

  // Only autopay is ticked on this page.
  async function toggleAutopay() {
    const value = !actions.autopay;
    setActions((current) => ({ ...current, autopay: value }));
    setError(null);
    if (state !== "saved") return;
    setSaving(true);
    const result = await saveAutopay(application.id, value);
    setSaving(false);
    if (result.kind === "ok") {
      // Autopay reaches this page in the server render: refresh it, or Back
      // from another screen restores the cached page with the old check.
      router.refresh();
      return;
    }
    setActions((current) => ({ ...current, autopay: !value }));
    setError(result.kind === "failed" ? result.message : "Sign in again to save your plan.");
  }

  const done = Object.values(actions).filter(Boolean).length;

  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        <AppHeader backHref={ROUTES.home} backLabel="Home" />
        <main className="stagger flex flex-1 flex-col gap-6 px-6 pt-4 pb-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-heading text-h2 font-medium text-navy">Your first-month plan</h1>
            <p className="text-body-m text-indigo-black">Start small and build good habits without taking on debt.</p>
          </div>

          <section className="flex items-center justify-between gap-3 rounded-card bg-off-white p-5">
            <h2 className="font-heading text-h6 font-medium text-navy">{application.cardName}</h2>
            <StatusPill>APPROVED</StatusPill>
          </section>

          <SpendingGuide creditLimitCents={application.creditLimitCents} />

          <section aria-labelledby="actions" className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between">
              <h2 id="actions" className="font-heading text-h6 font-medium text-indigo-black">
                Your first-month actions
              </h2>
              <p className="text-body-s text-indigo-black" aria-live="polite">
                {done} of {ACTIONS.length} done
              </p>
            </div>
            <ProgressBar current={done} total={ACTIONS.length} />
            <ul className="flex flex-col gap-3">
              {ACTIONS.map((action) => {
                const content = (
                  <>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-[6px] border-[1.5px] border-violet",
                        LEGACY_ROW && "mt-0.5",
                        actions[action.key] && "bg-violet text-white",
                      )}
                    >
                      {actions[action.key] ? <Check width={14} height={14} /> : null}
                    </span>
                    <span className="flex flex-col gap-0.5 text-indigo-black">
                      <span className={LEGACY_ROW ? "font-heading text-h6 font-medium" : "text-body-m leading-[normal] font-medium"}>
                        {action.title}
                        {action.key !== "autopay" && actions[action.key] ? <span className="sr-only">, done</span> : null}
                      </span>
                      <span className={LEGACY_ROW ? "text-body-s" : "text-body-s text-indigo-black/70"}>{action.detail}</span>
                    </span>
                  </>
                );
                return (
                  <li key={action.key}>
                    {action.key !== "autopay" ? (
                      // Opens the spend limit (US-04) or reminder (US-08) screen
                      // instead of ticking, as on Home.
                      <Link
                        href={
                          action.key === "spendLimit"
                            ? spendLimitPath(application.id, application.creditLimitCents)
                            : paymentRemindersPath(application.id)
                        }
                        className={ACTION_ROW}
                      >
                        {content}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={actions.autopay}
                        disabled={state === "loading" || saving}
                        onClick={toggleAutopay}
                        className={cn(ACTION_ROW, "disabled:cursor-progress")}
                      >
                        {content}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {state === "failed" ? (
            <div className="flex flex-col gap-2">
              <ErrorMessage>We couldn’t load your saved plan. Your checks won’t be kept.</ErrorMessage>
              {onRetry ? (
                <Button variant="link" className="self-start" onClick={onRetry}>
                  Try again
                </Button>
              ) : null}
            </div>
          ) : null}
          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          {done === ACTIONS.length ? (
            <p role="status" className="rounded-input bg-off-white p-4 text-body-s text-indigo-black">
              All three done. Keep paying your statement balance in full by the due date.
            </p>
          ) : null}

          <Link href={ROUTES.home} className={cn(buttonVariants({ variant: "secondary" }), "mt-auto")}>
            Go to Home
          </Link>
          <p className="text-center text-body-s text-indigo-black/70">
            Based on what you told us, not your transactions. No bank account linking.
          </p>
        </main>
        <div className={NAV_LAYER}>
          <BottomNav />
        </div>
      </div>
    </div>
  );
}

// The suggested monthly spending limit (US-04): 30% of the card's limit in
// dollars, or the rule alone when the limit was skipped at setup.
function SpendingGuide({ creditLimitCents }: { creditLimitCents: number | null }) {
  const suggested = suggestedSpendLimitCents(creditLimitCents);
  return (
    <section aria-labelledby="spending-guide" className="flex flex-col gap-2 rounded-card bg-off-white p-5">
      <h2 id="spending-guide" className="font-heading text-h6 font-medium text-indigo-black">
        Monthly spending guide
      </h2>
      {suggested !== null && creditLimitCents !== null ? (
        <>
          {/* Amounts are hidden from session replay, like the limit on Home. */}
          <p className={cn(SENSITIVE, "font-heading text-h3 font-medium text-navy")}>Up to {moneyAmount(suggested)} a month</p>
          <p className={cn(SENSITIVE, "text-body-s text-indigo-black")}>
            That’s {SPEND_LIMIT_PERCENT}% of your {moneyAmount(creditLimitCents)} limit. Keeping your balance under{" "}
            {SPEND_LIMIT_PERCENT}% of your limit is better for your credit score, and lower is better.
          </p>
        </>
      ) : (
        <>
          <p className="font-heading text-h3 font-medium text-navy">Up to {SPEND_LIMIT_PERCENT}% of your limit</p>
          <p className="text-body-s text-indigo-black">
            Keeping your balance under {SPEND_LIMIT_PERCENT}% of your limit is better for your credit score.{" "}
            <Link href={ROUTES.home} className="underline">
              Add your credit limit on Home
            </Link>{" "}
            to see this in dollars.
          </p>
        </>
      )}
      <a href={SPEND_LIMIT_SOURCE.url} target="_blank" rel="noopener noreferrer" className="self-start text-body-s text-indigo-black underline">
        Why {SPEND_LIMIT_PERCENT}%? ({SPEND_LIMIT_SOURCE.name})
      </a>
    </section>
  );
}
