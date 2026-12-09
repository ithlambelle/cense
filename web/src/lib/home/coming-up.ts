// Created with Claude Code (2026-11-19). Coming up on Home (Figma D1,
// 709:1482 to 709:1486): the dated things ahead in the next 30 days, soonest
// first, four rows at most. Pure, so the page and the tests agree.
//
// - Each approved card's statement closing and payment due dates, worked out
//   with the reminder emails' own helpers (lib/reminders/schedule.ts), so a
//   date here is always the date its email is about. A day of 29 to 31 falls
//   on a shorter month's last day, as issuers do.
// - Each bill the student pays some of, on the due day they typed when they
//   said who covers it (bill_coverage). Tuition has no due day, so it is never
//   listed. Groceries are never listed either: they are a day-to-day need,
//   not a dated bill, and sit outside safe to spend (Ben, 2026-11-14).
// - Each bill found in the bank that safe to spend v2 holds money for and no
//   answer covers (plan.foundBills: Spotify, iCloud, a loan), on the dates the
//   planner holds it (foundBillDates), and each bill every few months on its
//   due date (plan.longBills). Taken from the plan as it is, so a bill the
//   number holds is on the list, and a typed bill the bank also shows is
//   listed once (coverFoundBills already left it out of foundBills).
// - Each income's next payday as safe to spend v2's plan expects it
//   (plan.streams' nextPayday), family money included and called that. The
//   plan names only the next payday of each, not the ones after, so only that
//   one is listed. Without a plan, none.
//
// `today` is the student's calendar date (YYYY-MM-DD), read in their time
// zone the way the reminders read it.

import { moneyAmount } from "@/lib/money";
import { monthDay } from "@/lib/reminders/in-app";
import { addDays, datesOnDay, payDownTargetFor } from "@/lib/reminders/schedule";
import { autopayStepsPath, paymentRemindersPath, ROUTES } from "@/lib/routes";
import { BILL_COPY } from "@/lib/safe-to-spend/copy";
import { SPREAD_DAYS, type Bill, type BillAnswer } from "@/lib/safe-to-spend/compute";
import { foundBillDates, type SafeToSpendPlan } from "@/lib/safe-to-spend/plan";

// How many days ahead Coming up looks when no bank is linked. With a bank,
// Home passes the safe to spend response's own `days`, so the list and the
// number above it ("For the next 30 days") always cover the same days.
export const COMING_UP_DAYS = SPREAD_DAYS;
// Bills that are never a dated row: groceries are bought all month long.
const NOT_DATED: ReadonlySet<Bill> = new Set<Bill>(["groceries"]);
// The frame draws four rows; more would push the rest of Home away.
export const COMING_UP_MAX_ROWS = 4;

export type ComingUpCard = {
  applicationId: string;
  // What the rows call the card ("Discover"): see comingUpCardNames.
  name: string;
  creditLimitCents: number | null;
  // The monthly spend limit the student saved, or null (or left out).
  spendLimitCents?: number | null;
  statementClosingDay: number | null;
  paymentDueDay: number | null;
  autopayStatus: "on" | "off" | "unknown";
};

// One payday, already placed on the calendar by whatever detects income.
// family: money from family, not a paycheck.
export type Paycheck = { date: string; amountCents: number; family?: boolean };

// The bills found in the bank that safe to spend v2 holds money for, as its
// plan lists them.
export type FoundBills = Pick<SafeToSpendPlan, "foundBills" | "longBills">;

// What safe to spend v2's plan adds to the dates: the bills found in the bank
// it holds money for, and each income's next payday. None without a plan.
export function planDates(plan: Pick<SafeToSpendPlan, "foundBills" | "longBills" | "streams"> | undefined | null): {
  found: FoundBills;
  paychecks: Paycheck[];
} {
  return {
    found: { foundBills: plan?.foundBills ?? [], longBills: plan?.longBills ?? [] },
    paychecks: (plan?.streams ?? []).map((stream) => ({ date: stream.nextPayday, amountCents: stream.amountCents, family: stream.familySupport })),
  };
}

export type ComingUpEvent =
  // family: money from family, not a paycheck.
  | { kind: "paycheck"; date: string; amountCents: number; family?: boolean }
  // payDownToCents: the saved spend limit, else 30% of the credit limit
  // (payDownTargetFor); null with neither.
  | { kind: "statement_closes"; date: string; card: ComingUpCard; payDownToCents: number | null }
  | { kind: "payment_due"; date: string; card: ComingUpCard }
  | { kind: "bill"; date: string; bill: Bill; share: boolean; amountCents: number }
  // A bill found in the bank: its name as the bank shows it ("Spotify").
  | { kind: "found"; date: string; name: string; amountCents: number };

// On the same day: money in first, then the card's dates, then bills, the
// student's own before the ones found in the bank.
const KIND_ORDER: Record<ComingUpEvent["kind"], number> = { paycheck: 0, statement_closes: 1, payment_due: 2, bill: 3, found: 4 };

const isDay = (day: number | null): day is number => day !== null && Number.isInteger(day) && day >= 1 && day <= 31;

function tieBreak(event: ComingUpEvent): string {
  if (event.kind === "statement_closes" || event.kind === "payment_due") return event.card.name;
  if (event.kind === "bill") return event.bill;
  if (event.kind === "found") return event.name;
  return "";
}

export type DatedInput = {
  // The student's approved cards.
  cards: ComingUpCard[];
  // Who covers each bill, as saved (empty with no bank linked).
  bills: BillAnswer[];
  paychecks?: Paycheck[];
  // Bills found in the bank (planDates of the safe to spend plan).
  found?: FoundBills;
};

// Every dated event from `from` to `last` (both included, YYYY-MM-DD), in
// order, with no cap: Coming up takes the first four from today, and the
// Calendar (C1) takes the whole month, so the two always agree on a date.
// `today` (left out: `from`) is where found bills start: one already late is
// held today, as the planner holds it, and none is listed before today.
export function datedEvents({
  from,
  last,
  cards,
  bills,
  paychecks = [],
  found,
  today: now = from,
}: DatedInput & { from: string; last: string; today?: string }): ComingUpEvent[] {
  const today = from;
  const events: ComingUpEvent[] = [];

  for (const card of cards) {
    if (isDay(card.statementClosingDay)) {
      const payDownToCents = payDownTargetFor(card.creditLimitCents, card.spendLimitCents ?? null);
      for (const date of datesOnDay(card.statementClosingDay, today, last)) {
        events.push({ kind: "statement_closes", date, card, payDownToCents });
      }
    }
    if (isDay(card.paymentDueDay)) {
      for (const date of datesOnDay(card.paymentDueDay, today, last)) events.push({ kind: "payment_due", date, card });
    }
  }

  for (const answer of bills) {
    if (answer.coveredBy !== "me" && answer.coveredBy !== "split") continue;
    if (NOT_DATED.has(answer.bill)) continue;
    // A bill with no amount to pay has nothing to remind about.
    if (!isDay(answer.dueDay) || !answer.monthlyCents || answer.monthlyCents <= 0) continue;
    for (const date of datesOnDay(answer.dueDay, today, last)) {
      events.push({ kind: "bill", date, bill: answer.bill, share: answer.coveredBy === "split", amountCents: answer.monthlyCents });
    }
  }

  const foundFrom = now > from ? now : from;
  for (const bill of found?.foundBills ?? []) {
    if (!(bill.amountCents > 0)) continue;
    for (const date of foundBillDates(bill, foundFrom, last)) {
      events.push({ kind: "found", date, name: bill.name, amountCents: bill.amountCents });
    }
  }
  for (const bill of found?.longBills ?? []) {
    // Late (in the plan only while it may still be owed): held today.
    const date = bill.nextDue < foundFrom ? foundFrom : bill.nextDue;
    if (bill.amountCents > 0 && date <= last) events.push({ kind: "found", date, name: bill.name, amountCents: bill.amountCents });
  }

  for (const paycheck of paychecks) {
    if (paycheck.date >= today && paycheck.date <= last && paycheck.amountCents > 0) {
      events.push({ kind: "paycheck", date: paycheck.date, amountCents: paycheck.amountCents, ...(paycheck.family ? { family: true } : {}) });
    }
  }

  return events.sort(
    (a, b) => a.date.localeCompare(b.date) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || tieBreak(a).localeCompare(tieBreak(b), "en"),
  );
}

export function comingUp({
  today,
  days = COMING_UP_DAYS,
  ...input
}: DatedInput & {
  today: string;
  // How many days to look ahead, today included: safe to spend's `days`.
  days?: number;
}): ComingUpEvent[] {
  return datedEvents({ ...input, from: today, last: addDays(today, days - 1) }).slice(0, COMING_UP_MAX_ROWS);
}

export type ComingUpRow = {
  key: string;
  // "Nov 13  Statement closes": the date, two spaces, then what happens (709:1483).
  title: string;
  subtitle: string;
  // Where the date comes from, so it can be acted on or changed there.
  href: string;
  // Shows the student's money: masked in session replay.
  sensitive: boolean;
};

const AUTOPAY_LINE: Record<ComingUpCard["autopayStatus"], string> = {
  on: "Autopay is on",
  off: "Autopay is off. Set it up",
  // Never "off" when the student has not said.
  unknown: "Turn on autopay",
};

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

// One event as a List row. `nameCards` is true when more than one card has
// dates, so a payment row says whose payment it is.
export function comingUpRow(event: ComingUpEvent, { nameCards }: { nameCards: boolean }): ComingUpRow {
  const day = monthDay(event.date);
  switch (event.kind) {
    case "paycheck":
      return {
        key: `paycheck-${event.date}-${event.amountCents}`,
        title: `${day}  ${event.family ? "Family money" : "Paycheck"}, ${moneyAmount(event.amountCents)}`,
        subtitle: event.family ? "From your bank" : "Looks like pay · from your bank",
        href: ROUTES.safeToSpend,
        sensitive: true,
      };
    case "statement_closes":
      return {
        key: `close-${event.card.applicationId}-${event.date}`,
        title: `${day}  Statement closes`,
        subtitle: event.payDownToCents === null ? event.card.name : `${event.card.name} · pay down to ${moneyAmount(event.payDownToCents)}`,
        href: paymentRemindersPath(event.card.applicationId),
        // A card's name and status are the student's (analytics.ts).
        sensitive: true,
      };
    case "payment_due": {
      const autopay = AUTOPAY_LINE[event.card.autopayStatus];
      return {
        key: `due-${event.card.applicationId}-${event.date}`,
        title: `${day}  Payment due`,
        subtitle: nameCards ? `${event.card.name} · ${lowerFirst(autopay)}` : autopay,
        // Autopay not on: the issuer's autopay steps, as "Set it up" says. On:
        // the card's dates.
        href: event.card.autopayStatus === "on" ? paymentRemindersPath(event.card.applicationId) : autopayStepsPath(event.card.applicationId),
        sensitive: true,
      };
    }
    case "bill":
      return {
        key: `bill-${event.bill}-${event.date}`,
        title: `${day}  ${BILL_COPY[event.bill].label}, ${moneyAmount(event.amountCents)}`,
        // No "you typed this": since Penny reads the bank (#137) most answers
        // come from it, and nothing records which did.
        subtitle: event.share ? "Your share" : "You cover it",
        // Your money, where the amounts and due days are edited.
        href: ROUTES.safeToSpend,
        sensitive: true,
      };
    case "found":
      return {
        key: `found-${event.name}-${event.amountCents}-${event.date}`,
        title: `${day}  ${event.name}, ${moneyAmount(event.amountCents)}`,
        subtitle: "From your bank",
        // Your money, where "How it adds up" lists it.
        href: ROUTES.safeToSpend,
        sensitive: true,
      };
  }
}

// Coming up's rows for Home, or none.
export function comingUpRows(input: Parameters<typeof comingUp>[0]): ComingUpRow[] {
  const nameCards = input.cards.filter((card) => isDay(card.statementClosingDay) || isDay(card.paymentDueDay)).length > 1;
  return comingUp(input).map((event) => comingUpRow(event, { nameCards }));
}

// What each card is called on its rows: the brand students know it by
// ("Discover", as the Cards tab groups them), or the card's own name when it
// is not in the catalog or another listed card has the same brand.
export function comingUpCardNames(cards: { applicationId: string; cardName: string; brand: string | null }[]): Map<string, string> {
  const brands = new Map<string, number>();
  for (const card of cards) if (card.brand) brands.set(card.brand, (brands.get(card.brand) ?? 0) + 1);
  return new Map(
    cards.map((card) => [card.applicationId, card.brand && brands.get(card.brand) === 1 ? card.brand : card.cardName]),
  );
}
