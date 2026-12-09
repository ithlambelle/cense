// Created with Claude Code (2026-11-26). Home's one next step (Demo Day step
// 9, Gap Plan "The priority rules"): the first rule, in order, whose trigger
// holds, from plain inputs read on the server. Pure, so every row and the
// order are table-tested (next-step.test.ts).
//
// The order follows the r/personalfinance US flowchart, credited on the card.
// Shipped rows (Ben, Nov 26): 1 Link your bank, 2 Check your budget, 3 Cover
// the essentials, 3b a goal that does not fit (Ben, Dec 9; shown as Your
// goals), 4 Turn on autopay, 5 Start your emergency fund, 7 Find a card that
// fits, 9 Your goals. Emergency fund comes before a card (Ben,
// Nov 21). Rows 6 (Pay down your card, APR 10% or more) and 8 (Grow your
// emergency fund, under 3 months of essentials) are behind the cut line: each
// is one more entry in RULES, in its place, with its id in NEXT_STEP_IDS.

import type { Application } from "@/lib/api/application";
import type { Budget } from "@/lib/api/budget";
import type { Goal } from "@/lib/api/goals";
import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import { EMERGENCY_FLOOR_CENTS, essentialsCents, type GoalPreset } from "@/lib/goals/presets";
import { autopayStepsPath, quizPath, ROUTES, startGoalPath, yourMoneyPath } from "@/lib/routes";

import { NEXT_STEP_COPY } from "./copy";

export const NEXT_STEP_IDS = [
  "link_bank",
  "check_budget",
  "cover_essentials",
  "turn_on_autopay",
  "start_emergency_fund",
  "find_a_card",
  "your_goals",
] as const;
export type NextStepId = (typeof NEXT_STEP_IDS)[number];

export type NextStep = { id: NextStepId; title: string; why: string; action: { label: string; href: string } };

export type NextStepInputs = {
  // The linked bank, or null when none is linked.
  bank: {
    // Penny has read the bank and the setup answers are saved.
    answered: boolean;
    // The student tapped Looks right on last month (profiles.budget_checked_at).
    budgetChecked: boolean;
    // Last full month from the bank: money in and money out (needs and wants,
    // the student's own numbers where they typed one). Null unless the bank's
    // history covers that whole month (a thin read is never judged).
    lastMonth: { incomeCents: number; spentCents: number } | null;
    // One month of rent, bills and groceries (essentialsCents in goals/presets).
    essentialsCents: number;
    // The linked savings and similar accounts (money market, CD, HSA: the
    // kind is all that is stored) added up; null when the bank shows none.
    savingsCents: number | null;
    // The bank shows a credit card.
    hasCardAccount: boolean;
  } | null;
  // The student may link a bank now. False in production for a student
  // outside the bank pilot or with no room left (lib/plaid/pilot.ts): with no
  // bank, the rules skip every step that needs one (Ben, Dec 4).
  canLink: boolean;
  // The student's approved tracked cards, most recently changed first, except
  // the one Home leads with (its own star already asks for autopay). autopay
  // "unknown": the student has not said (a card added by hand starts so).
  approvedCards: { applicationId: string; name: string; autopay: "on" | "off" | "unknown" }[];
  // Any tracked card: approved (the one Home leads with included), waiting
  // on the issuer, or turned down (another hard check right after a denial is
  // not the next step).
  cardTracked: boolean;
  // Where the card quiz stands: not finished, a match, or no card fits.
  quiz: "unfinished" | "match" | "no_card";
  // The student's one goal, or null.
  goal: {
    preset: GoalPreset;
    name: string;
    // Accept plan has set money aside for it. It stays so through an edit,
    // until the edit is accepted or the goal is cleared.
    accepted: boolean;
    // Where the plan stands, judged as Your plan judges it (your-plan.tsx):
    // ready: saved or edited, and not accepted as it is now. set: the
    // set-aside is the amount this plan wrote. changed: accepted as it is,
    // but the set-aside is another amount now.
    plan: "ready" | "set" | "changed";
    // The plan is set and a month's pay does not cover the bills and it
    // (safe to spend's own month, pay found): what it sets aside a month and
    // how much of that fits after the bills, never below 0. Null otherwise.
    short: { monthlyCents: number; fitsCents: number } | null;
  } | null;
};

// The first cushion: $1,000 or one month of essentials, whichever is more,
// the same amount Pick a goal suggests for an emergency fund.
export function emergencyTargetCents(essentialsCents: number): number {
  return Math.max(EMERGENCY_FLOOR_CENTS, essentialsCents);
}

type Rule = (inputs: NextStepInputs) => NextStep | null;

const step = (id: NextStepId, title: string, why: string, label: string, href: string): NextStep => ({ id, title, why, action: { label, href } });

// In order. The first that answers is Home's next step.
const RULES: readonly Rule[] = [
  // 1. No bank linked, and the student may link one.
  ({ bank, canLink }) => (bank || !canLink ? null : step("link_bank", NEXT_STEP_COPY.linkBank.title, NEXT_STEP_COPY.linkBank.why, NEXT_STEP_COPY.linkBank.action, ROUTES.safeToSpendConnect)),
  // 2. The bank is not read yet, or what Penny found is not confirmed. The
  // reading screen reads it and ends on Looks right (with last month only
  // when the bank's history covers it, so the words never promise it).
  ({ bank }) => {
    if (!bank || (bank.answered && bank.budgetChecked)) return null;
    const copy = NEXT_STEP_COPY.checkBudget;
    return bank.answered
      ? step("check_budget", copy.title, copy.whyRead, copy.check, ROUTES.safeToSpendReading)
      : step("check_budget", copy.title, copy.whyUnread, copy.read, ROUTES.safeToSpendReading);
  },
  // 3. More went out than came in last month (a whole month only).
  ({ bank }) => {
    const month = bank?.lastMonth;
    if (!month || month.spentCents <= month.incomeCents) return null;
    const copy = NEXT_STEP_COPY.coverEssentials;
    return step("cover_essentials", copy.title, copy.why(month.spentCents, month.incomeCents), copy.action, yourMoneyPath("month"));
  },
  // 3b. The goal's plan is set but more than the month leaves, so safe to
  // spend is $0 a day. It comes before every later step (Ben, Dec 9): a $0
  // day is the most urgent thing on Home, and a student with no card would
  // otherwise see "Find a card that fits" and never learn why. Shown under
  // Your goals, its own step id unchanged.
  ({ goal }) => (goal?.short ? shortGoalStep(goal.name, goal.short) : null),
  // 4. An approved card without autopay (any autopay pays at least the
  // minimum). The most recently changed one first. Said as missing only when
  // the student said it is off; unknown is asked.
  ({ approvedCards }) => {
    const card = approvedCards.find((entry) => entry.autopay !== "on");
    if (!card) return null;
    const copy = NEXT_STEP_COPY.turnOnAutopay;
    const why = card.autopay === "off" ? copy.whyOff(card.name) : copy.whyUnknown(card.name);
    return step("turn_on_autopay", copy.title, why, copy.action, autopayStepsPath(card.applicationId));
  },
  // 5. Savings under the first cushion, and no emergency fund goal started.
  // A plan the student accepted for another goal stands: Home does not push
  // them to replace it (Gap Plan: show, don't prescribe). A goal only saved
  // still gets the cushion first; Pick a goal says it replaces that goal.
  ({ bank, goal }) => {
    if (!bank || goal?.preset === "emergency_fund" || goal?.accepted) return null;
    const target = emergencyTargetCents(bank.essentialsCents);
    if ((bank.savingsCents ?? 0) >= target) return null;
    const copy = NEXT_STEP_COPY.emergencyFund;
    return step("start_emergency_fund", copy.title, copy.why(bank.savingsCents, target), copy.action, startGoalPath("emergency_fund"));
  },
  // 6. Pay down your card: cut for the demo.
  // 7. No credit card: none at the bank, none tracked. The button follows
  // the quiz: take it, see its matches, or see why none fits yet. With no
  // bank (reached only when none can be linked: rule 1 answers otherwise)
  // there is no bank to look at, so only tracked cards count and the why
  // line says nothing about a bank.
  ({ bank, cardTracked, quiz }) => {
    if (bank?.hasCardAccount || cardTracked) return null;
    const copy = NEXT_STEP_COPY.findCard;
    const why = bank ? copy.why : copy.whyNoBank;
    if (quiz === "unfinished") return step("find_a_card", copy.title, why, copy.takeQuiz, quizPath());
    return step("find_a_card", copy.title, why, quiz === "match" ? copy.seeMatches : copy.seeWhy, ROUTES.results);
  },
  // 8. Grow your emergency fund: cut for the demo.
];

// A plan that is set but more than the month leaves says so with the
// student's numbers and opens Pick a goal, where the amount changes: Home
// never says "is set" under a $0 day with no word on why (walk, Dec 8). The
// numbers are shown, the choice is theirs (Gap Plan: show, don't prescribe).
function shortGoalStep(name: string, short: { monthlyCents: number; fitsCents: number }): NextStep {
  const copy = NEXT_STEP_COPY.goals;
  return step("your_goals", copy.title, copy.planShort(name, short.monthlyCents, short.fitsCents), copy.changeGoal, ROUTES.startGoal);
}

// 9. Otherwise, the student's goal: Your plan for the one they have, or Pick
// a goal. (A plan that does not fit was answered earlier, by rule 3b.)
function goalsStep({ goal }: NextStepInputs): NextStep {
  const copy = NEXT_STEP_COPY.goals;
  if (!goal) return step("your_goals", copy.title, copy.noGoal, copy.pickGoal, ROUTES.startGoal);
  if (goal.short) return shortGoalStep(goal.name, goal.short);
  const why = goal.plan === "set" ? copy.planSet(goal.name) : goal.plan === "changed" ? copy.planChanged(goal.name) : copy.planReady(goal.name);
  return step("your_goals", copy.title, why, copy.seePlan, ROUTES.startPlan);
}

// Always exactly one step for a student who may link a bank. One who cannot
// yet, with no bank, can have none: Pick a goal and Your plan both start from
// the bank, so rule 9 needs one too, and Home then leaves the card out.
export function nextStep(inputs: NextStepInputs & { canLink: true }): NextStep;
export function nextStep(inputs: NextStepInputs): NextStep | null;
export function nextStep(inputs: NextStepInputs): NextStep | null {
  for (const rule of RULES) {
    const found = rule(inputs);
    if (found) return found;
  }
  return inputs.bank ? goalsStep(inputs) : null;
}

// The rules' inputs from what Home reads: the bank link (null: none), whether
// the student may link one, whether last month was confirmed, last month's
// budget only when the bank's history covers it whole (null otherwise), every
// tracked card (most recently changed first), the approved cards' names and
// autopay as Coming up reads them, the card Home leads with, where the quiz
// stands, and the goal.
export function nextStepInputs({
  safeToSpend,
  canLink,
  budgetChecked,
  lastMonth,
  applications,
  approvedCards,
  leadingCardId,
  quiz,
  goal,
}: {
  safeToSpend: SafeToSpend | null;
  canLink: boolean;
  budgetChecked: boolean;
  lastMonth: Budget | null;
  applications: Application[];
  approvedCards: { applicationId: string; name: string; autopayStatus: string }[];
  // The approved card Home leads with, whose star carries its autopay; null when none.
  leadingCardId: string | null;
  quiz: NextStepInputs["quiz"];
  goal: Goal | null;
}): NextStepInputs {
  // Savings: what the account is, never whether it counts in safe to spend.
  // Kind other is every everyday-bank account that is not for spending
  // (Plaid's savings, money market, CD, HSA; accountKind in
  // lib/safe-to-spend/compute.ts), and rows read before Dec 4 have it too.
  // Ticking a savings account does not stop it being savings, and unticking
  // checking does not make it savings.
  const savings = safeToSpend?.accounts.filter((account) => account.kind === "other") ?? [];
  const spent = lastMonth ? [...lastMonth.needs, ...lastMonth.wants].reduce((sum, line) => sum + line.amountCents, 0) : 0;
  return {
    bank: safeToSpend && {
      answered: safeToSpend.answered,
      budgetChecked,
      lastMonth: lastMonth?.hasBankData ? { incomeCents: lastMonth.income.amountCents, spentCents: spent } : null,
      essentialsCents: essentialsCents(safeToSpend.bills),
      savingsCents: savings.length > 0 ? savings.reduce((sum, account) => sum + account.balanceCents, 0) : null,
      hasCardAccount: safeToSpend.accounts.some((account) => account.kind === "card"),
    },
    canLink,
    approvedCards: applications.flatMap((application) => {
      if (application.status !== "approved" || application.id === leadingCardId) return [];
      const card = approvedCards.find((entry) => entry.applicationId === application.id);
      if (!card) return [];
      const autopay = card.autopayStatus === "on" || card.autopayStatus === "off" ? card.autopayStatus : "unknown";
      return [{ applicationId: card.applicationId, name: card.name, autopay }];
    }),
    cardTracked: applications.length > 0,
    quiz,
    goal: goal && goalInput(goal, safeToSpend),
  };
}

// The goal as the rules read it. The plan is set only while the set-aside is
// still the amount it wrote, the rule Your plan uses before it says "This
// plan is set" (your-plan.tsx): accepted once is not enough, since the
// student can change or clear the set-aside afterwards.
function goalInput(goal: Goal, safeToSpend: SafeToSpend | null): NonNullable<NextStepInputs["goal"]> {
  const acceptedAsIs = goal.acceptedMonthlyCents === goal.monthlyCents;
  const plan = !acceptedAsIs ? "ready" : safeToSpend?.setAsideCents === goal.monthlyCents ? "set" : "changed";
  // Short: read from safe to spend v2's month, never worked out again here.
  // leftMonthlyCents is pay less every bill and the set-aside, so the
  // set-aside plus it is what fits. With no pay found there is nothing to
  // judge the goal against, and Home says that in its own words.
  const month = safeToSpend?.plan;
  const short =
    plan === "set" && month && month.incomeFound && month.savingsMonthlyCents > 0 && month.leftMonthlyCents < 0
      ? { monthlyCents: month.savingsMonthlyCents, fitsCents: Math.max(0, month.savingsMonthlyCents + month.leftMonthlyCents) }
      : null;
  return { preset: goal.preset, name: goal.name, accepted: goal.acceptedMonthlyCents !== null, plan, short };
}
