"use client";

// Created with Claude Code (2026-12-04). How safe to spend adds up, one tap
// from the number wherever it shows (Home's card and Your money, Today). Ben,
// Dec 4: "This safe to spend thing is essentially a black box... There's no
// trust." His test account showed $700 left on This month and $0 a day here:
// This month is last month's money in and out, while this number starts from
// checking today and keeps back the card and every bill due in the next 30
// days (Yunho's diagnosis). So the working is shown, and shown open whenever
// the number is $0, so a $0 never looks broken.
//
// Every line is a field of the one sum computeSafeToSpend() returned for the
// number above it (lib/safe-to-spend/compute.ts), never worked out again
// here: cash − card − bills − set aside = left, and left ÷ 30, rounded down
// and never below $0, is the number a day.
//
// Safe to spend v2 (SAFE_TO_SPEND_MODEL=v2): with `plan`, every line is a
// field of the planner's output instead (lib/safe-to-spend/plan.ts): pay -
// bills - bills we found - savings goal = spending money each month, shared
// over this month's own days (Dec 9; was 30.4).
// With no paycheck found, pay is $0 and so is the number. Since Dec 7 (v2.1,
// rollover within the month): the pace × the days in this month is the
// month's spending money; minus what was spent since the 1st (and any money
// not spent that the bills still need) is left for the days left, and that ÷
// the days left is the number, unless the look-ahead below it is lower. The
// month's pace is set from the pay found as of the 1st (Dec 7), so its row
// names that pace, and says "your daily amount on Dec 1" when it differs from today's.
import ChevronDown from "@gravity-ui/icons/ChevronDown";
import ChevronRight from "@gravity-ui/icons/ChevronRight";
import { useId, useState } from "react";

import { WithCushionInfo } from "@/components/safe-to-spend/bill-cushion-info";
import { minus, planMonthLines } from "@/components/safe-to-spend/month-lines";
import { minusMoney, signedMoney } from "@/components/safe-to-spend/parts";
import { SpendingSheet } from "@/components/your-money/spending-sheet";
import { SENSITIVE } from "@/lib/analytics";
import { YOUR_MONEY_COPY } from "@/lib/budget/copy";
import { moneyAmount } from "@/lib/money";
import {
  BILL_COPY,
  cushionDaysLine,
  cushionLine,
  incomeLine,
  countedFromLine,
  monthKeepsLine,
  setOnLine,
  perDaysLeftLine,
  stillToSpend,
  lookAheadLeft,
  lookAheadTitle,
  monthTitle,
  PLAN_COPY,
  perDayLine,
  planNotes,
  protectingLine,
} from "@/lib/safe-to-spend/copy";
import { billCents, billTimesDue, type BillAnswer, type SafeToSpendSum } from "@/lib/safe-to-spend/compute";
import type { SafeToSpendPlan } from "@/lib/safe-to-spend/plan";
import { cn } from "@/lib/utils";

// Which bills make up "Bills due in 30 days", by the sum's own billCents():
// "Rent twice and phone". Null when none.
export function dueBillsLine(bills: BillAnswer[], today: string): string | null {
  const names = bills
    .filter((answer) => billCents(answer, today) > 0)
    .map((answer) => {
      const label = BILL_COPY[answer.bill].label;
      return billTimesDue(answer, today) > 1 ? `${label} twice` : label;
    })
    .map((name, index) => (index === 0 ? name : name.toLowerCase()));
  if (names.length === 0) return null;
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}


// strong: a running total inside a section (Spending money), set apart like a total.
// opens: the row opens the payments behind it (Spent so far, Dec 23).
type Line = { label: string; sub?: string | null; value: string; strong?: boolean; opens?: boolean };
type Section = { title: string; lines: Line[]; total: { label: string; value: string; sub?: string | null } };
// pace: shown when the step from "left each month" to the number goes
// through it: this month's spending money is made from it, or the look-ahead
// lowered the number below it.
// month: v2.1, this month's spending money, spent so far and left for the
// days left (Ben, Dec 7: rollover within the month).
// lookAhead: v2 only, when cash until the tightest day is what lowers the
// number: the cash side of the working, so the step from "Your daily amount" to the
// number is never one unexplained line (Ben, Dec 6).
// monthLeads: this month's rows hold the whole chain, pay down to the
// number, so the top rows are not drawn (Ben, Dec 9).
type Working = {
  monthLeads?: boolean;
  lines: Line[];
  total: { label: string; value: string };
  pace?: { cents: number; sub: string };
  // The bill cushion a day, when this month's rows are not shown (spending
  // was not read): the pace less it is the number's income side.
  cushion?: { cents: number; sub: string | null };
  month?: Section;
  lookAhead?: Section;
  daily: { cents: number; sub: string };
  notes: string[];
};

// The sum's working (today's model).
function sumWorking(sum: SafeToSpendSum, cardCount: number, bills: BillAnswer[], today: string): Working {
  return {
    lines: [
      { label: YOUR_MONEY_COPY.cash, value: signedMoney(sum.cashCents) },
      { label: cardCount > 1 ? YOUR_MONEY_COPY.cards : YOUR_MONEY_COPY.card, value: minus(sum.cardCents) },
      { label: YOUR_MONEY_COPY.billsDue, sub: dueBillsLine(bills, today), value: minus(sum.billsCents) },
      { label: YOUR_MONEY_COPY.setAside, value: minus(sum.setAsideCents) },
    ],
    total: { label: YOUR_MONEY_COPY.leftFor30, value: signedMoney(sum.leftCents) },
    daily: { cents: sum.dailyCents, sub: sum.leftCents < 0 ? YOUR_MONEY_COPY.neverBelowZero : YOUR_MONEY_COPY.perDayLine },
    notes: [],
  };
}

// Bills with no date (tuition, groceries through the month), bills every few
// months and the savings goal, by name: "Groceries, Geico and savings goal".
// Null when none.
function setAsideLine(plan: SafeToSpendPlan, bills: BillAnswer[]): string | null {
  const names = bills
    .filter((answer) => (answer.coveredBy === "me" || answer.coveredBy === "split") && (answer.monthlyCents ?? 0) > 0)
    .filter((answer) => answer.dueDay === null || !(answer.dueDay >= 1 && answer.dueDay <= 31) || (answer.bill === "groceries" && answer.dueDay === 31))
    .map((answer) => BILL_COPY[answer.bill].label.toLowerCase());
  // Bills every few months still being set aside, by name (Dec 7).
  for (const bill of plan.longBills) if (bill.dailyCents > 0) names.push(bill.name);
  if (plan.savingsMonthlyCents > 0) names.push("savings goal");
  if (names.length === 0) return null;
  const line = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return line.charAt(0).toUpperCase() + line.slice(1);
}

// The v2 plan's working: every amount is one of its fields. With no paycheck
// found, pay is $0 and the number is $0 (Ben, Dec 4): cash is never spread.
function planWorking(plan: SafeToSpendPlan, bills: BillAnswer[], cardCount: number, asking: boolean): Working {
  const lookAhead = plan.limitedBy === "safety" ? plan.lookAhead : null;
  const month = plan.rollover;
  const cushion = plan.cushion;
  // The month's lines, shared with Your plan (month-lines.ts), so the two
  // screens always show the same month.
  const { lines, total, leftCents: left } = planMonthLines(plan, bills, asking);
  return {
    lines,
    total,
    // With this month's rows, the number comes from them: no daily rate in between.
    pace: !month && (plan.limitedBy === "safety" || cushion) && plan.paceDailyCents !== null ? { cents: plan.paceDailyCents, sub: perDayLine(plan.daysPerMonth) } : undefined,
    monthLeads: Boolean(month),
    cushion: cushion && !month ? { cents: cushion.dailyCents, sub: cushionLine(plan) } : undefined,
    month: month
      ? {
          title: monthTitle(plan.today),
          // One chain, top to bottom (Ben, Dec 9): pay, bills and savings,
          // then this month's spending money, what is spent, what is still
          // to spend, and ÷ the days left. Pay counted after the 1st gives
          // this month a different amount: then each month's comes first and
          // the difference is its own row, so every row still adds up.
          lines: [
            ...lines,
            ...monthChangeRows(plan, month),
            {
              label: PLAN_COPY.spendingMoney,
              sub: plan.leftMonthlyCents < 0 && month.monthSpendingCents === 0 ? YOUR_MONEY_COPY.neverBelowZero : null,
              value: moneyAmount(month.monthSpendingCents),
              strong: true,
            },
            { label: PLAN_COPY.spentSoFar, value: minus(month.spentCents), opens: true },
            ...(month.keptCents > 0 ? [{ label: PLAN_COPY.keptForBills, value: minus(month.keptCents) }] : []),
            ...(cushion && month.cushionCents > 0 ? [{ label: PLAN_COPY.billCushion, sub: cushionDaysLine(cushion.dailyCents, month.daysLeft), value: minus(month.cushionCents) }] : []),
          ],
          total: { label: stillToSpend(month.daysLeft), value: signedMoney(month.leftCents) },
        }
      : undefined,
    lookAhead: lookAhead
      ? {
          title: lookAheadTitle(lookAhead.through),
          lines: [
            { label: YOUR_MONEY_COPY.cash, value: signedMoney(plan.cashCents) },
            ...(plan.cardCents !== 0 ? [{ label: cardCount > 1 ? YOUR_MONEY_COPY.cards : YOUR_MONEY_COPY.card, value: minus(plan.cardCents) }] : []),
            ...(lookAhead.payInCents > 0 ? [{ label: PLAN_COPY.payIn, value: `+${moneyAmount(lookAhead.payInCents)}` }] : []),
            ...(lookAhead.billsCents > 0 ? [{ label: PLAN_COPY.billsDue, value: minus(lookAhead.billsCents) }] : []),
            ...(lookAhead.setAsideCents > 0 ? [{ label: PLAN_COPY.setAsideDaily, sub: setAsideLine(plan, bills), value: minus(lookAhead.setAsideCents) }] : []),
          ],
          total: { label: lookAheadLeft(lookAhead.through), value: signedMoney(lookAhead.leftCents) },
        }
      : undefined,
    daily: {
      cents: plan.dailyCents,
      sub:
        plan.limitedBy === "no_income"
          ? incomeLine(plan, asking)
          : lookAhead
            ? lookAhead.leftCents < 0
              ? YOUR_MONEY_COPY.neverBelowZero
              : perDayLine(lookAhead.days)
          : plan.limitedBy === "safety"
            ? (protectingLine(plan) ?? perDayLine(plan.daysPerMonth))
            : month
              ? month.leftCents < 0
                ? YOUR_MONEY_COPY.neverBelowZero
                : perDaysLeftLine(month.daysLeft)
              : cushion
                ? PLAN_COPY.paceLessCushion
                : left < 0
                  ? YOUR_MONEY_COPY.neverBelowZero
                  : perDayLine(plan.daysPerMonth),
    },
    notes: planNotes(plan, asking),
  };
}

// When this month's spending money is not what pay now leaves each month:
// pay now's amount, then the difference, labeled by why. None when they match.
function monthChangeRows(plan: SafeToSpendPlan, month: NonNullable<SafeToSpendPlan["rollover"]>): Line[] {
  const eachMonth = Math.max(0, plan.leftMonthlyCents);
  const difference = month.monthSpendingCents - eachMonth;
  if (difference === 0) return [];
  return [
    { label: PLAN_COPY.leftEachMonth, value: moneyAmount(eachMonth), strong: true },
    month.paceFrom !== null
      ? { label: countedFromLine(month.paceFrom), value: signedMoney(difference) }
      : { label: setOnLine(month.paceSetOn ?? `${plan.today.slice(0, 8)}01`), sub: monthKeepsLine(plan.today, month.paceSetOn ?? `${plan.today.slice(0, 8)}01`), value: signedMoney(difference) },
  ];
}

// A titled part of the working (this month, or the cash side): its rows and
// the total under a rule.
function SectionRows({ section, onOpen }: { section: Section; onOpen: () => void }) {
  return (
    <>
      <li className="mt-1 border-t border-white/25 pt-2 pb-1 font-semibold">
        <span>{section.title}</span>
      </li>
      {section.lines.map((line, index) => (
        <li
          key={`${section.title}-${index}-${line.label}`}
          className={cn("flex items-baseline justify-between gap-3", line.strong ? "mt-1 border-t border-white/25 pt-2 pb-1 font-semibold" : "py-1")}
        >
          {line.opens ? (
            // 44px to tap, in the space of a row.
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={onOpen}
              className="-my-2.5 -ml-1 flex min-h-11 min-w-0 items-center gap-1 rounded-sm px-1 font-semibold text-white hover:text-light-blue focus-visible:outline-2 focus-visible:outline-off-white"
            >
              {line.label}
              <ChevronRight aria-hidden="true" width={14} height={14} className="shrink-0" />
            </button>
          ) : (
            <span className="flex min-w-0 flex-col">
              <span>{line.label}</span>
              {line.sub ? <span className={cn(SENSITIVE, "text-[13px] leading-[18px] text-white/75")}>{line.sub}</span> : null}
            </span>
          )}
          <span className={cn(SENSITIVE, "shrink-0 tabular-nums")}>{line.value}</span>
        </li>
      ))}
      <li className="mt-1 flex items-baseline justify-between gap-3 border-t border-white/25 pt-2 pb-1 font-semibold">
        <span className="flex min-w-0 flex-col">
          <span>{section.total.label}</span>
          {section.total.sub ? <span className="text-[13px] leading-[18px] font-normal text-white/75">{section.total.sub}</span> : null}
        </span>
        <span className={cn(SENSITIVE, "shrink-0 tabular-nums")}>{section.total.value}</span>
      </li>
    </>
  );
}

// `bills` and `today` are the answers and the day the sum was worked out
// with, so the bills line can say which bills it is. `openAtZero` false is for
// Your money, Today, whose rows under the hero already show the working open.
// `plan`: safe to spend v2's output, shown in place of the sum when present.
export function HowItAddsUp({
  sum,
  cardCount,
  bills,
  today,
  openAtZero = true,
  plan,
  asking = false,
}: {
  sum: SafeToSpendSum;
  cardCount: number;
  bills: BillAnswer[];
  today: string;
  openAtZero?: boolean;
  plan?: SafeToSpendPlan;
  // A paycheck question is on the same screen (design review, Dec 8).
  asking?: boolean;
}) {
  const id = useId();
  const working = plan ? planWorking(plan, bills, cardCount, asking) : sumWorking(sum, cardCount, bills, today);
  // Open on arrival when the number is $0; the student can still close it.
  const [open, setOpen] = useState(openAtZero && working.daily.cents === 0);
  const lines = working.lines;
  const [spending, setSpending] = useState(false);
  return (
    // Above Home's card link, so a tap here opens the working, not Your money.
    <div className="relative z-10 -mx-1 mt-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-11 items-center gap-1.5 rounded-sm px-1 text-body-s font-semibold text-white hover:text-light-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-off-white"
      >
        {YOUR_MONEY_COPY.howItAddsUp}
        <ChevronDown aria-hidden="true" width={16} height={16} className={cn("motion-safe:transition-transform motion-safe:duration-200", open && "rotate-180")} />
      </button>
      {/* Only drawn open, so the page reads each amount once while closed. */}
      <div id={id} hidden={!open} className="px-1 pb-1 motion-safe:animate-fade-in">
        {open ? (
        <ul aria-label={YOUR_MONEY_COPY.howItAddsUp} className="flex flex-col text-body-s leading-5">
          {/* Two paychecks are both "Pay": the index keeps each row's key apart. */}
          {(working.monthLeads ? [] : lines).map((line, index) => (
            <li key={`${index}-${line.label}`} className="flex items-baseline justify-between gap-3 py-1">
              <span className="flex min-w-0 flex-col">
                <span>{line.label}</span>
                {line.sub ? <span className={cn(SENSITIVE, "text-[13px] leading-[18px] text-white/75")}>{line.sub}</span> : null}
              </span>
              <span className={cn(SENSITIVE, "shrink-0 tabular-nums")}>{line.value}</span>
            </li>
          ))}
          {working.monthLeads ? null : (
            <li className="mt-1 flex items-baseline justify-between gap-3 border-t border-white/25 pt-2 pb-1 font-semibold">
              <span className="min-w-0">{working.total.label}</span>
              <span className={cn(SENSITIVE, "shrink-0 tabular-nums")}>{working.total.value}</span>
            </li>
          )}
          {working.pace ? (
            <li className="flex items-baseline justify-between gap-3 py-1">
              <span className="flex min-w-0 flex-col">
                <span>{PLAN_COPY.pace}</span>
                <span className="text-[13px] leading-[18px] text-white/75">{working.pace.sub}</span>
              </span>
              <span className={cn(SENSITIVE, "shrink-0 tabular-nums")}>
                {moneyAmount(working.pace.cents)}
                {" a day"}
              </span>
            </li>
          ) : null}
          {working.cushion ? (
            <li className="flex items-baseline justify-between gap-3 py-1">
              <span className="flex min-w-0 flex-col">
                <span>{PLAN_COPY.billCushion}</span>
                {working.cushion.sub ? (
                  <span className={cn(SENSITIVE, "text-[13px] leading-[18px] text-white/75")}>
                    {plan ? <WithCushionInfo plan={plan} text={working.cushion.sub} place="how_it_adds_up" /> : working.cushion.sub}
                  </span>
                ) : null}
              </span>
              <span className={cn(SENSITIVE, "shrink-0 tabular-nums")}>
                {minusMoney(working.cushion.cents)}
                {" a day"}
              </span>
            </li>
          ) : null}
          {[working.month, working.lookAhead].map((section) =>
            section ? (
              <SectionRows key={section.title} section={section} onOpen={() => setSpending(true)} />
            ) : null,
          )}
          <li className="flex items-baseline justify-between gap-3 py-1">
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold">{YOUR_MONEY_COPY.safeToSpend}</span>
              <span className="text-[13px] leading-[18px] text-white/75">{working.daily.sub}</span>
            </span>
            <span className={cn(SENSITIVE, "shrink-0 font-semibold text-light-blue tabular-nums")}>
              {moneyAmount(working.daily.cents)}
              {" a day"}
            </span>
          </li>
        </ul>
        ) : null}
        {open && working.notes.length > 0 ? (
          // v2: what the number keeps back or leaves out, at most three lines.
          <ul aria-label={YOUR_MONEY_COPY.aboutNumber} className={cn(SENSITIVE, "mt-1 flex flex-col gap-1 border-t border-white/25 pt-2 pb-1 text-[13px] leading-[18px] text-white/85")}>
            {/* The cushion line has its "i" here too (Ben, Dec 7: education built in). */}
            {working.notes.map((note) => (
              <li key={note}>{plan ? <WithCushionInfo plan={plan} text={note} place="how_it_adds_up" /> : note}</li>
            ))}
          </ul>
        ) : null}
      </div>
      {plan?.rollover ? <SpendingSheet open={spending} month={`${plan.today.slice(0, 7)}-01`} onClose={() => setSpending(false)} /> : null}
    </div>
  );
}
