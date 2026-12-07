// Created with Claude Code (2026-12-07). Safe to spend v2.1, phase 3 (Ben
// approved section 3 of the proposal, Dec 7): income that is honest about
// uncertainty. Pure, shared by the server (plan-inputs.ts) and the tests.
//
// 1. Irregular income, Ben's method. Money that comes in with no schedule
//    (DoorDash or Uber payouts, tips, family money now and then, cash
//    deposits) is never a paycheck the detector can find, so the number was
//    $0 ("We couldn't find your paycheck"). The student sees their monthly
//    average over the last 3 full months and their lowest of those months,
//    and answers "What's the least you're sure you'll make in a month?",
//    prefilled with the lowest month, never above the average. The planner
//    counts that answer as monthly income for the pace, spread over the
//    month, never on paydays (plan.ts, step 10).
// 2. "Is this your paycheck?" after 2 paychecks. The detector needs 3
//    paychecks to call a schedule, so a new job counted nothing for 4 to 6
//    weeks. Exactly 2 deposits from one payer on a plausible schedule, with a
//    payroll cue (recurring.ts, payrollCue), is a probable stream: the student
//    is asked, Yes counts it, No never asks about that payer again and never
//    counts it. After 1 such deposit: "New job? How often are you paid?"; an
//    answer counts it from its next expected payday.
//
// No "server-only": the answers' names are shared with the screens; the
// functions only ever run on the server, where the transactions are.

import type { IncomeGroup, PayrollCue } from "@/lib/budget/recurring";
import { addDays, dayInMonth } from "@/lib/reminders/schedule";

import type { IncomeStream, PayCadence, Payday } from "./plan";

// What a student answered about one payer. yes and no answer "Is this your
// paycheck?"; the cadences and not_sure answer "How often are you paid?".
export const PAYCHECK_ANSWERS = ["yes", "no", "weekly", "biweekly", "semimonthly", "monthly", "not_sure"] as const;
export type PaycheckAnswer = (typeof PAYCHECK_ANSWERS)[number];
export const FREQUENCY_ANSWERS = ["weekly", "biweekly", "semimonthly", "monthly", "not_sure"] as const;

// The student's saved income answers (table income_answers and
// paycheck_answers, 20261207130000_income_answers.sql).
export type IncomeAnswers = {
  // "The least you're sure you'll make in a month", or null when not answered.
  leastMonthlyCents: number | null;
  // Each payer asked about, by the detector's key.
  paychecks: ReadonlyMap<string, PaycheckAnswer>;
  // The day (the student's calendar) each payer was last answered about, by
  // key: a Yes counts the payer in this month's pace from then (plan.ts, step
  // 8, countedFrom). Left out: unknown.
  answeredOn?: ReadonlyMap<string, string>;
};

// Irregular income: the last full months' money in, each month added up.
// suggestedMonthlyCents is what "the least you're sure you'll make" starts
// at (audit, Dec 8: a month with no money in prefilled $0): the lowest month,
// or with a $0 month the lowest month above $0 when at least 2 of the months
// had money in; else null, and the field starts empty.
export type IrregularIncome = { averageMonthlyCents: number; lowestMonthlyCents: number; months: number; suggestedMonthlyCents: number | null };

export type PaycheckQuestion =
  | { kind: "confirm"; key: string; name: string; amountCents: number; cadence: PayCadence; cue: PayrollCue }
  | { kind: "frequency"; key: string; name: string; amountCents: number; date: string; cue: PayrollCue };

// The last 3 full months (Ben, Dec 7): long enough that one slow month is
// not the picture, short enough that last spring's hours are not counted.
export const IRREGULAR_MONTHS = 3;
// A lump sum is not a month's pay (audit, Dec 8: a $2,500 aid refund made a
// student's average $1,000 a month for 3 months): a deposit of at least
// LUMP_MIN_CENTS that is more than LUMP_SHARE times the median of the other
// months' deposits is left out of the average and the lowest month.
// TODO(Ben, pending): spread a lump sum over the term it is for (a semester's
// aid refund over 4 months) instead of leaving it out.
export const LUMP_MIN_CENTS = 100_000;
export const LUMP_SHARE = 3;
// Under this a month on average (a friend's $20 Venmo now and then), there
// is no income to ask about. Open to tuning.
export const IRREGULAR_MIN_MONTHLY_CENTS = 5_000;
// A probable paycheck pair: the smaller at least half the bigger (a short
// week, not a refund and a paycheck).
const PAIR_AMOUNT_SHARE = 0.5;
// How far past its next expected payday a probable stream stays counted with
// no pay seen (the detector's own allowance for a late paycheck): after that
// the job may have ended, so it is not counted (the safe side).
const PROBABLE_LATE_DAYS = 5;
// "New job?" is asked only about a first paycheck this recent.
const FIRST_PAY_DAYS = 14;

const DAY_MS = 86_400_000;
const daysFrom = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const ymd = (date: string) => date.split("-").map(Number) as [number, number, number];
const lastDay = (date: string) => addDays(date, 1).slice(8) === "01";

// The monthly average and lowest of the last full months (up to 3, only
// months the bank's history covers from their 1st), from every deposit the
// detector reads as income. Null when no full month is covered or the
// average is under IRREGULAR_MIN_MONTHLY_CENTS. `oldest`: the oldest posted
// row the bank sent.
export function irregularIncome(groups: readonly IncomeGroup[], today: string, oldest: string | null): IrregularIncome | null {
  if (oldest === null) return null;
  const [year, month] = ymd(today);
  const months: string[] = [];
  for (let back = 1; back <= IRREGULAR_MONTHS; back += 1) {
    const index = year * 12 + (month - 1) - back;
    const first = `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}-01`;
    if (first >= oldest) months.push(first.slice(0, 7));
  }
  if (months.length === 0) return null;
  const totals = new Map(months.map((key) => [key, 0]));
  const deposits = groups.flatMap((group) => group.deposits).filter((deposit) => totals.has(deposit.date.slice(0, 7)));
  for (const deposit of deposits) {
    const month = deposit.date.slice(0, 7);
    if (deposit.amountCents >= LUMP_MIN_CENTS) {
      const others = deposits.filter((other) => other.date.slice(0, 7) !== month).map((other) => other.amountCents).sort((a, b) => a - b);
      const median = others.length === 0 ? 0 : others.length % 2 === 1 ? others[(others.length - 1) / 2] : (others[others.length / 2 - 1] + others[others.length / 2]) / 2;
      if (deposit.amountCents > LUMP_SHARE * median) continue;
    }
    totals.set(month, totals.get(month)! + deposit.amountCents);
  }
  const values = [...totals.values()];
  const averageMonthlyCents = Math.floor(values.reduce((sum, cents) => sum + cents, 0) / values.length);
  if (averageMonthlyCents < IRREGULAR_MIN_MONTHLY_CENTS) return null;
  const lowestMonthlyCents = Math.min(...values);
  const withIncome = values.filter((cents) => cents > 0);
  const suggestedMonthlyCents = lowestMonthlyCents > 0 ? lowestMonthlyCents : withIncome.length >= 2 ? Math.min(...withIncome) : null;
  return { averageMonthlyCents, lowestMonthlyCents, months: values.length, suggestedMonthlyCents };
}

// The schedule two paychecks from one payer fit, or null when the gap fits
// none: a week (6 to 8 days), two weeks (12 to 16), twice a month (12 to 18
// days, on the 1st and 15th or the 15th and the month's end, within 2 days),
// or a month (27 to 34).
export function pairSchedule(first: string, second: string): { cadence: PayCadence; paydayDays?: readonly [Payday, Payday]; paydayDay?: Payday } | null {
  const gap = daysFrom(first, second);
  const near = (date: string, day: number | "last") => {
    const [, , d] = ymd(date);
    if (day === "last") return lastDay(date) || lastDay(addDays(date, 1)) || lastDay(addDays(date, 2)) || lastDay(addDays(date, -1)) || lastDay(addDays(date, -2));
    return Math.abs(d - day) <= 2;
  };
  if (gap >= 12 && gap <= 18) {
    if ((near(first, 1) && near(second, 15)) || (near(first, 15) && near(second, 1))) return { cadence: "semimonthly", paydayDays: [1, 15] };
    if ((near(first, 15) && near(second, "last")) || (near(first, "last") && near(second, 15))) return { cadence: "semimonthly", paydayDays: [15, "last"] };
  }
  if (gap >= 6 && gap <= 8) return { cadence: "weekly" };
  if (gap >= 12 && gap <= 16) return { cadence: "biweekly" };
  if (gap >= 27 && gap <= 34) return { cadence: "monthly", paydayDay: lastDay(second) ? "last" : ymd(second)[2] };
  return null;
}

// The next payday after `date` on a schedule, never before the pay could
// come: a week or two after it, the same day next month, or about half a
// month after it twice a month. From one paycheck, twice a month is that
// day and 15 days on (the 5th and 20th), so pay is never expected sooner
// than it comes; the 29th and later are the 15th and the month's end.
function scheduleFrom(date: string, cadence: PayCadence, known?: { paydayDays?: readonly [Payday, Payday]; paydayDay?: Payday }): Pick<IncomeStream, "nextDate"> & ({ cadence: "weekly" | "biweekly" } | { cadence: "monthly"; paydayDay: Payday } | { cadence: "semimonthly"; paydayDays: readonly [Payday, Payday] }) {
  const [year, month, day] = ymd(date);
  if (cadence === "weekly" || cadence === "biweekly") return { cadence, nextDate: addDays(date, cadence === "weekly" ? 7 : 14) };
  if (cadence === "monthly") {
    const paydayDay = known?.paydayDay ?? (lastDay(date) ? "last" : day);
    const next = month === 12 ? dayInMonth(year + 1, 1, paydayDay === "last" ? 31 : paydayDay) : dayInMonth(year, month + 1, paydayDay === "last" ? 31 : paydayDay);
    return { cadence, paydayDay, nextDate: next };
  }
  const paydayDays: readonly [Payday, Payday] =
    known?.paydayDays ?? (day >= 29 || lastDay(date) ? [15, "last"] : day <= 13 ? [day, day + 15] : day <= 15 ? [day, "last"] : [day - 15, day]);
  // The first payday on the schedule at least 12 days after `date`.
  const earliest = addDays(date, 12);
  const next = [0, 1, 2]
    .flatMap((ahead) => {
      const index = year * 12 + (month - 1) + ahead;
      return paydayDays.map((payday) => dayInMonth(Math.floor(index / 12), (index % 12) + 1, payday === "last" ? 31 : payday));
    })
    .filter((candidate) => candidate >= earliest)
    .sort()[0];
  return { cadence, paydayDays, nextDate: next };
}

// A payer the student may be asked about: named, not family money, and not
// already a stream the detector found.
const askable = (group: IncomeGroup, detected: ReadonlySet<string>): group is IncomeGroup & { key: string } =>
  group.key !== null && !group.familySupport && !detected.has(group.key);
const cueOf = (deposits: IncomeGroup["deposits"]): PayrollCue | null => {
  const cues = new Set(deposits.map((deposit) => deposit.cue).filter((cue) => cue !== null));
  if (cues.size === 0) return null;
  return cues.has("both") || (cues.has("bank_line") && cues.has("category")) ? "both" : [...cues][0]!;
};

// The two-paycheck pair a payer's deposits make, or null: exactly two, on a
// plausible schedule, of plausible amounts, with a payroll cue, and the next
// payday not long past.
function probablePair(group: IncomeGroup, today: string) {
  if (group.deposits.length !== 2) return null;
  const [a, b] = group.deposits;
  const schedule = pairSchedule(a.date, b.date);
  const cue = cueOf(group.deposits);
  if (!schedule || cue === null) return null;
  if (Math.min(a.amountCents, b.amountCents) < Math.max(a.amountCents, b.amountCents) * PAIR_AMOUNT_SHARE) return null;
  const next = scheduleFrom(b.date, schedule.cadence, schedule);
  if (next.nextDate < addDays(today, -PROBABLE_LATE_DAYS)) return null;
  return { schedule, cue, amountCents: Math.min(a.amountCents, b.amountCents) };
}

// The one question to ask now, or null (at most one at a time): "Is this
// your paycheck?" first, then "New job?", the most recent pay first. Never
// about a payer already answered, family money, money in with no name, or a
// stream the detector already found (`detected`: their keys).
export function paycheckQuestion(groups: readonly IncomeGroup[], detected: ReadonlySet<string>, answers: IncomeAnswers["paychecks"], today: string): PaycheckQuestion | null {
  const open = groups.filter((group) => askable(group, detected) && !answers.has(group.key!)) as (IncomeGroup & { key: string })[];
  const latest = (group: IncomeGroup) => group.deposits[group.deposits.length - 1].date;
  const confirm = open
    .flatMap((group) => {
      const pair = probablePair(group, today);
      return pair ? [{ group, pair }] : [];
    })
    .sort((x, y) => latest(y.group).localeCompare(latest(x.group)) || x.group.key.localeCompare(y.group.key))[0];
  if (confirm) {
    return { kind: "confirm", key: confirm.group.key, name: confirm.group.name, amountCents: confirm.pair.amountCents, cadence: confirm.pair.schedule.cadence, cue: confirm.pair.cue };
  }
  const first = open
    .filter((group) => group.deposits.length === 1 && group.deposits[0].cue !== null && group.deposits[0].date <= today && daysFrom(group.deposits[0].date, today) <= FIRST_PAY_DAYS)
    .sort((x, y) => latest(y).localeCompare(latest(x)) || x.key.localeCompare(y.key))[0];
  if (!first) return null;
  const [deposit] = first.deposits;
  return { kind: "frequency", key: first.key, name: first.name, amountCents: deposit.amountCents, date: deposit.date, cue: deposit.cue! };
}

// The streams the student's answers make (Yes to a pair, or how often a new
// job pays), each counted from its next expected payday at the smaller of
// its last two paychecks. Not counted: a payer the detector already found
// (its own stream counts), one answered No, and one whose next payday is
// more than PROBABLE_LATE_DAYS past with no pay (the job may have ended).
// "Not sure" counts as monthly, the fewest paychecks a month, until a second
// paycheck shows the schedule (decision for Ben, Dec 7). A frequency the
// student picked counts until two paychecks fit a schedule, which then wins
// (Dec 8).
export function probableStreams(groups: readonly IncomeGroup[], detected: ReadonlySet<string>, answers: IncomeAnswers["paychecks"], today: string): IncomeStream[] {
  return groups.flatMap((group): IncomeStream[] => {
    if (!askable(group, detected)) return [];
    const answer = answers.get(group.key!);
    if (answer === undefined || answer === "no" || group.deposits.length === 0) return [];
    const recent = group.deposits.slice(-2);
    const last = recent[recent.length - 1];
    const pair = recent.length === 2 ? pairSchedule(recent[0].date, last.date) : null;
    let cadence: PayCadence;
    let known: Parameters<typeof scheduleFrom>[2];
    if (answer === "yes" || answer === "not_sure" || pair) {
      // Yes was said to a pair; "not sure" learns the schedule from a second
      // paycheck; and once two paychecks fit a schedule, it wins over the
      // one the student picked (audit, Dec 8: "Every week" for pay every two
      // weeks counted 4 paychecks a month, $2,000 for $1,000, and the stream
      // stopped counting 5 days after the week it expected).
      if (!pair && answer === "yes") return [];
      cadence = pair?.cadence ?? "monthly";
      known = pair ?? undefined;
    } else {
      cadence = answer;
    }
    const amountCents = Math.min(...recent.map((deposit) => deposit.amountCents));
    if (!(amountCents > 0)) return [];
    const schedule = scheduleFrom(last.date, cadence, known);
    if (schedule.nextDate < addDays(today, -PROBABLE_LATE_DAYS)) return [];
    // A frequency the student picked that no second paycheck has shown yet:
    // the look-ahead counts none of its paydays (Dec 8).
    return [{ key: group.key!, name: group.name, familySupport: false, amountCents, typicalCents: amountCents, ...schedule, ...(pair ? {} : { unconfirmed: true as const }) }];
  });
}
