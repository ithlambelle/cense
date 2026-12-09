// Created with Claude Code (2026-12-09). What the payment reminder screen
// does with a card's days as its bank gives them (US-15 part 2, Figma N2
// 821:8640). In a usability session (Nov 22) a student did not know his
// statement or due day and could not go on, although his linked bank knew
// both. Pure and safe for the browser, so each rule is table-tested
// (bank-card-details.test.ts). The bank's answer is read on the server when
// the screen opens (lib/plaid/liabilities.ts) and is never stored: only what
// the student saves is.

import { parseDay } from "@/lib/api-client/reminder-setup";
import { moneyAmount } from "@/lib/money";

// The linked bank's answer for the one card. Each part is null when the bank
// did not give it. creditLimitCents is always null while the limit is off
// (BANK_CREDIT_LIMIT in lib/plaid/liabilities.ts).
export type BankCardDetails = {
  statementClosingDay: number | null;
  paymentDueDay: number | null;
  creditLimitCents: number | null;
};

type Days = { statementClosingDay: number | null; paymentDueDay: number | null };

// What a day field opens on: the student's saved day, else the bank's, else
// empty. A saved day is never replaced.
export function startingDay(saved: number | null, bank: number | null): string {
  const day = saved ?? bank;
  return day === null ? "" : String(day);
}

// Under a day field once it holds a day: N2's words. Saying "each month"
// shows it is a day of the month, not a date (a student typing 11 for
// November reads "Day 11 each month").
export function dayLine(day: number, fromBank: boolean): string {
  return fromBank ? `Day ${day} each month, from your bank` : `Day ${day} each month`;
}

// How a day field stands against the bank's day: "match" when it holds it
// (said as "from your bank"), "offer" when the bank has a different day the
// student can take with one tap, null when the bank gave none.
export function bankDayNote(value: string, bank: number | null): "match" | "offer" | null {
  if (bank === null) return null;
  return parseDay(value) === bank ? "match" : "offer";
}

// The bank's limit for the check screen: shown when the card has no limit
// saved or the same one. A different saved limit is the student's and stays.
export function bankLimitToShow(savedCents: number | null, bankCents: number | null): number | null {
  if (bankCents === null) return null;
  return savedCents === null || savedCents === bankCents ? bankCents : null;
}

// A bank answer with both days.
export type BankDays = BankCardDetails & { statementClosingDay: number; paymentDueDay: number };

// The bank's answer when the screen opens on "Check your card's dates" (N2),
// or null when it opens on the two fields: the bank gave both days, the
// student has not typed a different one, the reminders were never saved for
// this card (confirmed), and both emails are on, so "turn on reminders" is
// true. Otherwise the fields open, with the bank's day beside the student's.
export function bankToCheck({
  saved,
  bank,
  confirmed,
  choices,
}: {
  saved: Days;
  bank: BankCardDetails | null;
  confirmed: boolean;
  choices: { paymentDue: boolean; statementClosing: boolean };
}): BankDays | null {
  if (!bank || bank.statementClosingDay === null || bank.paymentDueDay === null) return null;
  if (confirmed || !choices.paymentDue || !choices.statementClosing) return null;
  const same = (mine: number | null, theirs: number) => mine === null || mine === theirs;
  if (!same(saved.statementClosingDay, bank.statementClosingDay) || !same(saved.paymentDueDay, bank.paymentDueDay)) return null;
  return { ...bank, statementClosingDay: bank.statementClosingDay, paymentDueDay: bank.paymentDueDay };
}

// The check screen's rows, in the frame's order. The limit takes the place of
// the frame's statement balance, which Cense does not read.
export function checkRows(bank: BankDays, savedLimitCents: number | null) {
  const limit = bankLimitToShow(savedLimitCents, bank.creditLimitCents);
  return [
    { title: "Statement closes", detail: dayLine(bank.statementClosingDay, true) },
    { title: "Payment due", detail: dayLine(bank.paymentDueDay, true) },
    ...(limit === null ? [] : [{ title: "Credit limit", detail: `${moneyAmount(limit)}, from your bank` }]),
  ];
}

// The check screen's opening line (821:8653), with the card's brand when the
// catalog has it.
export function checkIntro(brand: string | null): string {
  return `We found your ${brand ? `${brand} card` : "card"} at your bank and filled in its dates. Once they look right, your reminders turn on.`;
}
