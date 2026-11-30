import { SENSITIVE } from "@/lib/analytics";
import { formatIsoDate } from "@/lib/dates";
import type { GoalImpact } from "@/lib/goals/impact";
import { moneyAmount } from "@/lib/money";

// Display only: no event handler, network request, storage or analytics.
// Accept/Edit remain the existing plan controls and save the existing plan.
export function GoalImpactPreview({ impact, targetDate }: { impact: GoalImpact; targetDate: string }) {
  return (
    <details open className="rounded-card border border-hairline bg-light-blue/20 p-4">
      <summary className="min-h-11 cursor-pointer font-semibold text-navy">How this plan affects your day</summary>
      <div className={SENSITIVE}>
        <dl className="grid grid-cols-2 gap-3 py-3 text-body-s">
          <div><dt>Current daily room</dt><dd className="font-number text-h4 text-navy">{moneyAmount(impact.beforeDailyCents)}</dd></div>
          <div><dt>With this plan</dt><dd className="font-number text-h4 text-navy">{moneyAmount(impact.afterDailyCents)}</dd></div>
        </dl>
        <p className="text-body-s">Monthly set-aside: {moneyAmount(impact.beforeSetAsideCents)} → {moneyAmount(impact.afterSetAsideCents)}.</p>
        <p className="text-body-s">Plan target: {formatIsoDate(targetDate) ?? targetDate}, if you fund it as planned.</p>
        {impact.uncoveredCents > 0 ? <p className="mt-2 text-body-s text-navy">At the current bank balance, this leaves {moneyAmount(impact.uncoveredCents)} uncovered in the {impact.days}-day estimate. You can edit the amount or date before accepting.</p> : null}
        <p className="mt-2 text-body-s text-indigo-black/70">Uses the bank read from {formatIsoDate(impact.refreshedAt.slice(0, 10)) ?? impact.refreshedAt.slice(0, 10)} and the same {impact.days}-day bill reserves as safe to spend.</p>
      </div>
      <p className="mt-2 text-body-s text-indigo-black/70">This is a plan preview. It does not move money or mean you have saved it. Only Accept plan changes your budget.</p>
    </details>
  );
}
