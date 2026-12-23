// Created with Claude Code (2026-12-23). The words of the spending list
// behind "Spent so far", where a student says what wasn't really spending.
import { moneyAmount } from "@/lib/money";

export const SPENDING_COPY = {
  intro: "Paid back, or not really spending? Tap it.",
  safeToSpend: "Safe to spend today",
  spentSoFar: "Spent so far",
  total: "Total",
  notCounted: "Not counted",
  undo: "Undo",
  back: "Back to the list",
  paidBack: "Did someone pay you back?",
  amountLabel: "How much came back?",
  amountLabelOther: "Or type what came back",
  amountHint: "For cash, or a deposit that isn’t here",
  more: "Show more",
  refunded: "Refunded",
  restIsBill: "the rest is a bill",
  refundsOver: "Refunds from before",
  notSpending: "Not spending at all",
  notSpendingSub: "Like moving your own money",
  none: "No spending yet this month",
  bills: "Bills you told us about aren’t here. Money for them is already kept.",
  tryAgain: "Try again",
  open: "Not all spending? Fix it",
} as const;

export const spentInTitle = (monthName: string) => `Spent in ${monthName}`;
export const leaveOut = (cents: number) => (cents > 0 ? `Leave out ${moneyAmount(cents)}` : "Leave it out");
export const leftOutLine = (cents: number) => `${moneyAmount(cents)} left out`;
export const leftOutStatus = (cents: number) => `Left out ${moneyAmount(cents)}.`;
export const overLine = (cents: number) => `Over by ${moneyAmount(cents)} this month`;
export const countsAgain = (name: string) => `${name} counts again.`;
export const undoLabel = (name: string, cents: number) => `Undo, count ${name} ${moneyAmount(cents)} again`;
export const invalidPart = (cents: number) => `Type an amount up to ${moneyAmount(cents)}.`;
