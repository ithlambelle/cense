// Created with Claude Code (2026-12-08). Penny explains safe to spend (audit
// M3): "Why is my safe to spend $0?" got "I don't have a checked answer for
// that yet" on staging, and Abhi hit the same wall in his Nov 22 interview.
//
// A question about the number is matched here, on the server, before any
// model call, and answered from the student's own plan with the same words
// Home and Your money use (lib/safe-to-spend/copy.ts): nothing is worked out
// again, so Penny can never disagree with the screen. When the plan cannot be
// read (no bank linked, questions not answered, a failed read), the answer is
// how the number works in general. Both are fixed text, never the model's.
//
// Copy rules: plain words, at most three short points, how the number works
// and never what to do with the money.

import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import { moneyAmount } from "@/lib/money";
import { yourMoneyPath } from "@/lib/routes";
import { cushionLine, PLAN_COPY, planHeadline, shortDate } from "@/lib/safe-to-spend/copy";
import type { SafeToSpendPlan } from "@/lib/safe-to-spend/plan";

// The two explained answers, for the reply and for penny_question_asked's
// answer_id: from the student's own numbers, or how it works in general.
export const EXPLAINED_IDS = ["safe-to-spend", "safe-to-spend-general"] as const;
export type ExplainedId = (typeof EXPLAINED_IDS)[number];

export type ExplainedReply = {
  kind: "explained";
  id: ExplainedId;
  text: string;
  points: string[];
  link: { href: string; label: string } | null;
};

export const SAFE_TO_SPEND_PENNY_COPY = {
  what: "Safe to spend is what’s left for each day after bills and savings.",
  general: [
    "It starts from your pay, minus bills and your savings goal, spread over the month.",
    "It’s lower when a bill is due before payday, or a bill cushion is being built.",
    "It’s $0 when no paycheck is found, or this month’s spending money is used up.",
  ],
  noIncome: "Until pay is counted, it stays at $0.",
  howItAddsUp: "See how it adds up",
  openYourMoney: "Open Your money",
} as const;

// "safe to spend", "safe-to-spend", "safetospend", but not "is it safe to
// spend", "how much is safe to spend" or "safe to spend on rent": those ask
// whether spending is wise, which is the model's to answer (or decline).
const SAFE_TO_SPEND = /(?<!\b(?:it|much|amount)\s+(?:is\s+)?)\bsafe[\s-]*to[\s-]*spend\b(?!\s+(?:on|for|at|with|when|if|before|after|money|my|your|it|this|that)\b)/;
// "my number", "my daily amount", "today's number".
const MY_NUMBER = /\b(?:my|daily|today'?s)\s+(?:daily\s+)?(?:number|amount)\b/;
// "why is it so low": "it" counts only in a short question with no other
// money word it could mean.
const IT = /\b(?:it|this|that)\b/;
const OTHER_THING = /\b(?:credit|score|limit|utili[sz]ation|interest|apr|rate|loans?|fafsa|aid|savings|checking|account|fee|payment|bill|rent|tax|taxes|refund)\b/;
const MAX_IT_WORDS = 8;

const WHY = /\b(?:why|how come|whys)\b/;
const WHAT_HOW = /\bwhat'?s\b|\b(?:what|how)\b.*\b(?:is|are|does|do|mean|means|work|works|calculated|calculate|worked out|figured|decided|counted|come from|comes from|add up|adds up|made)\b/;
const EXPLAIN = /\b(?:explain|meaning)\b/;
const LOW = /\$\s?0(?![\d.,]*[1-9])|\b(?:zero|nothing|low|lower|less|(?:go|goes|went|gone|going)\s+down|dropp?(?:ed|s)?|decreas\w*|shrunk)\b/;
// Asking what to do, or how to raise it: the model's to answer or decline.
const NOT_EXPLAINING = /\b(?:should|shall|afford|buy|purchase|invest\w*|recommend\w*|worth|ok to|okay to|allowed to|raise|increase|higher|boost|improve|fix|spend it|use it)\b/;

function normalize(question: string): string {
  return question.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
}

// A typed question asking why safe to spend is what it is, or what it is:
// "Why is my safe to spend $0?", "why did my number go down", "why is it so
// low", "what is safe to spend". Checked after the crisis check.
export function asksAboutSafeToSpend(question: string): boolean {
  const text = normalize(question);
  if (NOT_EXPLAINING.test(text)) return false;
  if (SAFE_TO_SPEND.test(text) || MY_NUMBER.test(text)) return WHY.test(text) || WHAT_HOW.test(text) || EXPLAIN.test(text) || LOW.test(text);
  const short = text.split(" ").length <= MAX_IT_WORDS;
  return short && IT.test(text) && !OTHER_THING.test(text) && LOW.test(text);
}

const unique = (lines: (string | null)[]) => [...new Set(lines.filter((line): line is string => line !== null && line.length > 0))];

function list(parts: string[]): string {
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

// What is held back for the number, in amounts, from the part of the plan
// that sets it: the look-ahead's bills and set-aside until its tightest day,
// or what this month's spending money has spent. Null when neither is.
function heldLine(plan: SafeToSpendPlan): string | null {
  const ahead = plan.limitedBy === "safety" ? plan.lookAhead : null;
  if (ahead) {
    const parts = [
      ...(ahead.billsCents > 0 ? [`${moneyAmount(ahead.billsCents)} in bills due`] : []),
      ...(plan.cardCents > 0 ? [`${moneyAmount(plan.cardCents)} on cards`] : []),
      ...(ahead.setAsideCents > 0 ? [`${moneyAmount(ahead.setAsideCents)} set aside`] : []),
    ];
    return parts.length > 0 ? `Kept back through ${shortDate(ahead.through)}: ${list(parts)}` : null;
  }
  const month = plan.limitedBy === "pace" ? plan.rollover : null;
  if (month) return `${PLAN_COPY.spentSoFar} this month: ${moneyAmount(month.spentCents)} of ${moneyAmount(month.monthSpendingCents)}`;
  return null;
}

// "December", from a calendar date.
function monthName(date: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

// The soonest paycheck on a schedule, or null with none.
function nextPayday(plan: SafeToSpendPlan): string | null {
  return plan.streams.map((stream) => stream.nextPayday).sort()[0] ?? null;
}

// Why the number is what it is, at most three points: the line under it on
// Home, then what is held back, then when pay comes, the bill cushion and
// the savings goal, each said once.
export function planPoints(plan: SafeToSpendPlan): string[] {
  const headline = planHeadline(plan);
  // "From your pay" says where the number comes from, not what it is. The
  // point says it the way How it adds up does (Ben, Dec 9: one chain, no
  // daily rate in between): what is still to spend this month and for how
  // many days, or the spending money each month when this month was not read.
  const month = plan.rollover;
  const lead =
    headline !== PLAN_COPY.fromPay || plan.paceDailyCents === null
      ? headline
      : month
        ? `Still to spend in ${monthName(plan.today)}: ${moneyAmount(Math.max(0, month.leftCents))} for ${month.daysLeft} ${month.daysLeft === 1 ? "day" : "days"}`
        : `${PLAN_COPY.leftEachMonth}: ${moneyAmount(Math.max(0, plan.leftMonthlyCents))}`;
  const next = nextPayday(plan);
  return unique([
    lead,
    plan.limitedBy === "no_income" ? SAFE_TO_SPEND_PENNY_COPY.noIncome : heldLine(plan),
    // A payday the line above already names is not said twice.
    next && !lead.includes(shortDate(next)) ? `Next pay: ${shortDate(next)}` : null,
    cushionLine(plan),
    plan.savingsMonthlyCents > 0 ? `Savings goal: ${moneyAmount(plan.savingsMonthlyCents)} a month` : null,
  ]).slice(0, 3);
}

// Today's model (no plan): its three parts, as How it adds up names them.
function sumPoints(data: SafeToSpend): string[] {
  const cash = data.cashCents < 0 ? `−${moneyAmount(-data.cashCents)}` : moneyAmount(data.cashCents);
  const kept = [
    ...(data.cardCents > 0 ? [`${moneyAmount(data.cardCents)} on cards`] : []),
    ...(data.setAsideCents > 0 ? [`${moneyAmount(data.setAsideCents)} savings goal`] : []),
  ];
  return unique([
    `Everyday cash: ${cash}`,
    `Bills due in 30 days: ${moneyAmount(data.billsCents)}`,
    kept.length > 0 ? `Also kept back: ${list(kept)}` : null,
  ]);
}

// The student's own answer, from what GET /safe-to-spend returns.
export function yourSafeToSpend(data: SafeToSpend): ExplainedReply {
  const daily = data.plan ? data.plan.dailyCents : data.dailyCents;
  return {
    kind: "explained",
    id: "safe-to-spend",
    text: `${SAFE_TO_SPEND_PENNY_COPY.what} Yours today is ${moneyAmount(daily)}.`,
    points: data.plan ? planPoints(data.plan) : sumPoints(data),
    link: { href: yourMoneyPath(), label: SAFE_TO_SPEND_PENNY_COPY.howItAddsUp },
  };
}

// How it works, when the student's numbers cannot be read. `linkable`:
// Your money exists here (Plaid is set up), so it is one tap away.
export function generalSafeToSpend(linkable: boolean): ExplainedReply {
  return {
    kind: "explained",
    id: "safe-to-spend-general",
    text: SAFE_TO_SPEND_PENNY_COPY.what,
    points: [...SAFE_TO_SPEND_PENNY_COPY.general],
    link: linkable ? { href: yourMoneyPath(), label: SAFE_TO_SPEND_PENNY_COPY.openYourMoney } : null,
  };
}
