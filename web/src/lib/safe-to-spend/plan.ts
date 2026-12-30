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
//    (lib/budget/recurring.ts, read with lenientIncome so a late,
//    holiday-shifted, skipped or varying paycheck is still pay; family money
//    counts, D34; interest and dividends never do), counted conservatively:
//    the fewest paychecks any month has (weekly 4, every two weeks 2, twice a
//    month 2, monthly 1) times a low recent paycheck (the detector's
//    payAmounts: of the last two months, leaving out any under half their
//    median but never the latest, the second lowest when there are at least
//    four, else the lowest; Ben, Dec 4: "estimate the lowest, basically what a
//    person would say is totally guaranteed", and Dec 7: the second lowest, so
//    one odd week is not the norm). $500 every two weeks is $1,000 a month;
//    the two extra paychecks a year and any bigger paycheck are a bonus, never
//    budgeted.
// 2. Pace = (income − bills the student pays − bills we found − savings goal)
//    ÷ the days in this month (daysPerMonthOn), never below $0. Bills we found:
//    monthly payments the detector sees in the bank that no answer covers
//    (rent sent by Zelle, a subscription, a loan), so "Looks right" on a
//    reading that missed rent never gives a number $21 a day too high (walk,
//    Dec 4).
// 3. Safety look-ahead: from today through the first main payday on or after
//    day 35 (LOOKAHEAD_DAYS, today is day 1), walk day by day: start from cash
//    in counted accounts (and any bank account below $0, counted or not)
//    minus card balances, add each scheduled paycheck on its date (after today
//    only), take each bill on its due date (today included) unless a recent
//    payment already paid it (paidEarlyDays: rent posted this morning, or
//    sent by Zelle up to 10 days before; other bills up to 5), and a bill due
//    in the last 7 days with no payment seen is still taken today; take bills with no date (tuition,
//    groceries or car spread through the month) and the savings goal a little
//    every day. The safe daily number is the most that can be spent every day
//    with no day ending below zero. When it is under the pace, it is the
//    number, and what holds it down is named ("Keeping $650 for rent on Jan
//    1", or cash lasting until money comes in on Jan 8).
//    Pay is expected on the day this student's paychecks have been landing
//    (landsDays: an early-pay bank posts 1 to 2 days before payday; Ben, Dec
//    7), never before the latest any recent one landed, and never called late
//    anywhere: on payday morning the line stays "Making your cash last until
//    today's pay comes in".
// 4. Cash above what the walk needs never raises the number: the number is
//    the smaller of the two, and the extra is shown, not spent ("$X beyond
//    your bill cushion isn't counted").
// 5. No income found: income is $0, so the number is $0 ("We couldn't find
//    your paycheck"), no averaging and no spreading of cash (Ben, Dec 4:
//    spreading $15,500 of savings at $443 a day was "unacceptable"). When the
//    transactions could not be read, or the bank has not sent enough yet, the
//    number is $0 the same way, marked as income unknown rather than none.
//    Living on savings will be the student's own choice (SavingsDrawdown).
// 6. Rollover within the month (Ben, Dec 7: "not spending $6 today should
//    make tomorrow higher"). The month's spending money is the pace × the days
//    in this calendar month. What is left of it after spending since the 1st
//    (the This month rule, outside the bills the student pays and their
//    payments, two Zelle halves or next month's rent sent early included),
//    spread over the days left, today included, is the income side of the
//    number. Not spending today raises every day left a little; spending over
//    the pace lowers them. A month, not a pay period: bills, This month and
//    the savings goal are monthly. Money not spent rolls over only as far as
//    the cash beyond what the bills need at the pace (the walk's slack): the
//    rest is kept for bills, so the rollover never spends the money that
//    keeps rent paid. Spending that could not be read: the pace, as before.
//    The number is the smaller of this and the look-ahead.
// 7. A bill cushion, the first tier of an emergency fund (Ben, Dec 7: enough
//    cash that bills never wait on a paycheck). When cash alone will not
//    carry the student through the look-ahead at the pace (the walk's slack
//    is below $0), the shortfall is the cushion to build. It is set aside a
//    little each day, like the savings goal, from the month's spending money:
//    the shortfall ÷ the look-ahead's days (35 at least), never more than
//    half the pace a day (CUSHION_MAX_SHARE), so the number never collapses.
//    It is ready on the day it fills at that rate (readyBy). Not "the
//    shortfall ÷ a month's days" each day: that would set aside a 30th of what is left
//    every day, so the cushion would never be done. Not a fixed month end
//    (the first rule, Dec 7): its date jumped from Jan 31 to Dec 31 when a
//    student had more cash, so $200 gave $15.57 a day where $150 gave
//    $18.50. Not the days left in this month (the second, audit of Dec 8):
//    on the month's last day the whole shortfall, capped at half the pace,
//    was taken in one day and a thirtieth of it the next, so the number fell
//    by half on the 31st with nothing spent; and spread over fewer days than
//    the shortfall is measured over, a higher pace added more to the cushion
//    than to the pace, so more pay lowered the number. Over the window it is
//    measured on, more cash is a smaller cushion and more pay at most a cent
//    a day more of it: the number never falls with either. The slack is
//    worked out from the real cash each day, at the month's pace in whole
//    cents, so money not spent closes the gap on its own, and a cushion built
//    is never spent by the rollover (step 6). The look-ahead still caps the
//    number.
// 8. This month's spending money is set on the 1st (Dec 7). The pay estimate
//    moves when a paycheck lands (the second lowest of the last 62 days is a
//    different paycheck after each one), and the rollover in step 6 priced the
//    days already gone at today's pace, so one test student's number swung
//    $11.18, $7.25, $12.62 on three days with nothing spent differently. So
//    the month's pace is worked out from the income the detector found as of
//    the 1st (rows posted before the 1st, monthIncome; the detector is pure
//    over transactions, so no migration and nothing saved), with today's
//    answers, found bills and savings goal, and that pace prices the whole
//    month: its spending money, the money not spent, the slack and the
//    cushion. A paycheck that lands mid-month changes nothing until the 1st.
//    No income found as of the 1st but found now (a new job this month): today's
//    pace. Answers the student edits mid-month apply from the moment they are
//    saved, to the whole month: rent raised by $100 on the 15th takes about
//    $100 off the days left, because this month's rent is the new amount (only
//    income is set on the 1st: it is the one input that changes on its own).
//    The look-ahead (step 3) still uses today's income and caps the number with
//    real cash, so a job that ends mid-month never spends cash that is not there.
// 9. Bills every 3, 6 or 12 months (Ben, Dec 7: car insurance, a yearly
//    subscription, registration). Found in 2 years of transactions on the
//    server after a bank sync, at most once a day, and saved
//    (lib/safe-to-spend/long-bills.ts, table long_cycle_bills), so Home never
//    reads 2 years (Ben: "the site is too slow already"); the planner gets the
//    handful saved (longBills). Each is set aside a little every day until it
//    is due, through the same path as a bill with no date: in the pace at its
//    share of a month ($600 a year is $50 a month, "Bills every few months"),
//    and in the look-ahead at its amount ÷ the days from when we started
//    setting it aside (`since`: the day after it was last paid, or the day it
//    was first found) to its due date. That rate is fixed for the cycle: worked
//    out again each day from today it would rise every day as the date nears.
//    What that rate has set aside since `since`, before today, is already
//    owed to the bill: the walk holds it from its first day, so the rollover
//    never spends it (Dec 8). Once its due date is in the look-ahead, the walk takes its full amount on
//    that date, as a dated bill (audit, Dec 8): the money set aside so far is
//    in the cash, and only taking it whole keeps the rollover from spending
//    it. Past its due date with no payment seen it is still owed: held today
//    in full and kept in the pace for up to LONG_LATE_DAYS, while the payment
//    posts and the next sync finds the next cycle. A bill the student
//    answered for (tuition every semester) is never counted twice.
// 10. Income with no schedule (Ben, Dec 7, section 3 of the v2.1 proposal):
//    gig payouts, tips, family money now and then, cash deposits. The student
//    answers "What's the least you're sure you'll make in a month?"
//    (income-questions.ts: prefilled with their lowest of the last 3 full
//    months, never above the average), and when no paycheck on a schedule is
//    counted, that answer is the month's income for the pace, spread over the
//    month, never on paydays: the look-ahead counts only the cash already
//    received and nothing scheduled (its window is LOOKAHEAD_DAYS), so the
//    number never spends money that has not come in. When cash is what holds
//    the number down and no bill is, the line says so: "Counting only money
//    you have now". No answer: $0, as in step 5, with a next step to answer.
//    The server passes the answer only while money with no schedule is still
//    found, and never above its 3-month average now (plan-inputs.ts,
//    leastCountedCents; audit, Dec 8: an answer saved once counted forever).
//    A new job's first paychecks are counted once the student says so ("Is
//    this your paycheck?" after 2, "How often are you paid?" after 1), as
//    streams like any other (income-questions.ts, probableStreams); a payer
//    they said No to is never counted (plan-inputs.ts).
//
// Money is cents; the walk keeps fractions (a $50 goal is 164.47¢ a day) and
// the daily numbers are rounded down to the cent at the end.

import { BUDGET_CATEGORIES, censeCategory, censeCategoryOfDetailed, type CategoryKey } from "@/lib/budget/categories";
import { billLine } from "@/lib/budget/lines";
import type { RecurringCandidate } from "@/lib/budget/recurring";
import { addDays, datesOnDay, dayInMonth, daysInMonth as monthLength } from "@/lib/reminders/schedule";

import { BILL_CATEGORIES, isCounted, type BalanceRow, type Bill, type BillAnswer } from "./compute";

// A month's money is spread over that month's own days (Ben, Dec 9; until
// then 30.4, an average month). So a month's spending money is exactly what
// is left each month: a 30.4-day rate x 31 days was $97.65 for a $95.96
// month, and How it adds up showed two amounts for one month. The rate
// changes on the 1st with the month's length (28 to 31 days).
export function daysPerMonthOn(date: string): number {
  const [year, month] = date.split("-").map(Number);
  return monthLength(year, month);
}
// The look-ahead runs at least this many days, today included, then on to
// the main income's next payday, so every monthly bill is seen once and the
// window ends where cash refills. Open for Ben (research note, Dec 4).
export const LOOKAHEAD_DAYS = 35;
// "Includes $X you didn't spend this month" (or "Lowered by $X you spent over
// pace") shows from this much, so a coffee's rounding is not news.
export const ROLLOVER_NOTE_MIN_CENTS = 500;
// "$X beyond your bill cushion isn't counted" shows from this much.
export const BEYOND_CUSHION_MIN_CENTS = 100;
// Ben's rule for the bill cushion (Dec 7): build it aggressively, within
// about a month, "but never so fast that the number collapses": at most this
// share of the pace a day goes to it. Open to tuning.
export const CUSHION_MAX_SHARE = 0.5;
// A shortfall under this is rounding, not a cushion to build.
export const CUSHION_MIN_CENTS = 100;
// The cushion's shortfall is spread over the look-ahead's days, never fewer
// than this (audit, Dec 8): spread over the days left in the month, it was
// the whole shortfall on the 31st and a thirtieth of it on the 1st, so the
// number fell by half on the month's last days with nothing spent; and a
// higher pace (more pay, a higher answer) could take more off the number
// than it added.
export const CUSHION_SPREAD_DAYS = LOOKAHEAD_DAYS;
// Past a year at half the pace, the cushion is built at that rate with no date.
const CUSHION_MAX_DAYS = 366;

// What a stream's paycheck is (Ben, Dec 4 and Dec 7): a low recent paycheck
// the detector matched (lowestCents, payAmounts in recurring.ts: the second
// lowest of the last two months, or the lowest with fewer than four), what a
// student would call guaranteed. "median" is the detector's typical paycheck.
export const PAYCHECK_AMOUNT: "median" | "lowest" = "lowest";

export type PayCadence = "weekly" | "biweekly" | "semimonthly" | "monthly";
export type Payday = number | "last";

// The fewest paychecks any month has, by schedule (Ben, Nov 14 and Dec 4).
export const PAYCHECKS_PER_MONTH: Record<PayCadence, number> = { weekly: 4, biweekly: 2, semimonthly: 2, monthly: 1 };

// One income stream on a detected schedule, as the detector's candidate
// (RecurringCandidate, kind "income") reads. nextDate is its next expected
// payday (it can be a day or two past when a paycheck is late).
export type IncomeStream = {
  // The detector's key for the payer (a hash), so an answer about them
  // ("Is this your paycheck?", No) finds the stream. Left out: none.
  key?: string;
  name: string;
  familySupport: boolean;
  amountCents: number;
  // The stream's typical paycheck (the detector's median), when it differs from
  // the counted one: a pending deposit near either is that paycheck arriving.
  typicalCents?: number;
  nextDate: string;
  // How many days from its scheduled payday this student's pay has been
  // landing (the detector's landsDays): −2 is two days early. Left out: 0.
  landsDays?: number;
  // The day this stream began to be counted, when it was not in the pay
  // found as of the 1st (step 8): the day the student said Yes or how often
  // they are paid, or the day the detector first found it. This month's pace
  // adds it from then, never before. Left out: today.
  countedFrom?: string;
  // How often it pays is only what the student picked after one paycheck
  // ("New job? How often are you paid?"), not yet seen (Dec 8: a monthly job
  // answered "Every two weeks" spent cash on a payday that never came). The
  // pace counts it; the look-ahead expects none of its paydays, cash only, as
  // for income with no schedule, until a second paycheck shows the schedule.
  unconfirmed?: true;
} & (
  | { cadence: "weekly" | "biweekly" }
  // paydayDay: the detector's day of the month, or "last" (every paycheck
  // seen fell on its month's last day). Left out: nextDate's own day.
  | { cadence: "monthly"; paydayDay?: Payday }
  | { cadence: "semimonthly"; paydayDays: readonly [Payday, Payday] }
);

// A bill every 3, 6 or 12 months, as the server found and saved it
// (long-bills.ts, step 9). since: the first day it is set aside for this
// cycle; nextDue: when it is next due; lastSeen: its last payment.
export type LongCadence = "quarterly" | "semiannual" | "annual";
export const LONG_CADENCE_MONTHS: Record<LongCadence, number> = { quarterly: 3, semiannual: 6, annual: 12 };
export type LongBill = {
  key: string;
  name: string;
  amountCents: number;
  cadence: LongCadence;
  nextDue: string;
  lastSeen: string;
  since: string;
  categoryDetailed: string | null;
};
// How long past its due date a long bill stays in the pace with no payment
// seen: the payment posting and the next daily reading finding it.
export const LONG_LATE_DAYS = 30;
// How far a long bill's amount may move between payments and still be the
// same bill (Ben, Dec 7): 15%, or 35% for insurance and utilities, whose
// premiums and seasons move more. Shared by the server's reading and by
// spentThisMonth, which leaves the payment itself out of spending.
export const LONG_AMOUNT_SHARE = 0.15;
export const LONG_LOOSE_AMOUNT_SHARE = 0.35;
export function longAmountShare(category: string | null, categoryDetailed: string | null): number {
  const loose = categoryDetailed === "GENERAL_SERVICES_INSURANCE" || (category === "RENT_AND_UTILITIES" && categoryDetailed !== "RENT_AND_UTILITIES_RENT");
  return loose ? LONG_LOOSE_AMOUNT_SHARE : LONG_AMOUNT_SHARE;
}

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
    const base = {
      key: candidate.key,
      name: candidate.name,
      familySupport: candidate.familySupport === true,
      amountCents,
      typicalCents: candidate.amountCents,
      nextDate: candidate.nextDate,
      ...(candidate.landsDays ? { landsDays: candidate.landsDays } : {}),
    };
    if (candidate.cadence === "semimonthly") return [{ ...base, cadence: "semimonthly", paydayDays: candidate.paydayDays }];
    if (candidate.cadence === "monthly") return [{ ...base, cadence: "monthly", ...(candidate.paydayDay === undefined ? {} : { paydayDay: candidate.paydayDay }) }];
    return [{ ...base, cadence: candidate.cadence }];
  });
}

// How close a pending deposit must be to a stream's next payday, in days,
// and to its paycheck, as a share, to be that paycheck arriving.
const PENDING_PAYDAY_DAYS = 2;
const PENDING_AMOUNT_SHARE = 0.3;

// A pending deposit is not something the detector reads, but a bank's
// available balance may already include it. One that lands within 2 days of
// a stream's next payday, for about its paycheck, is that paycheck: the
// stream moves on to the payday after, so it is never counted twice. Each
// deposit goes to the stream it is closest to (amount, then date), whatever
// order the streams come in: Mom's $400 is never taken as Job's $500.
export function withPendingPaychecks(
  streams: readonly IncomeStream[],
  pending: readonly { posted_on: string; amount_cents: number }[],
): IncomeStream[] {
  const pairs: { stream: number; row: number; share: number; days: number }[] = [];
  streams.forEach((stream, s) => {
    if (!(stream.amountCents > 0)) return;
    pending.forEach((row, r) => {
      if (!(row.amount_cents < 0)) return;
      // Near the counted paycheck or the typical one: variable pay often posts above the lowest.
      const share = Math.min(
        ...[stream.amountCents, stream.typicalCents ?? stream.amountCents].filter((cents) => cents > 0).map((cents) => Math.abs(-row.amount_cents - cents) / cents),
      );
      // Near the scheduled payday, or the day this student's pay has been landing.
      const days = Math.min(
        ...[stream.nextDate, addDays(stream.nextDate, stream.landsDays ?? 0)].map((date) => Math.abs(Date.parse(`${row.posted_on}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000),
      );
      if (share <= PENDING_AMOUNT_SHARE && days <= PENDING_PAYDAY_DAYS) pairs.push({ stream: s, row: r, share, days });
    });
  });
  pairs.sort((a, b) => a.share - b.share || a.days - b.days || a.stream - b.stream || a.row - b.row);
  const movedStreams = new Set<number>();
  const usedRows = new Set<number>();
  for (const pair of pairs) {
    if (movedStreams.has(pair.stream) || usedRows.has(pair.row)) continue;
    movedStreams.add(pair.stream);
    usedRows.add(pair.row);
  }
  return streams.map((stream, s) => {
    if (!movedStreams.has(s)) return stream;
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
  // The student's posted payments from the last 40 days (recentPayments in
  // plan-inputs.ts): a bill already paid early or on its due date is not
  // kept back again. Left out: none.
  payments?: Payment[];
  // Whether the transactions behind `income` were read: failed (a read error)
  // and too_new (the bank has not sent enough yet) mean income unknown, and
  // `income` is ignored. Left out: ok.
  incomeRead?: "ok" | "failed" | "too_new";
  // Spending since the 1st outside the bills the student pays
  // (spentThisMonth()); null when it could not be read.
  spentThisMonthCents: number | null;
  // The streams the detector found as of the 1st of this month, from rows
  // posted before it (monthIncomeFromTransactions, step 8): they set this
  // month's pace. Left out or empty: today's income does.
  monthIncome?: IncomeStream[];
  // Bills every 3, 6 or 12 months, as saved after the last sync (step 9).
  // Left out: none (the table is not there yet, or none were found).
  longBills?: LongBill[];
  // "The least you're sure you'll make in a month" (step 10), counted only
  // when no paycheck on a schedule is. Left out or null: not answered.
  leastMonthlyCents?: number | null;
  // Numbers the student typed on Your money's This month (Ben, Dec 8, option
  // 2: "what you type is what it uses"). Typed income replaces the income the
  // pace counts, from the day it was typed; a typed need line (Rent and bills,
  // Groceries, ...) replaces what the pace counts for that line. Wants are
  // what the number is for, so typed wants never change it. Bills with a due
  // date are still kept back on their dates in the look-ahead. Left out: none.
  typed?: TypedAmounts;
};

// The need lines of This month (categories.ts, group "need").
export const NEED_LINES = BUDGET_CATEGORIES.filter((category) => category.group === "need").map((category) => category.key) as CategoryKey[];

export type TypedAmounts = {
  // Typed income a month, and the day it was typed (YYYY-MM-DD).
  income: { monthlyCents: number; typedOn: string } | null;
  // Typed need lines, a month each.
  needs: Partial<Record<CategoryKey, number>>;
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

// What the safe number is keeping back: a bill on its date (answered or
// found); cash that must last until money comes in on `date`; the cards; a
// balance already below $0; the savings goal; or a bill with no date
// (tuition, groceries spread through the month), by its monthly amount.
export type Protecting =
  | { kind: "bill"; bill: Bill; amountCents: number; date: string }
  | { kind: "found"; name: string; amountCents: number; date: string }
  | { kind: "payday"; date: string }
  | { kind: "cards"; amountCents: number }
  | { kind: "overdrawn"; amountCents: number }
  | { kind: "savings"; amountCents: number }
  | { kind: "undated"; bill: Bill; amountCents: number }
  // Income with no schedule (step 10): no pay is counted before it lands.
  | { kind: "on_hand" };

// found: a paycheck on a schedule. not_found: the bank was read and none was
// found. read_failed: the transactions could not be read. reading: the bank
// has not sent enough history yet (right after linking).
export type IncomeStatus = "found" | "not_found" | "read_failed" | "reading";

export type LookAhead = {
  // Today through this date, both included: the day cash is tightest.
  through: string;
  days: number;
  // Paychecks expected after today, on or before `through`.
  payInCents: number;
  // Bills (answered and found) due today through `through`, not already paid.
  billsCents: number;
  // Bills with no date and the savings goal, a little each day, over `days`.
  setAsideCents: number;
  leftCents: number;
};

// This month's side of the number, when income was found and spending since
// the 1st was read, so How it adds up shows it without working it out again.
// The rows add up exactly: monthSpendingCents − spentCents − keptCents =
// leftCents, and dailyCents is leftCents ÷ daysLeft, rounded down, never
// below 0. (keptCents and cushionCents are both cash held back for bills.)
export type Rollover = {
  // The month's pace a day (step 8): from the income found as of the 1st, or
  // today's pace when none was found then. monthSpendingCents is this × daysInMonth.
  paceDailyCents: number;
  // The 1st, when the pace was set from the income found then; null when it is today's.
  paceSetOn: string | null;
  // The day today's pace began, when pay counted since the 1st raised it
  // (step 8: the days before are priced at the pace then); null when the
  // month has one pace. monthSpendingCents is then the sum of each day's pace.
  paceFrom: string | null;
  daysInMonth: number;
  // Today through the month's last day, both included.
  daysLeft: number;
  // The month's spending money: this month's paceDailyCents × daysInMonth.
  monthSpendingCents: number;
  // Spending since the 1st (spentThisMonthCents).
  spentCents: number;
  // Money the days before today left unspent that the bills still need
  // (beyond the walk's slack), kept for them rather than rolled over.
  keptCents: number;
  // The bill cushion over the days left: cushion.dailyCents × daysLeft; 0 with none.
  cushionCents: number;
  leftCents: number;
  dailyCents: number;
  // What the days before today add to the days left (above 0: money not
  // spent) or take from them (below 0: spent over the pace), after keptCents.
  rolledCents: number;
};

// The bill cushion being built: the cash short of carrying the student
// through the look-ahead at the pace, set aside dailyCents a day until
// readyBy, the day it fills at that rate (null past a year at half the pace).
export type Cushion = { neededCents: number; dailyCents: number; readyBy: string | null };

export type SafeToSpendPlan = {
  model: "v2";
  today: string;
  // The number: whole cents, never below 0.
  dailyCents: number;
  // pace: the income side is the number (this month's spending money left,
  // spread over the days left, or the pace when spending was not read).
  // safety: the look-ahead lowered it. no_income: no paycheck found, $0.
  limitedBy: "pace" | "safety" | "no_income";
  incomeFound: boolean;
  incomeStatus: IncomeStatus;
  streams: PlanStream[];
  // "The least you're sure you'll make in a month" when it is the income the
  // pace counts (step 10); null when a paycheck on a schedule is, or with no answer.
  leastMonthlyCents: number | null;
  // Typed on This month and counted (option 2, Dec 8): the income a month
  // (null when not typed), and how much the typed need lines move the bills a
  // month (+ more, − less than found), with their labels. Null: none typed.
  typedIncomeMonthlyCents: number | null;
  typedNeeds: { lines: string[]; adjustCents: number } | null;
  incomeMonthlyCents: number;
  billsMonthlyCents: number;
  // Monthly payments found in the bank that no answer covers, each with its
  // next date, and their total a month.
  foundBills: { name: string; amountCents: number; nextDate: string }[];
  foundBillsMonthlyCents: number;
  // Bills every 3, 6 or 12 months (step 9), each with its share of a month
  // (rounded up) and what the look-ahead sets aside for it today (rounded
  // up; 0 once past its due date), and their total a month.
  longBills: { name: string; cadence: LongCadence; amountCents: number; nextDue: string; monthlyCents: number; dailyCents: number }[];
  longBillsMonthlyCents: number;
  savingsMonthlyCents: number;
  // Income − bills − found bills − bills every few months − savings, a month;
  // below 0 when they are more than income. With no income found, income is $0.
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
  // The look-ahead's working at its tightest day, when it is the number
  // (limitedBy "safety"), so How it adds up can show the cash side (Ben, Dec 6:
  // the step from pace to a lower number was one unexplained line). The rows
  // add up exactly: cash − cards + pay in − bills − set aside = left, and the
  // number is left ÷ days, rounded down, never below 0. Null otherwise.
  lookAhead: LookAhead | null;
  // Cash the pace never touches; null with no income or when not limited by pace.
  beyondCushionCents: number | null;
  spentThisMonthCents: number | null;
  // This month's spending money, spent and left; null with no income or no spending read.
  rollover: Rollover | null;
  // The bill cushion being built; null when cash already carries the pace.
  cushion: Cushion | null;
};

const isDueDay = (day: number | null): day is number => day !== null && Number.isInteger(day) && day >= 1 && day <= 31;
// A bill's due day, or null when it has none. Groceries saved with day 31 (Penny's
// first reading, #137) mean "through the month", as Your money, Today shows them.
const dueDayOf = (answer: BillAnswer): number | null =>
  isDueDay(answer.dueDay) && !(answer.bill === "groceries" && answer.dueDay === 31) ? answer.dueDay : null;
const pays = (answer: BillAnswer) => (answer.coveredBy === "me" || answer.coveredBy === "split") && (answer.monthlyCents ?? 0) > 0;
const ymd = (date: string) => date.split("-").map(Number) as [number, number, number];
const isDate = (date: unknown): date is string => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
const daysFrom = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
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
  // A monthly payday is the detector's day (paydayDay, read from every
  // paycheck seen), never guessed from nextDate alone: a payday on the 28th
  // seen in February stays on the 28th in March.
  const anchors: Payday[] =
    stream.cadence === "semimonthly" ? [...stream.paydayDays] : [(stream.cadence === "monthly" ? stream.paydayDay : undefined) ?? ymd(stream.nextDate)[2]];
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
  // Two payday days on one date (15 and 15, or 30 and "last" in February) are one paycheck.
  return [...new Set(dates)].sort();
}

// Whether two readings are the same stream: the detector's key, or the same
// name (a payer whose key moved, so pay is never counted twice).
export const isSameStream = (a: Pick<IncomeStream, "key" | "name">, b: Pick<IncomeStream, "key" | "name">) =>
  (a.key !== undefined && a.key === b.key) || a.name === b.name;

// The days a stream's pay is expected after `after` and on or before
// `through`: each scheduled payday (paydaysBetween) moved by landsDays, the
// day this student's pay has been landing. A payday whose landing day has
// passed without the pay is expected on the payday itself, never dropped; one
// whose payday has passed is not counted until it posts, as before.
export function payInDates(stream: IncomeStream, after: string, through: string): string[] {
  const lands = Number.isInteger(stream.landsDays) ? stream.landsDays! : 0;
  if (lands === 0) return paydaysBetween(stream, after, through);
  return paydaysBetween(stream, addDays(after, -Math.max(0, lands)), addDays(through, Math.max(0, -lands)))
    .flatMap((scheduled) => {
      const landing = addDays(scheduled, lands);
      if (landing > after) return landing <= through ? [landing] : [];
      return scheduled > after && scheduled <= through ? [scheduled] : [];
    })
    .sort();
}

// The day a stream's next paycheck is expected: its nextDate moved by landsDays.
const expectedOn = (stream: IncomeStream) => addDays(stream.nextDate, Number.isInteger(stream.landsDays) ? stream.landsDays! : 0);

// A posted transaction, money out above $0 (Plaid's sign).
export type Payment = {
  postedOn: string;
  amountCents: number;
  category: string | null;
  categoryDetailed: string | null;
};

// One of this month's posted transactions, as my_transactions() reads it
// (in_spending is This month's rule, plaid.is_spending).
// leftOutCents: how much of it the student said does not count (Dec 23,
// lib/budget/corrections.ts): someone paid them back, or it was not spending.
export type MonthTransaction = Payment & { inSpending: boolean; leftOutCents?: number };

// What each of the month's rows is to this month's spending: counted (less
// what was left out), left_out (all of it, by the student), bill (it paid a
// bill the pace already budgets), or none (never spending).
export type SpendingPart = "counted" | "left_out" | "bill" | "none";

// A payment sent by transfer (Zelle, Venmo, a bank transfer) is a bill the
// student pays when its amount is within 10% of the bill and it went out
// near the due date: rent sent by Zelle is not spending over pace.
const BILL_MATCH_SHARE = 0.1;
// Near the due date: up to BILL_MATCH_DAYS after it (paid late), and up to
// paidEarlyDays before it. Rent and tuition are often sent a week or more
// ahead (rent by Zelle on the 22nd so the landlord has it by the 1st), so
// they may be 10 days early (audit of #191, Dec 6: rent sent 7 days early was
// counted twice); a phone or car payment ahead of time is rarely more than a
// few days early, and a wider window would let an unrelated transfer of the
// same size pass for it, so other bills keep 5. Measured on the real
// calendar, never as days of a 31-day month.
const BILL_MATCH_DAYS = 5;
const RENT_EARLY_DAYS = 10;
const paidEarlyDays = (bill: Bill | null) => (bill === "rent" || bill === "tuition" ? RENT_EARLY_DAYS : BILL_MATCH_DAYS);

// Whether `date` is within `early` days before, or BILL_MATCH_DAYS after, a
// date on `day` of some month.
const nearDueDay = (date: string, day: number, early: number) => datesOnDay(day, addDays(date, -BILL_MATCH_DAYS), addDays(date, early)).length > 0;

// Which found bills no answer already covers, and the answers with any
// amount a found transfer shows is bigger. A found bill is an answered bill
// when its category is one the student answered for (rent, phone, any "who
// covers"), or when it is within 10% of a bill the student pays and, for a
// dated bill, near its due date (rent sent by Zelle on the 1st). Failing
// that, a transfer out near a dated bill's due date for more than the
// answer is that bill at the bigger amount, counted once (audit, Dec 6: rent
// answered as $500 and a $650 Zelle each 1st, rent and utilities, counted
// $1,150). Each answer covers one found bill at most.
export function coverFoundBills(found: readonly FoundBill[], bills: readonly BillAnswer[]): { open: FoundBill[]; bills: BillAnswer[] } {
  const answeredCategories = new Set(bills.flatMap((answer) => BILL_CATEGORIES[answer.bill]));
  const raised = bills.map((answer) => ({ ...answer }));
  const open = raised.filter(pays);
  const near = (bill: FoundBill, answer: BillAnswer) => {
    const dueDay = dueDayOf(answer);
    return dueDay === null || nearDueDay(bill.nextDate, dueDay, paidEarlyDays(answer.bill));
  };
  const take = (index: number) => open.splice(index, 1)[0];
  const left = found.filter((bill) => {
    if (bill.categoryDetailed !== null && answeredCategories.has(bill.categoryDetailed)) return false;
    const match = open.findIndex((answer) => {
      const cents = answer.monthlyCents ?? 0;
      return Math.abs(bill.amountCents - cents) <= cents * BILL_MATCH_SHARE && near(bill, answer);
    });
    if (match === -1) return true;
    take(match);
    return false;
  });
  const isTransfer = (bill: FoundBill) => bill.categoryDetailed === null || bill.categoryDetailed.startsWith("TRANSFER_OUT");
  return {
    open: left.filter((bill) => {
      if (!isTransfer(bill)) return true;
      const match = open.findIndex((answer) => dueDayOf(answer) !== null && bill.amountCents > (answer.monthlyCents ?? 0) && near(bill, answer));
      if (match === -1) return true;
      take(match).monthlyCents = bill.amountCents;
      return false;
    }),
    bills: raised,
  };
}

// The found bills no answer covers (coverFoundBills).
export function uncoveredFoundBills(found: readonly FoundBill[], bills: readonly BillAnswer[]): FoundBill[] {
  return coverFoundBills(found, bills).open;
}

// The dates a found bill is paid from today through `through`: on its day
// each month from its next date; one already late is due today. Home's
// Coming up and the Calendar date found bills with it too.
export function foundBillDates(bill: Pick<FoundBill, "nextDate">, today: string, through: string): string[] {
  const day = ymd(bill.nextDate)[2];
  const dates = datesOnDay(day, today, through).filter((date) => date >= bill.nextDate);
  return bill.nextDate < today && !dates.includes(today) ? [today, ...dates] : dates;
}

// Each part of a bill split across two transfers (Zelle's daily limit) is
// at least this share of it, so two small unrelated transfers never add up
// to rent.
const SPLIT_PART_SHARE = 0.25;
// The student's own money moved to savings or investments never pays a bill.
const OWN_MONEY_OUT = new Set(["TRANSFER_OUT_SAVINGS", "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS", "TRANSFER_OUT_WITHDRAWAL"]);

// The rows (indices into `rows`, among `open`) that paid a bill of
// `amountCents`: one under the bill's own category for at least 90% of it (a
// split phone bill paid in full counts); else one transfer out within 10% of
// it; else two transfers out that add up to it within 10%. Null when none did.
function paymentFor(rows: readonly Payment[], open: readonly number[], amountCents: number, categories: ReadonlySet<string>): number[] | null {
  if (!(amountCents > 0)) return null;
  const off = (cents: number) => Math.abs(cents - amountCents);
  const byCategory = open.find((i) => rows[i].categoryDetailed !== null && categories.has(rows[i].categoryDetailed!) && rows[i].amountCents >= amountCents * (1 - BILL_MATCH_SHARE));
  if (byCategory !== undefined) return [byCategory];
  const transfers = open.filter((i) => rows[i].category === "TRANSFER_OUT" && rows[i].amountCents > 0 && !OWN_MONEY_OUT.has(rows[i].categoryDetailed ?? ""));
  const single = transfers.filter((i) => off(rows[i].amountCents) <= amountCents * BILL_MATCH_SHARE).sort((a, b) => off(rows[a].amountCents) - off(rows[b].amountCents))[0];
  if (single !== undefined) return [single];
  const parts = transfers.filter((i) => rows[i].amountCents >= amountCents * SPLIT_PART_SHARE);
  for (const [k, a] of parts.entries()) {
    for (const b of parts.slice(k + 1)) if (off(rows[a].amountCents + rows[b].amountCents) <= amountCents * BILL_MATCH_SHARE) return [a, b];
  }
  return null;
}

// Spending since the 1st outside the bills the student pays: This month's
// rule (categories.ts), refunds subtracted and each category kept at or above
// $0 as This month's lines are. A paid bill's own categories are left out, and
// so are the transfers out that paid a dated bill (each due date takes one
// within 10% of the bill, or two halves, sent within 5 days of it, so next
// month's rent sent early is rent too), and a payment of a found bill (within
// 10% and 5 days of its day), or of a bill every few months (within its
// share, from 10 days before its due date or last payment to 5 after): the
// pace already budgets them.
export function spentThisMonth(rows: readonly MonthTransaction[], bills: BillAnswer[], found: readonly FoundBill[] = [], long: readonly LongBill[] = []): number {
  return monthSpending(rows, bills, found, long).cents;
}

// The same, with what each row (in the order given) is to it, so the list
// behind the number is the number's own. A payment is matched to a bill at its
// full amount, never at what is left of it: half of a $1,200 ski house a
// friend paid back is not the student's $600 rent (review, Dec 23). So $1,200
// of rent a roommate paid half of counts $600 too much, never too little,
// until the student leaves it all out.
export function monthSpending(rows: readonly MonthTransaction[], bills: BillAnswer[], found: readonly FoundBill[] = [], long: readonly LongBill[] = []): { cents: number; parts: SpendingPart[] } {
  const covered = coverFoundBills(found, bills);
  const paid = covered.bills.filter(pays);
  const billCategories = new Set(paid.flatMap((answer) => BILL_CATEGORIES[answer.bill]));
  const foundOpen = covered.open;
  const longOpen = long.filter((bill) => Number.isSafeInteger(bill.amountCents) && bill.amountCents > 0);
  const order = rows.map((_, index) => index).sort((a, b) => rows[a].postedOn.localeCompare(rows[b].postedOn));
  const sorted = order.map((index) => rows[index]);
  const leftOut = (row: MonthTransaction) => (row.amountCents > 0 ? Math.min(row.leftOutCents ?? 0, row.amountCents) : 0);
  const net = sorted.map((row) => ({ ...row, amountCents: row.amountCents - leftOut(row) }));
  const parts: SpendingPart[] = rows.map(() => "none");
  const billPayments = new Set<number>();
  if (sorted.length > 0) {
    const from = addDays(sorted[0].postedOn, -BILL_MATCH_DAYS);
    const through = addDays(sorted[sorted.length - 1].postedOn, RENT_EARLY_DAYS);
    const transfers = sorted.flatMap((row, i) =>
      row.inSpending && row.category === "TRANSFER_OUT" && net[i].amountCents > 0 && !(row.categoryDetailed !== null && billCategories.has(row.categoryDetailed)) ? [i] : [],
    );
    for (const answer of paid) {
      const dueDay = dueDayOf(answer);
      if (dueDay === null) continue;
      for (const date of datesOnDay(dueDay, from, through)) {
        const open = transfers.filter((i) => !billPayments.has(i) && sorted[i].postedOn >= addDays(date, -paidEarlyDays(answer.bill)) && sorted[i].postedOn <= addDays(date, BILL_MATCH_DAYS));
        for (const i of paymentFor(sorted, open, answer.monthlyCents ?? 0, new Set()) ?? []) billPayments.add(i);
      }
    }
  }
  const byCategory = new Map<CategoryKey, number>();
  for (const [i, row] of sorted.entries()) {
    if (!row.inSpending) continue;
    const key = censeCategory(row.category, row.categoryDetailed);
    if (key === null) continue;
    if (billPayments.has(i) || (row.categoryDetailed !== null && billCategories.has(row.categoryDetailed))) {
      parts[order[i]] = "bill";
      continue;
    }
    const netCents = net[i].amountCents;
    if (row.amountCents > 0 && netCents === 0) {
      parts[order[i]] = "left_out";
      continue;
    }
    if (row.amountCents > 0) {
      const match = foundOpen.findIndex((bill) =>
        Math.abs(row.amountCents - bill.amountCents) <= bill.amountCents * BILL_MATCH_SHARE && nearDueDay(row.postedOn, ymd(bill.nextDate)[2], BILL_MATCH_DAYS));
      if (match !== -1) {
        foundOpen.splice(match, 1);
        parts[order[i]] = "bill";
        continue;
      }
      const longMatch = longOpen.findIndex((bill) =>
        Math.abs(row.amountCents - bill.amountCents) <= bill.amountCents * longAmountShare(row.category, bill.categoryDetailed ?? row.categoryDetailed) &&
        [bill.nextDue, bill.lastSeen].some((date) => row.postedOn >= addDays(date, -RENT_EARLY_DAYS) && row.postedOn <= addDays(date, BILL_MATCH_DAYS)));
      if (longMatch !== -1) {
        longOpen.splice(longMatch, 1);
        parts[order[i]] = "bill";
        continue;
      }
    }
    // Money in counts as a refund only under a category (D35, D37).
    if (row.amountCents < 0 && row.category === null) continue;
    parts[order[i]] = "counted";
    byCategory.set(key, (byCategory.get(key) ?? 0) + netCents);
  }
  return { cents: [...byCategory.values()].reduce((sum, cents) => sum + Math.max(0, cents), 0), parts };
}

// A bill already paid is not kept back again: a payment posted on its due
// date or in the paidEarlyDays before it (rent sent by Zelle on the 22nd
// for the 1st, or posted the morning it is due) is that date's payment.
// How long an answered bill past its due date, with no payment seen, is still
// held: 10 early for rent, then 7 late, well within the 40 days of payments
// the planner reads (recentPayments).
const LATE_DAYS = 7;

export function planSafeToSpend(input: PlanInput): SafeToSpendPlan {
  const { today } = input;
  ymd(today);
  // A non-finite amount (the database's checks block these) counts as $0, so
  // the number is never NaN.
  const finite = (cents: number) => (Number.isFinite(cents) ? cents : 0);
  const accounts = input.accounts.map((a) => ({ ...a, balanceCents: finite(a.balanceCents) }));
  const bills = input.bills.map((answer) => (answer.monthlyCents === null ? answer : { ...answer, monthlyCents: finite(answer.monthlyCents) }));
  // A bank account below $0 always counts, ticked or not: an overdraft is
  // never hidden by not counting the account.
  const cashCents = accounts
    .filter((a) => isCounted(a) || (a.kind !== "card" && a.balanceCents < 0))
    .reduce((sum, a) => sum + a.balanceCents, 0);
  // A card paid past zero owes nothing; it does not add cash.
  const cardCents = accounts.filter((a) => a.kind === "card").reduce((sum, a) => sum + Math.max(0, a.balanceCents), 0);
  const savingsMonthlyCents = Math.max(0, finite(input.savingsMonthlyCents));
  const spentThisMonthCents = input.spentThisMonthCents === null ? null : finite(input.spentThisMonthCents);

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
        nextPayday: payInDates(stream, today, lookFrom)[0] ?? stream.nextDate,
      };
    });
  const scheduled = income.filter((stream) => Number.isSafeInteger(stream.amountCents) && stream.amountCents > 0);
  // Step 10: the least the student is sure to make, only when no paycheck on
  // a schedule is counted (it is all their income, never added to a paycheck).
  const least = input.leastMonthlyCents;
  const leastMonthlyCents = incomeRead === "ok" && streams.length === 0 && typeof least === "number" && Number.isSafeInteger(least) && least >= 0 ? least : null;
  // Income typed on This month (option 2, Dec 8) is the income the pace
  // counts, whatever the bank shows: the student's own number.
  const typedIncome = input.typed?.income && Number.isSafeInteger(input.typed.income.monthlyCents) && input.typed.income.monthlyCents >= 0 && isDate(input.typed.income.typedOn)
    ? input.typed.income
    : null;
  const incomeFound = streams.length > 0 || leastMonthlyCents !== null || typedIncome !== null;
  const incomeStatus: IncomeStatus = typedIncome !== null ? "found" : incomeRead === "failed" ? "read_failed" : incomeRead === "too_new" ? "reading" : incomeFound ? "found" : "not_found";
  const incomeMonthlyCents = typedIncome !== null ? typedIncome.monthlyCents : streams.reduce((sum, stream) => sum + stream.monthlyCents, 0) + (leastMonthlyCents ?? 0);

  // 2. Pace. Found bills count only once the bank was read (as income does).
  // An answered bill that a bigger transfer near its due date shows is
  // counted once, at the bigger amount (coverFoundBills).
  const covered = incomeRead === "ok"
    ? coverFoundBills((input.foundBills ?? []).filter((bill) => Number.isSafeInteger(bill.amountCents) && bill.amountCents > 0), bills)
    : { open: [], bills };
  const paid = covered.bills.filter(pays);
  const billsMonthlyCents = paid.reduce((sum, answer) => sum + (answer.monthlyCents ?? 0), 0);
  const found = covered.open;
  const foundBillsMonthlyCents = found.reduce((sum, bill) => sum + bill.amountCents, 0);
  // Bills every few months (step 9), once the bank was read, as found bills.
  // One whose category the student answered for (tuition each semester) is
  // that answer, never counted twice.
  const answeredCategories = new Set(bills.flatMap((answer) => BILL_CATEGORIES[answer.bill]));
  const longBills = (incomeRead === "ok" ? (input.longBills ?? []) : [])
    .filter((bill) => Number.isSafeInteger(bill.amountCents) && bill.amountCents > 0 && Object.hasOwn(LONG_CADENCE_MONTHS, bill.cadence))
    .filter((bill) => isDate(bill.nextDue) && isDate(bill.since) && today <= addDays(bill.nextDue, LONG_LATE_DAYS))
    .filter((bill) => !(bill.categoryDetailed !== null && answeredCategories.has(bill.categoryDetailed)))
    .map((bill) => {
      // Set aside from `since` (never after today) through its due date, both included.
      const from = bill.since < today ? bill.since : today;
      const days = daysFrom(from, bill.nextDue) + 1;
      const monthlyCents = Math.ceil(bill.amountCents / LONG_CADENCE_MONTHS[bill.cadence]);
      return { ...bill, monthlyCents, cycleDaily: days >= 1 ? bill.amountCents / days : 0 };
    });
  const longBillsMonthlyCents = longBills.reduce((sum, bill) => sum + bill.monthlyCents, 0);
  // Need lines typed on This month (option 2, Dec 8): each replaces what the
  // pace counts on that line (answered bills, found bills and bills every few
  // months, put on the line the bank would use), so the bills a month move by
  // typed − counted. Dated bills are still kept back on their dates below.
  const typedNeeds = typedNeedsAdjust(input.typed?.needs ?? {}, paid, found, longBills);
  const typedAdjustCents = typedNeeds?.adjustCents ?? 0;
  const leftMonthlyCents = incomeMonthlyCents - billsMonthlyCents - foundBillsMonthlyCents - longBillsMonthlyCents - typedAdjustCents - savingsMonthlyCents;
  const paceExact = incomeFound ? Math.max(0, leftMonthlyCents) / daysPerMonthOn(today) : null;
  const paceDailyCents = paceExact === null ? null : floorCents(paceExact);

  // This month's pace (step 8): set from the income found as of the 1st, with
  // today's answers, found bills and goal, when spending since the 1st was
  // read (the rollover is what it prices). Pay counted since the 1st that was
  // not found then (a new job the student said Yes to, a payer the detector
  // found mid-month) adds its monthly amount from the day it was counted
  // (countedFrom), never to the days before (audit, Dec 8: a Yes on Dec 18
  // while family money was found on the 1st left the number at $0 until
  // February; counting it from the 1st would roll 17 days of pay that never
  // came over as money not spent). With no income found then, the days
  // before are priced at $0, or at the least the student is sure of. With
  // monthIncome left out: today's pace, all month. Null exactly when
  // paceExact is.
  const monthStreams = incomeRead === "ok" ? (input.monthIncome ?? []).filter((stream) => Number.isSafeInteger(stream.amountCents) && stream.amountCents > 0) : [];
  const priced = paceExact !== null && spentThisMonthCents !== null && incomeRead === "ok" && input.monthIncome !== undefined;
  const setOnFirst = priced && monthStreams.length > 0;
  const monthIncomeCents = monthStreams.reduce((sum, stream) => sum + PAYCHECKS_PER_MONTH[stream.cadence] * stream.amountCents, 0);
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  const addedStreams = priced
    ? scheduled
        .filter((stream) => !monthStreams.some((then) => isSameStream(then, stream)))
        .map((stream) => {
          const from = stream.countedFrom !== undefined && isDate(stream.countedFrom) ? stream.countedFrom : today;
          return { from: from < firstOfMonth ? firstOfMonth : from > today ? today : from, monthlyCents: PAYCHECKS_PER_MONTH[stream.cadence] * stream.amountCents };
        })
    : [];
  const outgoingMonthlyCents = billsMonthlyCents + foundBillsMonthlyCents + longBillsMonthlyCents + typedAdjustCents + savingsMonthlyCents;
  const monthBaseCents = monthStreams.length > 0 ? monthIncomeCents : (leastMonthlyCents ?? 0);
  // Typed income counts from the day it was typed (as a Yes does), so the
  // days before keep the pace they had and the number never jumps.
  const typedFrom = typedIncome === null ? null : typedIncome.typedOn < firstOfMonth ? firstOfMonth : typedIncome.typedOn;
  const monthIncomeOn = (date: string): number =>
    typedIncome !== null && typedFrom !== null && typedFrom <= date
      ? typedIncome.monthlyCents
      : monthBaseCents + addedStreams.reduce((sum, stream) => sum + (stream.from <= date ? stream.monthlyCents : 0), 0);
  // This month's pace on `date`, a day.
  // This month's money on `date`, a month: what the pace on that day is made from.
  const monthMoneyOn = (date: string): number => (priced ? Math.max(0, monthIncomeOn(date) - outgoingMonthlyCents) : Math.max(0, leftMonthlyCents));
  const monthPaceOn = (date: string): number | null => (priced ? monthMoneyOn(date) / daysPerMonthOn(date) : paceExact);
  const monthPaceExact = monthPaceOn(today);

  // 3. The window: at least LOOKAHEAD_DAYS, then on to the main income's payday.
  const minEnd = addDays(today, LOOKAHEAD_DAYS - 1);
  let windowEnd = minEnd;
  // Only streams whose schedule was seen pay in the look-ahead (Dec 8): one
  // whose frequency the student picked after a single paycheck is cash only.
  const paying = scheduled.filter((stream) => stream.unconfirmed !== true);
  // With only the least the student is sure of (step 10), or only an
  // unconfirmed schedule, no payday: the window is LOOKAHEAD_DAYS.
  if (paying.length > 0) {
    // The main income: the most money a month; a tie goes to the sooner payday.
    const order = paying.map((stream) => ({ stream, monthlyCents: PAYCHECKS_PER_MONTH[stream.cadence] * stream.amountCents, nextPayday: payInDates(stream, today, lookFrom)[0] ?? stream.nextDate }));
    order.sort((a, b) => b.monthlyCents - a.monthlyCents || a.nextPayday.localeCompare(b.nextPayday));
    windowEnd = payInDates(order[0].stream, addDays(minEnd, -1), addDays(minEnd, 62))[0] ?? minEnd;
  }
  // Counting only cash on hand: no set payday, or none confirmed.
  const onHandOnly = paying.length === 0 && (leastMonthlyCents !== null || scheduled.length > 0);
  const windowDays = Math.round((Date.parse(`${windowEnd}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) + 1;

  // Money in and out on each day of the window.
  const moneyIn = new Map<string, number>();
  for (const stream of paying) {
    for (const date of payInDates(stream, today, windowEnd)) moneyIn.set(date, (moneyIn.get(date) ?? 0) + stream.amountCents);
  }
  // dueDate: a bill already late, held today, keeps the day it was due.
  type Due = { amountCents: number; dueDate?: string } & ({ bill: Bill } | { name: string });
  const dueOn = new Map<string, Due[]>();
  let datedInWindow = 0;
  let undatedMonthly = 0;
  // Each due date already paid (paidEarlyDays) is skipped; one payment pays one date.
  const payments = (input.payments ?? []).filter((row) => Number.isFinite(row.amountCents) && row.amountCents > 0 && row.postedOn <= today);
  const usedPayments = new Set<number>();
  const alreadyPaid = (amountCents: number, categories: ReadonlySet<string>, from: string, through: string) => {
    if (from > today) return false;
    const open = payments.flatMap((row, i) => (!usedPayments.has(i) && row.postedOn >= from && row.postedOn <= through ? [i] : []));
    const match = paymentFor(payments, open, amountCents, categories);
    for (const i of match ?? []) usedPayments.add(i);
    return match !== null;
  };
  // A bill every few months is paid by one payment within its share of it
  // (35% for insurance and utilities), of its category when it has one.
  const longPaid = (bill: LongBill, categories: ReadonlySet<string>, from: string) => {
    const match = payments.findIndex((row, i) =>
      !usedPayments.has(i) && row.postedOn >= from &&
      (categories.size === 0 || (row.categoryDetailed !== null && categories.has(row.categoryDetailed))) &&
      Math.abs(row.amountCents - bill.amountCents) <= bill.amountCents * longAmountShare(row.category, bill.categoryDetailed ?? row.categoryDetailed));
    if (match !== -1) usedPayments.add(match);
    return match !== -1;
  };
  const take = (date: string, due: Due) => {
    dueOn.set(date, [...(dueOn.get(date) ?? []), due]);
    datedInWindow += due.amountCents;
  };
  for (const answer of paid) {
    const amountCents = answer.monthlyCents ?? 0;
    const dueDay = dueDayOf(answer);
    if (dueDay === null) {
      undatedMonthly += amountCents;
      continue;
    }
    const categories = new Set(BILL_CATEGORIES[answer.bill]);
    // A due date in the last LATE_DAYS with no payment seen is still owed
    // (rent by check that has not cleared, or paid late): held today, as a
    // found bill that is late is (audit, Dec 6: dropping it took a student
    // below $0 on the day the check cleared).
    // Only when the recent payments were read: with none to check, a past date is assumed paid.
    const late = input.payments === undefined ? undefined : datesOnDay(dueDay, addDays(today, -LATE_DAYS), addDays(today, -1)).at(-1);
    if (late && !alreadyPaid(amountCents, categories, addDays(late, -paidEarlyDays(answer.bill)), today)) take(today, { bill: answer.bill, amountCents, dueDate: late });
    for (const date of datesOnDay(dueDay, today, windowEnd)) {
      if (!alreadyPaid(amountCents, categories, addDays(date, -paidEarlyDays(answer.bill)), date)) take(date, { bill: answer.bill, amountCents });
    }
  }
  for (const bill of found) {
    const categories = new Set(bill.categoryDetailed === null ? [] : [bill.categoryDetailed]);
    for (const date of foundBillDates(bill, today, windowEnd)) {
      // One already late (moved to today) may have been paid since its own date.
      const due = date === today && bill.nextDate < today ? bill.nextDate : date;
      if (!alreadyPaid(bill.amountCents, categories, addDays(due, -paidEarlyDays(null)), date)) take(date, { name: bill.name, amountCents: bill.amountCents, ...(due !== date ? { dueDate: due } : {}) });
    }
  }
  // Bills every few months (step 9) due in the window are taken in full on
  // their due date, as a dated bill (audit, Dec 8: set aside only from today
  // at their cycle's rate, the walk counted the money already set aside as
  // spendable, so a $900 Geico found 16 days before it was due took a student
  // $84.95 below $0 the day it posted). One past its due date with no payment
  // seen is still owed: held today, up to LONG_LATE_DAYS (the list above
  // drops it after that). A payment within its share from RENT_EARLY_DAYS
  // before its due date pays it, as rent sent early does. Only when the
  // recent payments were read, as for an answered bill.
  const longHeld = new Set<string>();
  for (const bill of longBills) {
    const categories = new Set(bill.categoryDetailed === null ? [] : [bill.categoryDetailed]);
    const due = today > bill.nextDue ? today : bill.nextDue;
    if (due > windowEnd) continue;
    longHeld.add(bill.key);
    if (today > bill.nextDue && input.payments === undefined) continue;
    if (!longPaid(bill, categories, addDays(bill.nextDue, -RENT_EARLY_DAYS))) take(due, { name: bill.name, amountCents: bill.amountCents, ...(due !== bill.nextDue ? { dueDate: bill.nextDue } : {}) });
  }
  // What the look-ahead sets aside for them on `date`, a little each day: one
  // due after the window, at its cycle's rate (`since` to its due date), so it
  // is building before it is seen whole; one taken whole in the window,
  // nothing before its due date and its next cycle's share of a month after.
  // Past its due date: nothing (held today in full, or paid).
  const longDaily = (bill: (typeof longBills)[number], date: string) =>
    today > bill.nextDue ? 0 : !longHeld.has(bill.key) ? bill.cycleDaily : date <= bill.nextDue ? 0 : bill.monthlyCents / daysPerMonthOn(today);
  const longOn = (date: string) => longBills.reduce((sum, bill) => sum + longDaily(bill, date), 0);
  // A day's share of the undated bills and the goal, at this month's rate for
  // every day of the look-ahead: a rate that changed as the window crossed
  // into a longer or shorter month would move the number on days that are
  // not the 1st (Feb 25 to 26 by $1.11 at a month's own days).
  const perDay = (undatedMonthly + savingsMonthlyCents) / daysPerMonthOn(today);
  const start = cashCents - cardCents;
  // A bill every few months due after the window has been set aside at its
  // cycle's rate since `since`: that much of the cash is already owed to it
  // (Dec 8, simC r1109 and r1157: unheld, the rollover spent it, and the
  // bill came up short when its date reached the window). Held from the
  // walk's first day, with its daily share after; set aside, like the goal.
  const accruedLong = longBills.reduce((sum, bill) => sum + (longHeld.has(bill.key) || today > bill.nextDue ? 0 : bill.cycleDaily * Math.max(0, daysFrom(bill.since < today ? bill.since : today, today))), 0);

  // The walk: after day d (0 is today), the balance is start + net(d) − (d + 1) × daily.
  // setAside: everything taken a little each day so far, bills every few months
  // included, with what was set aside for them before today (accruedLong).
  let net = -accruedLong;
  let setAside = accruedLong;
  const setAsideTo: number[] = [];
  let safest = Infinity;
  let tightest = 0;
  let slack = Infinity;
  for (let d = 0; d < windowDays; d += 1) {
    const date = addDays(today, d);
    const aside = perDay + longOn(date);
    setAside += aside;
    setAsideTo.push(setAside);
    net += (moneyIn.get(date) ?? 0) - (dueOn.get(date) ?? []).reduce((sum, due) => sum + due.amountCents, 0) - aside;
    const most = (start + net) / (d + 1);
    if (most <= safest) [safest, tightest] = [most, d];
    // At the month's pace in whole cents, the pace the number is priced at
    // (Dec 8): a pace that moves by less than a cent never moves the cushion
    // or what is kept for bills, and a cent more moves each by at most a cent a day.
    if (monthPaceExact !== null) slack = Math.min(slack, start + net - (d + 1) * floorCents(monthPaceExact));
  }
  const safetyDailyCents = floorCents(Math.max(0, safest));
  const heldInWindowCents = datedInWindow + Math.ceil(setAside - 1e-9);

  // 4. The bill cushion (step 7 above): the shortfall ÷ the look-ahead's
  // days (CUSHION_SPREAD_DAYS at least), at most half the pace a day, ready
  // the day it fills at that rate. More cash only lowers the shortfall; a
  // cent more pace adds at most the window's days to it, so at most a cent a
  // day to the cushion: more money never lowers the number.
  let cushion: Cushion | null = null;
  if (monthPaceExact !== null && slack < 0) {
    const neededCents = Math.ceil(-slack - 1e-6);
    const capCents = Math.floor(CUSHION_MAX_SHARE * floorCents(monthPaceExact));
    if (neededCents >= CUSHION_MIN_CENTS && capCents >= 1) {
      const dailyCents = Math.min(capCents, Math.ceil(neededCents / Math.max(CUSHION_SPREAD_DAYS, windowDays)));
      const days = Math.ceil(neededCents / dailyCents);
      cushion = { neededCents, dailyCents, readyBy: days > CUSHION_MAX_DAYS ? null : addDays(today, days - 1) };
    }
  }
  const cushionDailyCents = cushion?.dailyCents ?? 0;

  // 5. This month's side (rollover, step 6 above). Unspent money rolls over
  // only up to the slack, so spending it by the month's end still leaves the
  // walk at the pace at or above $0 after; overspending always counts.
  const [year, month, dayOfMonth] = ymd(today);
  const daysInMonth = Number(dayInMonth(year, month, 31).slice(8));
  const daysLeft = daysInMonth - dayOfMonth + 1;
  let rollover: Rollover | null = null;
  if (monthPaceExact !== null && spentThisMonthCents !== null) {
    // Each day's pace this month: one pace, or a higher one from the day new pay was counted.
    const monthDates = Array.from({ length: daysInMonth }, (_, index) => `${today.slice(0, 8)}${String(index + 1).padStart(2, "0")}`);
    // The month's money is shared out to the cent, so the days add up to
    // exactly the month's money: day d gets the whole cents of (money through
    // day d) ÷ days, less what the days before got. A day can be a cent above
    // another.
    let shared = 0;
    let given = 0;
    const paceByDay = monthDates.map((date) => {
      shared += Math.round(monthMoneyOn(date));
      const upTo = Math.floor(shared / daysInMonth);
      const day = upTo - given;
      given = upTo;
      return day;
    });
    const monthPaceDailyCents = paceByDay[dayOfMonth - 1];
    const monthSpendingCents = paceByDay.reduce((sum, cents) => sum + cents, 0);
    const carried = paceByDay.slice(0, dayOfMonth - 1).reduce((sum, cents) => sum + cents, 0) - spentThisMonthCents;
    // The first day of today's pace, when it began after the 1st.
    let paceFromDay = dayOfMonth;
    // By the month's money, since shared-out days can differ by a cent.
    const sameAsToday = (index: number) => Math.round(monthMoneyOn(monthDates[index])) === Math.round(monthMoneyOn(today));
    while (paceFromDay > 1 && sameAsToday(paceFromDay - 2)) paceFromDay -= 1;
    const keptCents = carried > 0 ? carried - Math.min(carried, Math.max(0, floorCents(slack))) : 0;
    const cushionCents = cushionDailyCents * daysLeft;
    const leftCents = monthSpendingCents - spentThisMonthCents - keptCents - cushionCents;
    rollover = {
      paceDailyCents: monthPaceDailyCents,
      paceSetOn: setOnFirst ? firstOfMonth : null,
      paceFrom: paceFromDay > 1 ? `${today.slice(0, 8)}${String(paceFromDay).padStart(2, "0")}` : null,
      daysInMonth,
      daysLeft,
      monthSpendingCents,
      spentCents: spentThisMonthCents,
      keptCents,
      cushionCents,
      leftCents,
      dailyCents: Math.max(0, Math.floor(leftCents / daysLeft)),
      rolledCents: carried - keptCents,
    };
  }

  // 6. The number: the income side (less the cushion), never above the look-ahead.
  const incomeDailyCents = paceDailyCents === null ? null : rollover ? rollover.dailyCents : Math.max(0, paceDailyCents - cushionDailyCents);
  const limitedBy = incomeDailyCents === null ? "no_income" : safetyDailyCents < incomeDailyCents ? "safety" : "pace";
  // No income found (or not read yet): $0. Cash is never spread as a budget.
  const dailyCents = incomeDailyCents === null ? 0 : Math.min(incomeDailyCents, safetyDailyCents);

  // What the safe number keeps back: a balance already below $0 first; then
  // the biggest bill due on or before its tightest day. Otherwise, whatever
  // really holds the number down: when cash alone (after the cards) is short
  // of the pace until the tightest day, the cards if paying them is the
  // difference, else making cash last until money comes in the next day (a
  // short gap to payday is not the savings goal's doing); when cash is enough
  // but the goal and bills with no date, taken a little each day, push the
  // number under the pace, the savings goal, then the biggest bill with no date.
  let protecting: Protecting | null = null;
  let lookAhead: LookAhead | null = null;
  if (limitedBy !== "pace") {
    const tightestDate = addDays(today, tightest);
    const days = tightest + 1;
    let payInCents = 0;
    let billsCents = 0;
    for (let d = 0; d < days; d += 1) {
      const date = addDays(today, d);
      payInCents += moneyIn.get(date) ?? 0;
      billsCents += (dueOn.get(date) ?? []).reduce((sum, due) => sum + due.amountCents, 0);
    }
    // Left is the walk's own bound × days, rounded down; set aside is what
    // makes the rows add up to it, so no row is worked out a second way.
    const leftCents = Math.floor(safest * days + 1e-6);
    if (limitedBy === "safety") {
      lookAhead = { through: tightestDate, days, payInCents, billsCents, setAsideCents: start + payInCents - billsCents - leftCents, leftCents };
    }
    // The bills hold the number down only when, even with nothing set aside
    // each day, what is left after them would still be under the pace.
    // ... and only when the cash alone (before the bills) would reach the pace,
    // so a small bill is never blamed for cash that is simply low (audit, Dec 6).
    const billsHoldItDown = monthPaceExact === null || ((start + payInCents - billsCents) / days < monthPaceExact && (start + payInCents) / days >= monthPaceExact);
    // The biggest bill due on or before the tightest day; a tie goes to the later one.
    const biggest = [...dueOn]
      .filter(([date]) => date <= tightestDate)
      .flatMap(([date, dues]) => dues.map((due) => ({ ...due, date })))
      .sort((a, b) => b.amountCents - a.amountCents || b.date.localeCompare(a.date))[0];
    const undated = paid.filter((answer) => dueDayOf(answer) === null).sort((a, b) => (b.monthlyCents ?? 0) - (a.monthlyCents ?? 0))[0];
    const payday = addDays(tightestDate, 1);
    // The tightest day's bound before the per-day goal, undated bills and
    // bills every few months.
    const cashBound = safest + setAsideTo[tightest] / days;
    const short = monthPaceExact !== null && cashBound < monthPaceExact;
    const shortWithoutCards = short && cashBound + cardCents / (tightest + 1) < monthPaceExact!;
    if (cashCents < 0) {
      protecting = { kind: "overdrawn", amountCents: -cashCents };
    } else if (biggest && billsHoldItDown) {
      protecting =
        "bill" in biggest
          ? { kind: "bill", bill: biggest.bill, amountCents: biggest.amountCents, date: biggest.dueDate ?? biggest.date }
          : { kind: "found", name: biggest.name, amountCents: biggest.amountCents, date: biggest.dueDate ?? biggest.date };
    } else if (short && cardCents > 0 && !shortWithoutCards) {
      protecting = { kind: "cards", amountCents: cardCents };
    } else if (short && paying.some((stream) => expectedOn(stream) <= today)) {
      // Payday morning (or the day this student's pay has been landing, or a
      // paycheck running late): it is not counted until it posts, and the
      // screen says that is what the cash is waiting for, not the payday after
      // it (audit, Dec 6). Never "late" (Ben, Dec 7).
      protecting = { kind: "payday", date: today };
    } else if (short && (moneyIn.get(payday) ?? 0) > 0) {
      protecting = { kind: "payday", date: payday };
    } else if ((short || monthPaceExact === null) && cardCents > 0) {
      protecting = { kind: "cards", amountCents: cardCents };
    } else if (short && onHandOnly) {
      // Income with no schedule (step 10): cash is all the look-ahead counts.
      protecting = { kind: "on_hand" };
    } else if (monthPaceExact !== null && !short && safest >= monthPaceExact) {
      // The cash covers the pace; only money rolled over from earlier this
      // month is more than the look-ahead allows each day. It lasts until the
      // next money in, never "for your savings goal".
      const nextIn = [...moneyIn.keys()].filter((date) => date > tightestDate).sort()[0];
      if (nextIn) protecting = { kind: "payday", date: nextIn };
      else if (onHandOnly) protecting = { kind: "on_hand" };
    } else if (longOn(today) > 0 && longOn(today) >= perDay) {
      // Bills every few months take more each day than the goal and bills with
      // no date: name the one taking the most, "Keeping $600 for Geico on Jan 13".
      const biggest = [...longBills].filter((bill) => longDaily(bill, today) > 0).sort((a, b) => longDaily(b, today) - longDaily(a, today) || a.nextDue.localeCompare(b.nextDue))[0];
      protecting = { kind: "found", name: biggest.name, amountCents: biggest.amountCents, date: biggest.nextDue };
    } else if (savingsMonthlyCents > 0) {
      protecting = { kind: "savings", amountCents: savingsMonthlyCents };
    } else if (undated) {
      protecting = { kind: "undated", bill: undated.bill, amountCents: undated.monthlyCents ?? 0 };
    } else {
      // Nothing above applies (a $0 balance with no bills): the cash lasts
      // until the next money in, never "From your pay" under a lowered number.
      const nextIn = [...moneyIn.keys()].filter((date) => date > tightestDate).sort()[0];
      if (nextIn) protecting = { kind: "payday", date: nextIn };
      else if (onHandOnly) protecting = { kind: "on_hand" };
    }
  }

  return {
    model: "v2",
    today,
    dailyCents,
    limitedBy,
    incomeFound,
    incomeStatus,
    streams,
    leastMonthlyCents,
    typedIncomeMonthlyCents: typedIncome?.monthlyCents ?? null,
    typedNeeds,
    incomeMonthlyCents,
    billsMonthlyCents,
    foundBills: found.map(({ name, amountCents, nextDate }) => ({ name, amountCents, nextDate })),
    foundBillsMonthlyCents,
    longBills: longBills.map((bill) => ({
      name: bill.name,
      cadence: bill.cadence,
      amountCents: bill.amountCents,
      nextDue: bill.nextDue,
      monthlyCents: bill.monthlyCents,
      dailyCents: Math.max(0, Math.ceil(longDaily(bill, today) - 1e-9)),
    })),
    longBillsMonthlyCents,
    savingsMonthlyCents,
    leftMonthlyCents,
    daysPerMonth: daysPerMonthOn(today),
    paceDailyCents,
    cashCents,
    cardCents,
    windowEnd,
    windowDays,
    heldInWindowCents,
    windowLeftCents: start - heldInWindowCents,
    safetyDailyCents,
    protecting,
    lookAhead,
    // Money rolled over from earlier this month is spent by the month's end,
    // so it is not extra cash.
    beyondCushionCents: limitedBy === "pace" ? Math.max(0, floorCents(slack - Math.max(0, rollover?.rolledCents ?? 0))) : null,
    spentThisMonthCents,
    rollover,
    cushion,
  };
}

// How the need lines typed on This month move the bills a month (option 2,
// Dec 8): for each typed need line, typed − what the pace counts there now
// (answered bills by billLine, found bills and bills every few months by
// their Plaid category). Null when no need line is typed.
export function typedNeedsAdjust(
  typed: Partial<Record<CategoryKey, number>>,
  paid: readonly BillAnswer[],
  found: readonly Pick<FoundBill, "amountCents" | "categoryDetailed">[],
  longBills: readonly { monthlyCents: number; categoryDetailed: string | null }[],
): { lines: string[]; adjustCents: number } | null {
  const lines = NEED_LINES.filter((key) => {
    const cents = typed[key];
    return typeof cents === "number" && Number.isSafeInteger(cents) && cents >= 0;
  });
  if (lines.length === 0) return null;
  const counted = new Map<CategoryKey, number>();
  const add = (key: CategoryKey | null, cents: number) => {
    if (key !== null) counted.set(key, (counted.get(key) ?? 0) + cents);
  };
  for (const answer of paid) add(billLine(answer.bill), answer.monthlyCents ?? 0);
  for (const bill of found) add(bill.categoryDetailed === null ? null : censeCategoryOfDetailed(bill.categoryDetailed), bill.amountCents);
  for (const bill of longBills) add(bill.categoryDetailed === null ? null : censeCategoryOfDetailed(bill.categoryDetailed), bill.monthlyCents);
  const adjustCents = lines.reduce((sum, key) => sum + typed[key]! - (counted.get(key) ?? 0), 0);
  const labels = BUDGET_CATEGORIES.filter((category) => lines.includes(category.key)).map((category) => category.label);
  return { lines: labels, adjustCents };
}
