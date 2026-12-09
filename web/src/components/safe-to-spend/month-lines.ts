// Created with Claude Code (2026-12-08). A month of safe to spend v2, as
// lines: pay − bills − bills we found − bills every few months − savings goal
// = left each month. How it adds up (Home, Your money) and Your plan both show
// these exact lines, so the plan can never say a different month than Home.
// Ben, Dec 8: the plan showed $135.45 left from last month's actual pay while
// Home showed $95.96 from the pay the planner counts going forward, and left
// out the bills we found. "The month should be looking forward."
//
// Every amount is a field of the planner's output (lib/safe-to-spend/plan.ts),
// never worked out again, except the savings goal: Your plan shows the goal
// it is about to save, so its line and what is left swap the saved set-aside
// for that amount. Once accepted the two are the same, and so are the lines.
// No "use client": the plan page builds them on the server.
import { minusMoney, signedMoney } from "@/components/safe-to-spend/parts";
import { YOUR_MONEY_COPY } from "@/lib/budget/copy";
import { moneyAmount } from "@/lib/money";
import type { BillAnswer } from "@/lib/safe-to-spend/compute";
import { BILL_COPY, foundBillsLine, incomeLine, longBillsLine, PLAN_COPY, streamLine, typedNeedsLine } from "@/lib/safe-to-spend/copy";
import type { SafeToSpendPlan } from "@/lib/safe-to-spend/plan";

export type MonthLine = { label: string; sub?: string | null; value: string };
export type MonthLines = { lines: MonthLine[]; total: MonthLine; leftCents: number };

// $0 is never "−$0".
export const minus = (cents: number) => (cents === 0 ? moneyAmount(0) : minusMoney(cents));

// The bills the student pays, by name: "Rent, phone and groceries".
export function paidBillsLine(bills: BillAnswer[]): string | null {
  const names = bills
    .filter((answer) => (answer.coveredBy === "me" || answer.coveredBy === "split") && (answer.monthlyCents ?? 0) > 0)
    .map((answer, index) => (index === 0 ? BILL_COPY[answer.bill].label : BILL_COPY[answer.bill].label.toLowerCase()));
  if (names.length === 0) return null;
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// With no paycheck found, pay is $0 (Ben, Dec 4): cash is never spread. With
// no paycheck on a schedule, the least the student is sure to make (Dec 7).
// Income typed on This month is the income counted, and need lines typed there
// show as the change they make to the bills (Dec 8, option 2, #201).
// `savingsMonthlyCents`: the savings goal to show; left out, the saved one.
export function planMonthLines(
  plan: SafeToSpendPlan,
  bills: BillAnswer[],
  asking: boolean,
  savingsMonthlyCents: number = plan.savingsMonthlyCents,
): MonthLines {
  const leftCents = plan.leftMonthlyCents + plan.savingsMonthlyCents - savingsMonthlyCents;
  const pay: MonthLine[] =
    plan.typedIncomeMonthlyCents !== null
      ? [{ label: PLAN_COPY.pay, sub: PLAN_COPY.typedOnThisMonth, value: moneyAmount(plan.typedIncomeMonthlyCents) }]
      : plan.streams.length > 0
      ? plan.streams.map((stream) => ({ label: stream.familySupport ? PLAN_COPY.family : PLAN_COPY.pay, sub: streamLine(stream), value: moneyAmount(stream.monthlyCents) }))
      : plan.leastMonthlyCents !== null
        ? [{ label: PLAN_COPY.pay, sub: PLAN_COPY.leastPay, value: moneyAmount(plan.leastMonthlyCents) }]
        : [{ label: PLAN_COPY.pay, sub: incomeLine(plan, asking), value: moneyAmount(0) }];
  const found: MonthLine[] = plan.foundBills.length > 0 ? [{ label: PLAN_COPY.foundBills, sub: foundBillsLine(plan), value: minus(plan.foundBillsMonthlyCents) }] : [];
  // Bills every 3, 6 or 12 months, by name, at their share of a month (Dec 7).
  const long: MonthLine[] = plan.longBills.length > 0 ? [{ label: PLAN_COPY.longBills, sub: longBillsLine(plan), value: minus(plan.longBillsMonthlyCents) }] : [];
  const typedNeeds: MonthLine[] =
    plan.typedNeeds && plan.typedNeeds.adjustCents !== 0
      ? [{ label: PLAN_COPY.typedNeeds, sub: typedNeedsLine(plan.typedNeeds.lines), value: signedMoney(-plan.typedNeeds.adjustCents) }]
      : [];
  return {
    lines: [
      ...pay,
      { label: PLAN_COPY.billsEachMonth, sub: paidBillsLine(bills), value: minus(plan.billsMonthlyCents) },
      ...found,
      ...long,
      ...typedNeeds,
      { label: YOUR_MONEY_COPY.setAside, value: minus(savingsMonthlyCents) },
    ],
    total: { label: PLAN_COPY.leftEachMonth, value: signedMoney(leftCents) },
    leftCents,
  };
}
