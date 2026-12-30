// Created with Claude Code (2026-11-26). The words of Home's next step card
// (Flow 1 N1, Figma 821:8595): its eyebrow, the "Why this step first" box,
// and each step's title, why
// line and button. Only N1's own step is drawn (as "Find your first card");
// the rest follow its pattern and are proposed to Ben and design. Never
// "first card": it may not be the student's first (Mikhaela, Nov 9; #151).

import { moneyAmount } from "@/lib/money";

export const NEXT_STEP_CARD_COPY = {
  eyebrow: "Your next step",
  whyTitle: "Why this step first",
} as const;

export const NEXT_STEP_COPY = {
  linkBank: {
    title: "Link your bank",
    why: "Your next steps come from your own balances and bills. Cense only reads them.",
    action: "Link your bank",
  },
  checkBudget: {
    title: "Check your budget",
    whyUnread: "Penny reads your pay and bills from your bank. Then you check they look right.",
    read: "Read my bank",
    whyRead: "Penny read your pay and bills from your bank. Make sure they look right.",
    check: "Check what Penny found",
  },
  coverEssentials: {
    title: "Cover the essentials first",
    why: (spentCents: number, incomeCents: number) =>
      `Last month ${moneyAmount(spentCents)} went out and ${moneyAmount(incomeCents)} came in. Rent, bills and food come first.`,
    action: "See your month",
  },
  turnOnAutopay: {
    title: "Turn on autopay",
    // off: the student said so. unknown: they have not said (a card added by hand).
    whyOff: (cardName: string) => `${cardName} has no autopay yet. Paying at least the minimum on time avoids late fees and protects your credit.`,
    whyUnknown: (cardName: string) => `Tell us if ${cardName} has autopay. Paying at least the minimum on time avoids late fees and protects your credit.`,
    action: "Turn on autopay",
  },
  emergencyFund: {
    title: "Start your emergency fund",
    // savingsCents null: no savings account at the linked bank.
    why: (savingsCents: number | null, targetCents: number) =>
      `${savingsCents === null ? "Cense doesn’t see a savings account." : `You have ${moneyAmount(savingsCents)} in savings and similar accounts.`} A first cushion is $1,000, or a month of rent, bills and groceries if that’s more: ${moneyAmount(targetCents)} for you.`,
    action: "Start my emergency fund",
  },
  findCard: {
    // As #151 words the card flow, not N1's "Find your first card".
    title: "Find a card that fits",
    // N1's words (821:8609) without "first".
    why: "We didn’t see a credit card at your bank. A card used lightly and paid in full builds your credit history.",
    // No bank linked, because none can be linked yet (Ben, Dec 4): the same
    // words without the bank.
    whyNoBank: "A card used lightly and paid in full builds your credit history.",
    // N1's button before the quiz; after it, its matches, or why none fits yet.
    takeQuiz: "Take the card quiz",
    seeMatches: "See your matches",
    seeWhy: "See why",
  },
  goals: {
    title: "Your goals",
    noGoal: "Pick something to save for. Cense builds a plan around your bills.",
    planReady: (name: string) => `Your plan for ${name} is ready. Accept it to set money aside each month.`,
    planSet: (name: string) => `Your plan for ${name} is set. Change it anytime.`,
    // Accepted, then the set-aside was changed or cleared somewhere else.
    planChanged: (name: string) => `Your plan for ${name} no longer matches what you set aside.`,
    // Set, and more than a month's pay leaves after the bills. fitsCents 0:
    // the bills alone take the pay. Numbers only, no advice.
    planShort: (name: string, monthlyCents: number, fitsCents: number) =>
      `Your plan for ${name} sets aside ${moneyAmount(monthlyCents)} a month. ${fitsCents > 0 ? `${moneyAmount(fitsCents)} fits after your bills.` : "Your bills already use all your pay."}`,
    pickGoal: "Pick a goal",
    seePlan: "See your plan",
    changeGoal: "Change your goal",
  },
} as const;

// Home before the quiz when the linked bank shows a credit card and none is
// tracked in Cense (audit M4, Dec 8): never invited as if they had no card.
// The quiz fills in what the bank shows (lib/quiz/from-bank.ts).
export const BANK_CARD_COPY = {
  greeting: "We found a credit card at your bank.",
  quizHeading: (questions: string) => `${questions} to see what else fits`,
  quizBody: "We fill in what your bank shows. You just check it.",
  addCard: "Add your card",
} as const;
