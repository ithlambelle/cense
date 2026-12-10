// Created with Claude Code (2026-11-13). The words of Your money (US-12,
// Figma 709:1520, 709:1769, 709:1865). Kept short: read on a phone, and never
// telling a student what to do.
import { moneyAmount } from "@/lib/money";

export const YOUR_MONEY_COPY = {
  title: "Your money",
  tabs: { today: "Today", month: "This month" },
  // Today (709:1520)
  todayLabel: "Safe to spend today:",
  fromBank: "From your bank",
  fromYou: "From you",
  // The counted accounts: says what the money is for without inviting
  // spending, and is not tied to checking (Ben, Dec 4: his own is a
  // high-yield cash account).
  cash: "Everyday cash",
  cards: "Card balances",
  // One card: say which, so a student with cards Cense cannot see is not
  // left guessing (persona walk, Nov 25).
  card: "Card balance",
  // The set-aside from the safe-to-spend answers, on both tabs (Ben, Nov 14).
  setAside: "Savings goal",
  // How it adds up (Ben, Dec 4: "no trust" in a $0 with no working shown).
  // One tap from the number wherever it shows; the same words as the rows.
  howItAddsUp: "How it adds up",
  billsDue: "Bills due in 30 days",
  leftFor30: "Left for 30 days",
  safeToSpend: "Safe to spend",
  perDayLine: "Left ÷ 30 days",
  neverBelowZero: "Never below $0",
  // Safe to spend v2's notes under How it adds up.
  aboutNumber: "About this number",
  // This month: the payments behind a line, behind a tap (D44).
  fromBankTotal: "From your bank",
  noTransactions: "No transactions this month",
  tryAgain: "Try again",
  // Under the savings goal: the way to the goal it is for (Pick a goal).
  setGoal: "Set a goal",
  changeGoal: "Change goal",
  // This month (709:1769, 709:1865)
  leftLabel: "Left over each month:",
  shortLabel: "Short each month by:",
  leftLine: "After needs, wants and saving",
  fixedOverIncome: "Needs and fixed wants are more than income",
  needs: "Needs",
  wants: "Wants",
  saving: "Saving",
  youTyped: "You typed",
  // Not drawn: no transactions synced yet
  noBankData: "No transactions from your bank yet",
  notYet: "Not yet",
  invalidAmount: "Use an amount like 25 or 25.50.",
} as const;

// "Bank numbers are from October." under This month's lines, and why Today's
// daily number is not this one spread out: it starts from the bank balance.
// Safe to spend v2 starts from pay, not from checking (Dec 8 audit: the old
// sentence was false with v2 on), so it says that instead, and that numbers
// typed on This month count too (#201).
export function bankMonthLine(monthName: string, fromPay = false): string {
  if (fromPay) return `Bank numbers are from ${monthName}. Safe to spend counts your pay ahead and the numbers you type here.`;
  return `Bank numbers are from ${monthName}. Safe to spend starts from what’s in checking today.`;
}

// This month's hero with safe to spend v2 on. Today also says "Left each
// month", worked out from pay ahead, so this one names the month its bank
// numbers are from (Dec 8 audit: the same page showed two different "each
// month" amounts).
// This month's hero when safe to spend has this month's rows (Ben, Dec 9:
// This month looks forward): "Still to spend in December:".
export function stillToSpendLabel(monthName: string): string {
  return `Still to spend in ${monthName}:`;
}

// Under it: "23 days left" and, when a payday is on the schedule, "Next pay Dec 11".
export function daysLeftLine(days: number): string {
  return `${days} ${days === 1 ? "day" : "days"} left`;
}

export function monthLeftLabel(monthName: string, short: boolean): string {
  return short ? `Short in ${monthName} by:` : `Left over in ${monthName}:`;
}

// Under a This month line with bills from the safe-to-spend answers that the
// bank did not show: "Includes phone from your answers".
export function fromAnswersLine(labels: string[]): string {
  const words = labels.map((label) => label.toLowerCase());
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  return `Includes ${list} from your answers`;
}

// Under the one card's balance on Today: "Plaid Credit Card ending in 3333".
export function cardNameLine(name: string, mask: string | null): string {
  return mask ? `${name} ending in ${mask}` : name;
}

// Under the card balances on Today when there is more than one card.
export function cardsTotalLine(count: number): string {
  return `Total of ${count} cards`;
}

// The small undo next to a typed line's amount, as a screen reader says it.
export function bankNumberLabel(label: string): string {
  return `Use the bank's number for ${label}`;
}

// Income with nothing seen in the month.
export function noIncomeLine(monthName: string): string {
  return `None seen in ${monthName}`;
}

// "the 15th"
export function ordinalDay(day: number): string {
  const tens = day % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : day % 10 === 1 ? "st" : day % 10 === 2 ? "nd" : day % 10 === 3 ? "rd" : "th";
  return `the ${day}${suffix}`;
}

// The title of the payments behind a line: "Income in November".
export function lineMonthTitle(label: string, monthName: string): string {
  return `${label} in ${monthName}`;
}

// The quiet line under the list when the line's number is not the bank's
// alone: the student typed their own, or bills from their answers are added
// ("Plus $40 for phone from your answers.", so $650 + $40 makes the $690).
export function lineNumberNote(line: { typed: boolean; amountCents: number }, extras: { label: string; amountCents: number }[]): string | null {
  if (line.typed) return `You typed ${moneyAmount(line.amountCents)} for this line.`;
  if (extras.length === 0) return null;
  const words = extras.map((extra) => extra.label.toLowerCase());
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  const total = extras.reduce((sum, extra) => sum + extra.amountCents, 0);
  return `Plus ${moneyAmount(total)} for ${list} from your answers.`;
}
