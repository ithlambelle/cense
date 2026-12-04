// Created with Claude Code (2026-12-04). Safe to spend v2: the planner. Pure,
// shared by the server and the tests; the screens only show its output.
// Turned on with SAFE_TO_SPEND_MODEL=v2 (lib/safe-to-spend/model.ts); until
// then computeSafeToSpend (compute.ts) is the number.
//
// Why (Ben, Dec 4): his real bank counted a $15.5k savings balance as spending
// money, about $516 a day. Cash is a cushion for bill timing, never a budget.
// So income drives the number, and a dated look-ahead only ever lowers it.
//
// 1. Income each month: every income stream the detector found on a schedule
//    (lib/budget/recurring.ts; family money counts, D34), counted
//    conservatively: the fewest paychecks any month has (weekly 4, every two
//    weeks 2, twice a month 2, monthly 1) times the lowest paycheck the
//    detector matched (Ben, Dec 4: "estimate the lowest, basically what a
//    person would say is totally guaranteed"). $500 every two weeks is $1,000
//    a month; the two extra paychecks a year and any bigger paycheck are a
//    bonus, never budgeted.
// 2. Pace = (income − bills the student pays − bills we found − savings goal)
//    ÷ 30.4 days a month (DAYS_PER_MONTH), never below $0. Bills we found:
//    monthly payments the detector sees in the bank that no answer covers
//    (rent sent by Zelle, a subscription, a loan), so "Looks right" on a
//    reading that missed rent never gives a number $21 a day too high (walk,
//    Dec 4).
// 3. Safety look-ahead: from today through the first main payday on or after
//    day 35 (LOOKAHEAD_DAYS, today is day 1), walk day by day: start from cash
//    in counted accounts minus card balances, add each scheduled paycheck on
//    its date (after today only), take each bill on its due date (today
//    included), and take bills with no date (tuition, groceries or car spread
//    through the month) and the savings goal a little every day. The safe
//    daily number is the most that can be spent every day with no day ending
//    below zero. When it is under the pace, it is the number, and the bill it
//    protects is named ("Keeping $650 for rent on Jan 1").
// 4. Cash above what the walk needs never raises the number: the number is
//    the smaller of the two, and the extra is shown, not spent ("$X beyond
//    your bill cushion isn't counted").
// 5. No income found: income is $0, so the number is $0 ("We couldn't find
//    your paycheck"), no averaging and no spreading of cash (Ben, Dec 4:
//    spreading $15,500 of savings at $443 a day was "unacceptable"). When the
//    transactions could not be read, or the bank has not sent enough yet, the
//    number is $0 the same way, marked as income unknown rather than none.
//    Living on savings will be the student's own choice (SavingsDrawdown).
// 6. Over pace: spending this month (the This month rule, outside the bills
//    the student pays) against pace × days so far. Shown, never below $0. The
//    number itself stays on income: living on income is the default, and only
//    the look-ahead lowers it when the cushion runs thin.
//
// Money is cents; the walk keeps fractions (a $50 goal is 164.47¢ a day) and
// the daily numbers are rounded down to the cent at the end.

import { censeCategory, type CategoryKey } from "@/lib/budget/categories";
import type { RecurringCandidate } from "@/lib/budget/recurring";
import { addDays, datesOnDay, dayInMonth, daysInMonth } from "@/lib/reminders/schedule";

import { BILL_CATEGORIES, isCounted, type BalanceRow, type Bill, type BillAnswer } from "./compute";

// Days in an average month (365 ÷ 12), turning a month's money into a day's.
// A rate, so it stays fixed: dividing by days left would bring back the
// end-of-month jumps. Open for Ben (research note, Dec 4: 30.4, not 30).
export const DAYS_PER_MONTH = 30.4;
// The look-ahead runs at least this many days, today included, then on to
// the main income's next payday, so every monthly bill is seen once and the
// window ends where cash refills. Open for Ben (research note, Dec 4).
export const LOOKAHEAD_DAYS = 35;
// "$X over pace this month" shows from this much, so a coffee's rounding is
// not news.
export const OVER_PACE_MIN_CENTS = 500;
// "$X beyond your bill cushion isn't counted" shows from this much.
export const BEYOND_CUSHION_MIN_CENTS = 100;

// What a stream's paycheck is (Ben, Dec 4): the smallest of the paychecks the
// detector matched (never under 70% of the typical one), what a student would
// call guaranteed. "median" is the detector's typical paycheck.
export const PAYCHECK_AMOUNT: "median" | "lowest" = "lowest";

export type PayCadence = "weekly" | "biweekly" | "semimonthly" | "monthly";
export type Payday = number | "last";

// The fewest paychecks any month has, by schedule (Ben, Nov 14 and Dec 4).
export const PAYCHECKS_PER_MONTH: Record<PayCadence, number> = { weekly: 4, biweekly: 2, semimonthly: 2, monthly: 1 };

// One income stream on a detected schedule, as the detector's candidate
// (RecurringCandidate, kind "income") reads. nextDate is its next expected
// payday (it can be a day or two past when a paycheck is late).
export type IncomeStream = {
  name: string;
  familySupport: boolean;
  amountCents: number;
  nextDate: string;
} & ({ cadence: "weekly" | "biweekly" | "monthly" } | { cadence: "semimonthly"; paydayDays: readonly [Payday, Payday] });

// A monthly payment the detector found in the bank (kind "bill"): rent sent
// by Zelle, a subscription, a loan. Weekly and every-two-weeks "bills" are
// left out: those are habits (groceries, coffee), which the number already
// pays for.
export type FoundBill = { name: string; amountCents: number; nextDate: string; categoryDetailed: string | null };

export function foundBillsFrom(candidates: readonly RecurringCandidate[]): FoundBill[] {
  return candidates.flatMap((candidate): FoundBill[] =>
    candidate.kind === "bill" && candidate.cadence === "monthly" && Number.isSafeInteger(candidate.amountCents) && candidate.amountCents > 0
      ? [{ name: candidate.name, amountCents: candidate.amountCents, nextDate: candidate.nextDate, categoryDetailed: candidate.categoryDetailed ?? null }]
      : [],
  );
}

// The income streams in the detector's suggestions (bills are left out).
export function incomeStreams(candidates: readonly RecurringCandidate[]): IncomeStream[] {
  return candidates.flatMap((candidate): IncomeStream[] => {
    if (candidate.kind !== "income") return [];
    const amountCents = PAYCHECK_AMOUNT === "lowest" ? candidate.lowestCents : candidate.amountCents;
    const base = { name: candidate.name, familySupport: candidate.familySupport === true, amountCents, nextDate: candidate.nextDate };
    return [candidate.cadence === "semimonthly" ? { ...base, cadence: "semimonthly", paydayDays: candidate.paydayDays } : { ...base, cadence: candidate.cadence }];
  });
}

// How close a pending deposit must be to a stream's next payday, in days,
// and to its paycheck, as a share, to be that paycheck arriving.
const PENDING_PAYDAY_DAYS = 2;
const PENDING_AMOUNT_SHARE = 0.3;

// A pending deposit is not something the detector reads, but a bank's
// available balance may already include it. One that lands within 2 days of
// a stream's next payday, for about its paycheck, is that paycheck: the
// stream moves on to the payday after, so it is never counted twice.
export function withPendingPaychecks(
  streams: readonly IncomeStream[],
  pending: readonly { posted_on: string; amount_cents: number }[],
): IncomeStream[] {
  const used = new Set<number>();
  return streams.map((stream) => {
    const match = pending.findIndex(
      (row, index) =>
        !used.has(index) &&
        row.amount_cents < 0 &&
        Math.abs(-row.amount_cents - stream.amountCents) <= stream.amountCents * PENDING_AMOUNT_SHARE &&
        Math.abs(Date.parse(`${row.posted_on}T00:00:00Z`) - Date.parse(`${stream.nextDate}T00:00:00Z`)) <= PENDING_PAYDAY_DAYS * 86_400_000,
    );
    if (match === -1) return stream;
    used.add(match);
    const following = paydaysBetween(stream, stream.nextDate, addDays(stream.nextDate, 62))[0];
    return following ? { ...stream, nextDate: following } : stream;
  });
}

// TODO(opt-in drawdown, Ben Dec 4): "Use savings: $X a month until [date]".
// A student will be able to choose to live partly on savings, entered like an
// income stream: monthlyCents joins income in the pace until `until`, and the
// look-ahead takes nothing extra (the money is already in counted cash). Not
// built: no input carries it and nothing reads it yet. Until it is, a big
// cushion never funds spending above the pace.
export type SavingsDrawdown = { monthlyCents: number; until: string };

export type PlanInput = {
  // Today on the student's calendar (YYYY-MM-DD).
  today: string;
  accounts: Pick<BalanceRow, "kind" | "counted" | "balanceCents">[];
  bills: BillAnswer[];
  // The savings goal (the set-aside), a month.
  savingsMonthlyCents: number;
  // Streams the detector found on a schedule. Empty: no income found.
  income: IncomeStream[];
  // Monthly payments the detector found (foundBillsFrom). Left out: none.
  foundBills?: FoundBill[];
  // Whether the transactions behind `income` were read: failed (a read error)
  // and too_new (the bank has not sent enough yet) mean income unknown, and
  // `income` is ignored. Left out: ok.
  incomeRead?: "ok" | "failed" | "too_new";
  // Spending since the 1st outside the bills the student pays
  // (spentThisMonth()); null when it could not be read.
  spentThisMonthCents: number | null;
};

export type PlanStream = {
  name: string;
  familySupport: boolean;
  cadence: PayCadence;
  amountCents: number;
  paychecksPerMonth: number;
  monthlyCents: number;
  // The first payday after today.
  nextPayday: string;
};

// What the safe number is keeping back: a bill on its date; the cards; a
// balance already below $0; the savings goal; or a bill with no date
// (tuition, groceries spread through the month), by its monthly amount.
export type Protecting =
  | { kind: "bill"; bill: Bill; amountCents: number; date: string }
  | { kind: "found"; name: string; amountCents: number; date: string }
  | { kind: "cards"; amountCents: number }
  | { kind: "overdrawn"; amountCents: number }
  | { kind: "savings"; amountCents: number }
  | { kind: "undated"; bill: Bill; amountCents: number };

// found: a paycheck on a schedule. not_found: the bank was read and none was
// found. read_failed: the transactions could not be read. reading: the bank
// has not sent enough history yet (right after linking).
export type IncomeStatus = "found" | "not_found" | "read_failed" | "reading";

export type SafeToSpendPlan = {
  model: "v2";
  today: string;
  // The number: whole cents, never below 0.
  dailyCents: number;
  // pace: the income pace is the number. safety: the look-ahead lowered it.
  // no_income: no paycheck found, the look-ahead alone.
  limitedBy: "pace" | "safety" | "no_income";
  incomeFound: boolean;
  incomeStatus: IncomeStatus;
  streams: PlanStream[];
  incomeMonthlyCents: number;
  billsMonthlyCents: number;
  // Monthly payments found in the bank that no answer covers, each with its
  // next date, and their total a month.
  foundBills: { name: string; amountCents: number; nextDate: string }[];
  foundBillsMonthlyCents: number;
  savingsMonthlyCents: number;
  // Income − bills − found bills − savings, a month; below 0 when they are
  // more than income. With no income found, income is $0.
  leftMonthlyCents: number;
  daysPerMonth: number;
  // leftMonthlyCents ÷ daysPerMonth, rounded down, never below 0. Null with no income.
  paceDailyCents: number | null;
  cashCents: number;
  cardCents: number;
  // The look-ahead, today to windowEnd, both included.
  windowEnd: string;
  windowDays: number;
  // What the window takes: bills (answered and found) on their dates, plus
  // bills with no date and the savings goal day by day (rounded up to the cent).
  heldInWindowCents: number;
  // Cash − cards − heldInWindowCents.
  windowLeftCents: number;
  // The most that keeps every day of the window at or above $0.
  safetyDailyCents: number;
  // What the safe number is keeping back, when it is the number.
  protecting: Protecting | null;
  // Cash the pace never touches; null with no income or when not limited by pace.
  beyondCushionCents: number | null;
  spentThisMonthCents: number | null;
  // Spending this month above pace × days so far; null with no income or no spending read.
  overPaceCents: number | null;
};

const isDueDay = (day: number | null): day is number => day !== null && Number.isInteger(day) && day >= 1 && day <= 31;
const pays = (answer: BillAnswer) => (answer.coveredBy === "me" || answer.coveredBy === "split") && (answer.monthlyCents ?? 0) > 0;
const ymd = (date: string) => date.split("-").map(Number) as [number, number, number];
const floorCents = (cents: number) => Math.floor(cents + 1e-9);

// Every payday of a stream after `after` and on or before `through`, oldest
// first, never before the detector's nextDate. A paycheck that posted early
// (Thursday for a Friday payday, Friday for a Sunday the 15th) has already
// moved nextDate on, so its own date is never counted again.
export function paydaysBetween(stream: IncomeStream, after: string, through: string): string[] {
  const dates: string[] = [];
  if (stream.cadence === "weekly" || stream.cadence === "biweekly") {
    const step = stream.cadence === "weekly" ? 7 : 14;
    for (let date = stream.nextDate; date <= through; date = addDays(date, step)) if (date > after) dates.push(date);
    return dates;
  }
  // A monthly payday on its month's last day (the 30th in November, the
  // 28th in February) is read as "last day of the month": paid a day or two
  // later than it might be, the safe direction.
  const [nextYear, nextMonth, nextDay] = ymd(stream.nextDate);
  const anchors: Payday[] =
    stream.cadence === "semimonthly"
      ? [...stream.paydayDays]
      : [nextDay >= 28 && nextDay === daysInMonth(nextYear, nextMonth) ? "last" : nextDay];
  let [year, month] = ymd(after);
  const [lastYear, lastMonth] = ymd(through);
  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    for (const anchor of anchors) {
      const date = dayInMonth(year, month, anchor === "last" ? 31 : anchor);
      if (date > after && date <= through && date >= stream.nextDate) dates.push(date);
    }
    month += 1;
    if (month === 13) [year, month] = [year + 1, 1];
  }
  return dates.sort();
}

// One of this month's posted transactions, as my_transactions() reads it
// (in_spending is This month's rule, plaid.is_spending).
export type MonthTransaction = {
  postedOn: string;
  amountCents: number;
  category: string | null;
  categoryDetailed: string | null;
  inSpending: boolean;
};

// A payment sent by transfer (Zelle, Venmo, a bank transfer) is a bill the
// student pays when its amount is within 10% of the bill and it went out
// within 5 days of the due day: rent sent by Zelle is not spending over pace.
const BILL_MATCH_SHARE = 0.1;
const BILL_MATCH_DAYS = 5;

// Which found bills no answer already covers. A found bill is an answered
// bill when its category is one the student answered for (rent, phone, any
// "who covers"), or when it is within 10% of a bill the student pays and,
// for a dated bill, its day is within 5 days of the due day (rent sent by
// Zelle on the 1st). Each answer covers one found bill at most.
export function uncoveredFoundBills(found: readonly FoundBill[], bills: readonly BillAnswer[]): FoundBill[] {
  const answeredCategories = new Set(bills.flatMap((answer) => BILL_CATEGORIES[answer.bill]));
  const open = bills.filter(pays);
  return found.filter((bill) => {
    if (bill.categoryDetailed !== null && answeredCategories.has(bill.categoryDetailed)) return false;
    const day = ymd(bill.nextDate)[2];
    const match = open.findIndex((answer) => {
      const cents = answer.monthlyCents ?? 0;
      if (Math.abs(bill.amountCents - cents) > cents * BILL_MATCH_SHARE) return false;
      if (!isDueDay(answer.dueDay)) return true;
      const apart = Math.abs(day - answer.dueDay);
      return Math.min(apart, 31 - apart) <= BILL_MATCH_DAYS;
    });
    if (match === -1) return true;
    open.splice(match, 1);
    return false;
  });
}

// The dates a found bill is paid from today through `through`: on its day
// each month from its next date; one already late is due today.
function foundBillDates(bill: FoundBill, today: string, through: string): string[] {
  const day = ymd(bill.nextDate)[2];
  const dates = datesOnDay(day, today, through).filter((date) => date >= bill.nextDate);
  return bill.nextDate < today && !dates.includes(today) ? [today, ...dates] : dates;
}

// Spending since the 1st outside the bills the student pays: This month's
// rule (categories.ts), refunds subtracted and each category kept at or above
// $0 as This month's lines are. A paid bill's own categories are left out, and
// so is a transfer out that matches a paid bill, and a payment of a found bill
// (within 10% and 5 days of its day): the pace already budgets them.
export function spentThisMonth(rows: readonly MonthTransaction[], bills: BillAnswer[], found: readonly FoundBill[] = []): number {
  const paid = bills.filter(pays);
  const billCategories = new Set(paid.flatMap((answer) => BILL_CATEGORIES[answer.bill]));
  const unmatched = paid.filter((answer) => isDueDay(answer.dueDay));
  const foundOpen = uncoveredFoundBills(found, bills);
  const byCategory = new Map<CategoryKey, number>();
  for (const row of [...rows].sort((a, b) => a.postedOn.localeCompare(b.postedOn))) {
    if (!row.inSpending) continue;
    const key = censeCategory(row.category, row.categoryDetailed);
    if (key === null) continue;
    if (row.categoryDetailed !== null && billCategories.has(row.categoryDetailed)) continue;
    if (row.category === "TRANSFER_OUT" && row.amountCents > 0) {
      const match = unmatched.findIndex(
        (answer) =>
          Math.abs(row.amountCents - (answer.monthlyCents ?? 0)) <= (answer.monthlyCents ?? 0) * BILL_MATCH_SHARE &&
          datesOnDay(answer.dueDay!, addDays(row.postedOn, -BILL_MATCH_DAYS), addDays(row.postedOn, BILL_MATCH_DAYS)).length > 0,
      );
      if (match !== -1) {
        unmatched.splice(match, 1);
        continue;
      }
    }
    if (row.amountCents > 0) {
      const day = ymd(row.postedOn)[2];
      const match = foundOpen.findIndex((bill) => {
        const apart = Math.abs(day - ymd(bill.nextDate)[2]);
        return Math.abs(row.amountCents - bill.amountCents) <= bill.amountCents * BILL_MATCH_SHARE && Math.min(apart, 31 - apart) <= BILL_MATCH_DAYS;
      });
      if (match !== -1) {
        foundOpen.splice(match, 1);
        continue;
      }
    }
    // Money in counts as a refund only under a category (D35, D37).
    if (row.amountCents < 0 && row.category === null) continue;
    byCategory.set(key, (byCategory.get(key) ?? 0) + row.amountCents);
  }
  return [...byCategory.values()].reduce((sum, cents) => sum + Math.max(0, cents), 0);
}

export function planSafeToSpend(input: PlanInput): SafeToSpendPlan {
  const { today, bills } = input;
  ymd(today);
  const cashCents = input.accounts.filter(isCounted).reduce((sum, a) => sum + a.balanceCents, 0);
  // A card paid past zero owes nothing; it does not add cash.
  const cardCents = input.accounts.filter((a) => a.kind === "card").reduce((sum, a) => sum + Math.max(0, a.balanceCents), 0);
  const savingsMonthlyCents = Math.max(0, input.savingsMonthlyCents);

  // 1. Income, conservatively. Unread or too new: income unknown, none used.
  const incomeRead = input.incomeRead ?? "ok";
  const income = incomeRead === "ok" ? input.income : [];
  const lookFrom = addDays(today, 62);
  const streams: PlanStream[] = income
    .filter((stream) => Number.isSafeInteger(stream.amountCents) && stream.amountCents > 0)
    .map((stream) => {
      const paychecksPerMonth = PAYCHECKS_PER_MONTH[stream.cadence];
      return {
        name: stream.name,
        familySupport: stream.familySupport,
        cadence: stream.cadence,
        amountCents: stream.amountCents,
        paychecksPerMonth,
        monthlyCents: paychecksPerMonth * stream.amountCents,
        nextPayday: paydaysBetween(stream, today, lookFrom)[0] ?? stream.nextDate,
      };
    });
  const scheduled = income.filter((stream) => Number.isSafeInteger(stream.amountCents) && stream.amountCents > 0);
  const incomeFound = streams.length > 0;
  const incomeStatus: IncomeStatus = incomeRead === "failed" ? "read_failed" : incomeRead === "too_new" ? "reading" : incomeFound ? "found" : "not_found";
  const incomeMonthlyCents = streams.reduce((sum, stream) => sum + stream.monthlyCents, 0);

  // 2. Pace. Found bills count only once the bank was read (as income does).
  const paid = bills.filter(pays);
  const billsMonthlyCents = paid.reduce((sum, answer) => sum + (answer.monthlyCents ?? 0), 0);
  const found = incomeRead === "ok" ? uncoveredFoundBills(input.foundBills ?? [], bills) : [];
  const foundBillsMonthlyCents = found.reduce((sum, bill) => sum + bill.amountCents, 0);
  const leftMonthlyCents = incomeMonthlyCents - billsMonthlyCents - foundBillsMonthlyCents - savingsMonthlyCents;
  const paceExact = incomeFound ? Math.max(0, leftMonthlyCents) / DAYS_PER_MONTH : null;
  const paceDailyCents = paceExact === null ? null : floorCents(paceExact);

  // 3. The window: at least LOOKAHEAD_DAYS, then on to the main income's payday.
  const minEnd = addDays(today, LOOKAHEAD_DAYS - 1);
  let windowEnd = minEnd;
  if (incomeFound) {
    // The main income: the most money a month; a tie goes to the sooner payday.
    const order = streams.map((stream, index) => ({ stream, index }));
    order.sort((a, b) => b.stream.monthlyCents - a.stream.monthlyCents || a.stream.nextPayday.localeCompare(b.stream.nextPayday));
    const main = scheduled[order[0].index];
    windowEnd = paydaysBetween(main, addDays(minEnd, -1), addDays(minEnd, 62))[0] ?? minEnd;
  }
  const windowDays = Math.round((Date.parse(`${windowEnd}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) + 1;

  // Money in and out on each day of the window.
  const moneyIn = new Map<string, number>();
  for (const stream of scheduled) {
    for (const date of paydaysBetween(stream, today, windowEnd)) moneyIn.set(date, (moneyIn.get(date) ?? 0) + stream.amountCents);
  }
  type Due = { amountCents: number } & ({ bill: Bill } | { name: string });
  const dueOn = new Map<string, Due[]>();
  let datedInWindow = 0;
  let undatedMonthly = 0;
  for (const answer of paid) {
    const amountCents = answer.monthlyCents ?? 0;
    if (!isDueDay(answer.dueDay)) {
      undatedMonthly += amountCents;
      continue;
    }
    for (const date of datesOnDay(answer.dueDay, today, windowEnd)) {
      dueOn.set(date, [...(dueOn.get(date) ?? []), { bill: answer.bill, amountCents }]);
      datedInWindow += amountCents;
    }
  }
  for (const bill of found) {
    for (const date of foundBillDates(bill, today, windowEnd)) {
      dueOn.set(date, [...(dueOn.get(date) ?? []), { name: bill.name, amountCents: bill.amountCents }]);
      datedInWindow += bill.amountCents;
    }
  }
  const perDay = (undatedMonthly + savingsMonthlyCents) / DAYS_PER_MONTH;
  const start = cashCents - cardCents;

  // The walk: after day d (0 is today), the balance is start + net(d) − (d + 1) × daily.
  let net = 0;
  let safest = Infinity;
  let tightest = 0;
  let slack = Infinity;
  for (let d = 0; d < windowDays; d += 1) {
    const date = addDays(today, d);
    net += (moneyIn.get(date) ?? 0) - (dueOn.get(date) ?? []).reduce((sum, due) => sum + due.amountCents, 0) - perDay;
    const most = (start + net) / (d + 1);
    if (most < safest) [safest, tightest] = [most, d];
    if (paceExact !== null) slack = Math.min(slack, start + net - (d + 1) * paceExact);
  }
  const safetyDailyCents = floorCents(Math.max(0, safest));
  const heldInWindowCents = datedInWindow + Math.ceil(perDay * windowDays - 1e-9);

  // 4. The number.
  const limitedBy = paceDailyCents === null ? "no_income" : safetyDailyCents < paceDailyCents ? "safety" : "pace";
  // No income found (or not read yet): $0. Cash is never spread as a budget.
  const dailyCents = paceDailyCents === null ? 0 : Math.min(paceDailyCents, safetyDailyCents);

  // What the safe number keeps back: a balance already below $0 first; then
  // the biggest bill due on or before its tightest day; then the cards, the
  // savings goal or the biggest bill with no date.
  let protecting: Protecting | null = null;
  if (limitedBy !== "pace") {
    const tightestDate = addDays(today, tightest);
    // The biggest bill due on or before the tightest day; a tie goes to the later one.
    const biggest = [...dueOn]
      .filter(([date]) => date <= tightestDate)
      .flatMap(([date, dues]) => dues.map((due) => ({ ...due, date })))
      .sort((a, b) => b.amountCents - a.amountCents || b.date.localeCompare(a.date))[0];
    const undated = paid.filter((answer) => !isDueDay(answer.dueDay)).sort((a, b) => (b.monthlyCents ?? 0) - (a.monthlyCents ?? 0))[0];
    if (cashCents < 0) {
      protecting = { kind: "overdrawn", amountCents: -cashCents };
    } else if (biggest) {
      protecting =
        "bill" in biggest
          ? { kind: "bill", bill: biggest.bill, amountCents: biggest.amountCents, date: biggest.date }
          : { kind: "found", name: biggest.name, amountCents: biggest.amountCents, date: biggest.date };
    } else if (cardCents > 0) {
      protecting = { kind: "cards", amountCents: cardCents };
    } else if (savingsMonthlyCents > 0) {
      protecting = { kind: "savings", amountCents: savingsMonthlyCents };
    } else if (undated) {
      protecting = { kind: "undated", bill: undated.bill, amountCents: undated.monthlyCents ?? 0 };
    }
  }

  // 6. Over pace this month.
  const [, , dayOfMonth] = ymd(today);
  const overPaceCents =
    paceExact === null || input.spentThisMonthCents === null ? null : Math.max(0, floorCents(input.spentThisMonthCents - paceExact * dayOfMonth));

  return {
    model: "v2",
    today,
    dailyCents,
    limitedBy,
    incomeFound,
    incomeStatus,
    streams,
    incomeMonthlyCents,
    billsMonthlyCents,
    foundBills: found.map(({ name, amountCents, nextDate }) => ({ name, amountCents, nextDate })),
    foundBillsMonthlyCents,
    savingsMonthlyCents,
    leftMonthlyCents,
    daysPerMonth: DAYS_PER_MONTH,
    paceDailyCents,
    cashCents,
    cardCents,
    windowEnd,
    windowDays,
    heldInWindowCents,
    windowLeftCents: start - heldInWindowCents,
    safetyDailyCents,
    protecting,
    beyondCushionCents: limitedBy === "pace" ? Math.max(0, floorCents(slack)) : null,
    spentThisMonthCents: input.spentThisMonthCents,
    overPaceCents,
  };
}
