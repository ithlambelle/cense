// Created with Claude Code (2026-12-08). A coarse topic for a typed question
// Penny had no checked answer for (audit M3: nobody learned which questions
// went unanswered). Worked out in the browser from a few keywords; only the
// code below is ever sent (penny_unanswered_question_asked), never the
// question, a word of it or an amount. It says which checked answers to write
// next, so it only needs to be roughly right.

export const QUESTION_TOPICS = [
  // The student's own numbers in Cense: safe to spend, bills, pay.
  "your_money",
  "credit",
  "banking",
  "saving",
  "budgeting",
  "student_loans",
  "taxes",
  "investing",
  "work_pay",
  "other",
] as const;

export type QuestionTopic = (typeof QUESTION_TOPICS)[number];

// First match wins, so the narrower topics come first.
const KEYWORDS: [Exclude<QuestionTopic, "other">, RegExp][] = [
  ["your_money", /safe[\s-]*to[\s-]*spend|bill cushion|daily amount|my number|your money|\bcense\b|\bthis app\b/],
  ["taxes", /\btax(es)?\b|\birs\b|\bw-?2\b|\b1099\b|\bw-?4\b/],
  ["student_loans", /\bloans?\b|fafsa|financial aid|\bpell\b|scholarship|tuition|\bgrants?\b/],
  ["investing", /\binvest\w*|\bstocks?\b|\bcrypto\w*|\betfs?\b|\broth\b|\bira\b|\b401\s?k\b|index fund/],
  ["credit", /credit|\bapr\b|\bcards?\b|\bscore\b|\binquir\w*/],
  ["banking", /\bbank\w*|checking|debit|overdraft|\batm\b|zelle|venmo|direct deposit|\bcd\b/],
  ["saving", /\bsav(e|es|ing|ings)\b|emergency fund|\binterest\b/],
  ["budgeting", /budget|\bspend\w*|\bbills?\b|\brent\b|grocer\w*|expense\w*|subscription\w*|insurance/],
  ["work_pay", /\bjobs?\b|paycheck|pay ?day|\bpay\b|\bpaid\b|\bsalary\b|\bwages?\b|\bincome\b/],
];

export function questionTopic(question: string): QuestionTopic {
  const text = question.normalize("NFKC").toLowerCase();
  return KEYWORDS.find(([, pattern]) => pattern.test(text))?.[0] ?? "other";
}
