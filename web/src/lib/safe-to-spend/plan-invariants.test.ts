// Created with Claude Code (2026-12-06). Safe to spend v2 must hold for every
// student, not just the ones in plan.test.ts (Ben, Dec 6: "it needs to work for
// everyone, error free, reliably"). Two kinds of checks:
// 1. 5,000 seeded random and odd students (month ends, leap days, huge or zero
//    amounts, negative balances, many streams, broken due days, read failures)
//    through planSafeToSpend and every line shown with it: never a throw, NaN,
//    a number below $0 or above the look-ahead, a no-income number above $0,
//    more than three notes, or "NaN", "undefined" or "-$0" in the copy; the
//    look-ahead's rows and this month's rows always add up and give the
//    number. Changed Dec 7 (v2.1, rollover within the month): the number may
//    now be above the pace, when money went unspent earlier this month, so
//    "never above the pace" became "never above this month's money left ÷ the
//    days left" (or the pace when spending was not read), and never above the
//    look-ahead.
// 2. Day-by-day lives on a true pay schedule written here, not the planner's:
//    a student who spends exactly the number every day never ends a day below
//    $0, and with no money coming in the number moves at most a cent a day.
// 3. The same lives with spending read (Dec 7, rollover within the month):
//    spending exactly the number never ends a day below $0; spending nothing
//    for three days raises the days after, and spending double lowers them.
// Changed Dec 7 (step 8, the month's pace set on the 1st): this month's rows
// are priced at rollover.paceDailyCents, the pace from the pay found as of
// the 1st (monthIncome, drawn here from a second seed so the 5,000 students
// stay the same), or today's pace when none was found then. Bills every 3, 6
// or 12 months (step 9) come from a third seed: the month rows still add up,
// and left each month takes each at its share of a month.
import { describe, expect, it } from "vitest";

import { addDays } from "@/lib/reminders/schedule";

import type { BillAnswer } from "./compute";
import { PLAN_COPY, planHeadline, planNotes, protectingLine } from "./copy";
import { daysPerMonthOn, planSafeToSpend, type IncomeStream, type LongBill, type Payday, type Payment, type PlanInput } from "./plan";

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type R = () => number;
const pick = <T,>(r: R, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const int = (r: R, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const chance = (r: R, p: number) => r() < p;

const TODAYS = ["2026-01-31", "2026-02-28", "2028-02-29", "2026-03-31", "2026-04-30", "2026-12-31", "2026-12-06", "2027-01-01", "2026-11-01", "2026-06-15", "2026-03-08", "2026-11-01"];
function randomToday(r: R) {
  return chance(r, 0.5) ? pick(r, TODAYS) : addDays("2026-01-01", int(r, 0, 1000));
}
function amount(r: R) {
  return pick(r, [0, 1, 99, 4_500, 9_500, 23_940, 50_000, 90_000, 150_000, 400_000, 1_000_000, 99_999_999]);
}
function randomStream(r: R, today: string): IncomeStream {
  // landsDays (Dec 7): pay that has been landing up to 3 days early or late.
  const base = { name: pick(r, ["Job", "Campus Dining", "Mom", "DoorDash"]), familySupport: chance(r, 0.3), amountCents: amount(r), nextDate: addDays(today, int(r, -6, 40)), ...(chance(r, 0.3) ? { landsDays: int(r, -3, 3) } : {}) };
  const cadence = pick(r, ["weekly", "biweekly", "monthly", "semimonthly"] as const);
  if (cadence === "monthly") return { ...base, cadence, ...(chance(r, 0.6) ? { paydayDay: pick(r, [1, 5, 15, 28, 29, 30, 31, "last"] as Payday[]) } : {}) };
  if (cadence === "semimonthly") return { ...base, cadence, paydayDays: pick(r, [[1, 15], [15, "last"], [5, 20], [15, 31], [14, 28]] as [Payday, Payday][]) };
  return { ...base, cadence };
}
// A bill every few months, due from 40 days ago to a year away, set aside
// from up to a year before (or a broken date or amount now and then).
function randomLongBill(r: R, today: string): LongBill {
  const nextDue = addDays(today, int(r, -40, 370));
  return {
    key: "k", name: pick(r, ["Geico", "City Water", "StreamCo"]),
    amountCents: pick(r, [0, -5, 1_000, 4_500, 60_000, 300_000, 99_999_999]),
    cadence: pick(r, ["quarterly", "semiannual", "annual"] as const),
    nextDue: chance(r, 0.03) ? "2027-02-30" : nextDue,
    lastSeen: addDays(nextDue, -365),
    since: addDays(today, int(r, -365, 5)),
    categoryDetailed: pick(r, [null, "GENERAL_SERVICES_INSURANCE", "GENERAL_SERVICES_EDUCATION"]),
  };
}

function randomBills(r: R): BillAnswer[] {
  return (["rent", "phone", "tuition", "groceries", "car"] as const).flatMap((bill): BillAnswer[] =>
    chance(r, 0.6)
      ? [{ bill, coveredBy: pick(r, ["me", "me", "family", "split", "none"] as const), monthlyCents: chance(r, 0.1) ? null : amount(r), dueDay: pick(r, [null, 1, 6, 15, 28, 29, 30, 31, 0, 32]) }]
      : [],
  );
}
function randomInput(r: R): PlanInput {
  const today = randomToday(r);
  const accounts = Array.from({ length: int(r, 0, 5) }, () => ({
    kind: pick(r, ["cash", "cash", "card", "other"] as const),
    counted: pick(r, [true, false, null]),
    balanceCents: pick(r, [0, -50_000, 12_000, 93_000, 124_000, 1_550_000, -1, 50, 99_999_999, -31_000]),
  }));
  const income = Array.from({ length: pick(r, [0, 0, 1, 1, 1, 2, 3, 6]) }, () => randomStream(r, today));
  const payments: Payment[] = Array.from({ length: int(r, 0, 4) }, () => ({
    postedOn: addDays(today, int(r, -10, 2)),
    amountCents: amount(r),
    category: pick(r, ["RENT_AND_UTILITIES", "TRANSFER_OUT", "LOAN_PAYMENTS", null]),
    categoryDetailed: pick(r, ["RENT_AND_UTILITIES_RENT", "TRANSFER_OUT_ACCOUNT_TRANSFER", "RENT_AND_UTILITIES_TELEPHONE", null]),
  }));
  return {
    today,
    accounts,
    bills: randomBills(r),
    savingsMonthlyCents: pick(r, [0, 0, 5_000, 16_667, 150_000, 10_000_000]),
    income,
    foundBills: Array.from({ length: int(r, 0, 3) }, () => ({ name: pick(r, ["Spotify", "Recurring payment", "Geico"]), amountCents: amount(r), nextDate: addDays(today, int(r, -3, 35)), categoryDetailed: pick(r, [null, "ENTERTAINMENT_MUSIC_AND_AUDIO", "RENT_AND_UTILITIES_RENT"]) })),
    payments,
    incomeRead: pick(r, ["ok", "ok", "ok", undefined, "failed", "too_new"] as const),
    spentThisMonthCents: pick(r, [null, 0, 12_345, 500_000]),
  };
}

const issues: string[] = [];
function check(input: PlanInput, label: string) {
  let plan;
  try {
    plan = planSafeToSpend(input);
  } catch (error) {
    issues.push(`${label}: THROW ${(error as Error).message} ${JSON.stringify(input)}`);
    return;
  }
  const bad = (why: string) => issues.push(`${label}: ${why} | today ${input.today} | ${JSON.stringify({ daily: plan.dailyCents, pace: plan.paceDailyCents, safety: plan.safetyDailyCents, limitedBy: plan.limitedBy, lookAhead: plan.lookAhead, protecting: plan.protecting })} | input ${JSON.stringify(input)}`);
  if (!Number.isSafeInteger(plan.dailyCents) || plan.dailyCents < 0) bad("daily not a non-negative integer");
  const ro = plan.rollover;
  if (plan.paceDailyCents === null || input.spentThisMonthCents === null || (input.incomeRead ?? "ok") !== "ok") {
    if (ro !== null) bad("rollover without income or spending");
  } else if (ro === null) bad("no rollover with income and spending read");
  if (ro) {
    // This month's rows add up and give the income side.
    // One pace all month, or (Dec 8) a higher one from paceFrom, when pay
    // counted since the 1st raised it: never after today, and the days before
    // priced lower.
    // Since Dec 9 (no 30.4) the month's money is shared out to the cent over
    // its own days: with one amount all month, the month's spending money is
    // exactly what is left each month (never below $0), and each day is
    // within a cent of the money ÷ the days.
    if (ro.paceFrom === null && ro.paceSetOn === null && ro.monthSpendingCents !== Math.max(0, plan.leftMonthlyCents)) bad("month spending is not what is left each month");
    if (ro.paceFrom === null ? Math.abs(ro.monthSpendingCents - ro.paceDailyCents * ro.daysInMonth) >= ro.daysInMonth : !(ro.paceFrom > `${input.today.slice(0, 7)}-01` && ro.paceFrom <= input.today && ro.monthSpendingCents < (ro.paceDailyCents + 1) * ro.daysInMonth)) bad("month spending is not each day's pace added up");
    // Today's pace (within the cent the sharing out can add) unless the pay found as of the 1st set it.
    if (ro.paceSetOn === null ? plan.paceDailyCents === null || Math.abs(ro.paceDailyCents - plan.paceDailyCents) > 1 : ro.paceSetOn !== `${input.today.slice(0, 7)}-01`) bad("month's pace not today's or set on the 1st");
    if (!(input.monthIncome ?? []).some((stream) => Number.isSafeInteger(stream.amountCents) && stream.amountCents > 0) && ro.paceSetOn !== null) bad("pace set on the 1st with no pay found then");
    if (ro.monthSpendingCents - ro.spentCents - ro.keptCents - ro.cushionCents !== ro.leftCents) bad("month rows do not add up");
    if (ro.cushionCents !== (plan.cushion?.dailyCents ?? 0) * ro.daysLeft) bad("month cushion is not the cushion a day × days left");
    if (Math.max(0, Math.floor(ro.leftCents / ro.daysLeft)) !== ro.dailyCents) bad("month daily is not left ÷ days left");
    if (ro.keptCents < 0) bad("negative kept");
    // The days before today are what the month's spending money has beyond the days left (each
    // within a cent of today's pace, shared out to the cent).
    if (Math.abs(ro.rolledCents - (ro.monthSpendingCents - ro.paceDailyCents * ro.daysLeft - ro.spentCents - ro.keptCents)) > ro.daysLeft) bad("rolled does not match");
    if (ro.daysLeft < 1 || ro.daysLeft > ro.daysInMonth) bad("days left out of range");
    for (const [k, v] of Object.entries(ro)) if (k !== "paceSetOn" && k !== "paceFrom" && !Number.isSafeInteger(v)) bad(`rollover.${k} not an integer`);
  }
  // The bill cushion (Dec 7): only with a pace, never more than half of it a
  // day, never more than the shortfall ÷ the look-ahead's days (Dec 8; it was
  // the days left in this month), and ready the day it fills at its daily amount.
  const cu = plan.cushion;
  if (cu) {
    if (plan.paceDailyCents === null) bad("cushion without income");
    // Half the pace the month is priced at (step 8).
    else if (cu.dailyCents < 1 || cu.dailyCents > Math.floor(0.5 * ((ro?.paceDailyCents ?? plan.paceDailyCents) + 1))) bad("cushion a day out of range");
    if (cu.neededCents < 100) bad("cushion under $1");
    if (cu.dailyCents > Math.ceil(cu.neededCents / Math.max(35, plan.windowDays))) bad("cushion a day more than the shortfall over the look-ahead's days");
    if (cu.readyBy !== null && cu.readyBy !== addDays(input.today, Math.ceil(cu.neededCents / cu.dailyCents) - 1)) bad("cushion date not the day it fills");
    for (const v of [cu.neededCents, cu.dailyCents]) if (!Number.isSafeInteger(v)) bad("cushion not integer");
  }
  // The least the student is sure of counts only with no paycheck on a schedule, and as given.
  if (plan.leastMonthlyCents !== null && (plan.streams.length > 0 || plan.leastMonthlyCents !== input.leastMonthlyCents || plan.leastMonthlyCents < 0)) bad("least counted wrongly");
  if (plan.incomeMonthlyCents !== plan.streams.reduce((sum, stream) => sum + stream.monthlyCents, 0) + (plan.leastMonthlyCents ?? 0)) bad("income does not add up");
  if (plan.protecting?.kind === "on_hand" && plan.leastMonthlyCents === null && !input.income.some((stream) => stream.unconfirmed)) bad("on hand without the least answer or an unconfirmed schedule");
  // Left each month takes every bill every few months at its share of a month.
  if (plan.leftMonthlyCents !== plan.incomeMonthlyCents - plan.billsMonthlyCents - plan.foundBillsMonthlyCents - plan.longBillsMonthlyCents - plan.savingsMonthlyCents) bad("left each month does not add up");
  if (plan.longBills.reduce((sum, bill) => sum + bill.monthlyCents, 0) !== plan.longBillsMonthlyCents) bad("long bills do not add up");
  for (const bill of plan.longBills) if (bill.dailyCents < 0 || bill.monthlyCents <= 0 || !Number.isSafeInteger(bill.dailyCents)) bad("long bill out of range");
  const incomeSide = plan.paceDailyCents === null ? null : (ro?.dailyCents ?? Math.max(0, plan.paceDailyCents - (cu?.dailyCents ?? 0)));
  if (incomeSide !== null && plan.dailyCents > incomeSide) bad("daily above the income side");
  if (incomeSide !== null && plan.dailyCents > plan.safetyDailyCents) bad("daily above the look-ahead");
  if (plan.limitedBy === "pace" && plan.dailyCents !== incomeSide) bad("pace-limited daily is not the income side");
  if (plan.limitedBy === "no_income" && plan.dailyCents !== 0) bad("no income but daily > 0");
  if (plan.limitedBy === "safety") {
    const la = plan.lookAhead;
    if (!la) bad("safety without lookAhead");
    else {
      if (plan.cashCents - plan.cardCents + la.payInCents - la.billsCents - la.setAsideCents !== la.leftCents) bad("lookAhead rows do not add up");
      if (Math.max(0, Math.floor(la.leftCents / la.days)) !== plan.dailyCents) bad(`lookAhead floor(left/days)=${Math.floor(la.leftCents / la.days)} != daily`);
      for (const [k, v] of Object.entries(la)) if (typeof v === "number" && !Number.isSafeInteger(v)) bad(`lookAhead.${k} not an integer`);
      if (la.setAsideCents < 0) bad("negative set-aside row");
    }
  } else if (plan.lookAhead !== null) bad("lookAhead outside safety");
  if (plan.limitedBy === "pace" && plan.protecting !== null) bad("protecting while pace");
  const texts = [planHeadline(plan), ...planNotes(plan), protectingLine(plan) ?? ""];
  for (const text of texts) if (/NaN|undefined|null|Infinity|−\$0\b|-\$0\b/.test(text)) bad(`bad copy: ${text}`);
  if (planNotes(plan).length > 3) bad("more than 3 notes");
  for (const [k, v] of Object.entries(plan)) if (typeof v === "number" && !Number.isFinite(v)) bad(`${k} not finite`);
}

it("5,000 random and odd students never break the rules", () => {
  const r = rng(20261206);
  // The pay found as of the 1st, from its own seed: none, the same as today's,
  // or other streams (a paycheck since moved the estimate).
  const month = rng(20261207);
  const long = rng(20261208);
  // The least the student is sure to make (Dec 7): none, $0, typical, huge, or broken.
  const least = rng(20261211);
  for (let i = 0; i < 5_000; i += 1) {
    const input = randomInput(r);
    const which = int(month, 0, 2);
    const monthIncome = which === 0 ? undefined : which === 1 ? input.income : Array.from({ length: int(month, 0, 3) }, () => randomStream(month, input.today));
    const longBills = chance(long, 0.5) ? undefined : Array.from({ length: int(long, 0, 3) }, () => randomLongBill(long, input.today));
    const leastMonthlyCents = pick(least, [undefined, undefined, null, 0, 98_000, 50_000, 10_000_000, -5, Number.NaN]);
    check({ ...input, ...(monthIncome === undefined ? {} : { monthIncome }), ...(longBills === undefined ? {} : { longBills }), ...(leastMonthlyCents === undefined ? {} : { leastMonthlyCents }) }, `random#${i}`);
  }
  expect(issues.slice(0, 5)).toEqual([]);
});

// More cash never lowers the number (review of phase 1, Dec 7: $150 gave
// $18.50 a day and $200 gave $15.57, because the cushion's month end jumped
// from Jan 31 to Dec 31). Random students, odd ones and plausible ones (pay,
// rent and bills of a real size, so the cushion and bills every few months
// are common), each with one more counted account whose cash is swept up.
describe("more cash never lowers the number", () => {
  const plausible = (r: R): PlanInput => {
    const today = randomToday(r);
    const pay = pick(r, [20_000, 35_000, 50_000, 80_000, 125_000]);
    const cadence = pick(r, ["weekly", "biweekly", "monthly", "semimonthly"] as const);
    const base = { name: "Job", familySupport: false, amountCents: pay, nextDate: addDays(today, int(r, 0, 30)) };
    const stream: IncomeStream =
      cadence === "monthly" ? { ...base, cadence, paydayDay: pick(r, [1, 15, 28, "last"] as Payday[]) } : cadence === "semimonthly" ? { ...base, cadence, paydayDays: [15, "last"] } : { ...base, cadence };
    return {
      today,
      accounts: chance(r, 0.4) ? [{ kind: "card", counted: null, balanceCents: int(r, 0, 60_000) }] : [],
      bills: [
        { bill: "rent", coveredBy: "me", monthlyCents: pick(r, [30_000, 60_000, 90_000]), dueDay: pick(r, [1, 5, 28]) },
        { bill: "phone", coveredBy: "me", monthlyCents: 4_000, dueDay: int(r, 1, 28) },
      ],
      savingsMonthlyCents: pick(r, [0, 5_000, 10_000]),
      // A quarter have no set payday and answered the least they make (Dec 7).
      ...(chance(r, 0.25) ? { income: [], leastMonthlyCents: pay * 2 } : { income: [stream], ...(chance(r, 0.5) ? { monthIncome: [stream] } : {}) }),
      ...(chance(r, 0.6) ? { longBills: Array.from({ length: int(r, 1, 2) }, () => randomLongBill(r, today)) } : {}),
      spentThisMonthCents: pick(r, [null, 0, 5_000, 40_000]),
    };
  };
  const sweep = (input: PlanInput, label: string, problems: string[], cushions: { count: number }) => {
    let last = -1;
    let lastCash = 0;
    for (let cents = 0; cents <= 300_000; cents += 2_500) {
      const plan = planSafeToSpend({ ...input, accounts: [...input.accounts, { kind: "cash", counted: true, balanceCents: cents }] });
      if (plan.cushion) cushions.count += 1;
      if (plan.dailyCents < last) problems.push(`${label}: $${lastCash / 100} gave ${last}¢, $${cents / 100} gave ${plan.dailyCents}¢ | ${JSON.stringify(input)}`);
      [last, lastCash] = [plan.dailyCents, cents];
    }
  };

  it("for 800 random and 800 plausible students, across the cushion and bills every few months", { timeout: 30_000 }, () => {
    const problems: string[] = [];
    const cushions = { count: 0 };
    const r = rng(20261209);
    const p = rng(20261210);
    for (let i = 0; i < 800; i += 1) {
      const input = randomInput(r);
      sweep({ ...input, ...(chance(r, 0.5) ? { longBills: [randomLongBill(r, input.today)] } : {}) }, `random#${i}`, problems, cushions);
      sweep(plausible(p), `plausible#${i}`, problems, cushions);
    }
    expect(problems.slice(0, 3)).toEqual([]);
    // The sweep really crosses the cushion, not only students with none.
    expect(cushions.count).toBeGreaterThan(3_000);
  });
});

// More money never lowers the number (audit, Dec 8): with the cushion's
// shortfall spread over the days left in the month, a higher pace added more
// to the cushion than to the pace, so $100 more pay or a higher answer could
// lower the number (probe1: by up to $5.72 a day). Plausible students (from
// their own seed), each swept up in pay, in the least they are sure of (the
// ones with no set payday), and in cash.
describe("more money never lowers the number", () => {
  const student = (r: R): PlanInput => {
    const today = randomToday(r);
    const pay = pick(r, [20_000, 35_000, 50_000, 80_000, 125_000]);
    const cadence = pick(r, ["weekly", "biweekly", "monthly", "semimonthly"] as const);
    const base = { key: "job", name: "Job", familySupport: false, amountCents: pay, nextDate: addDays(today, int(r, 0, 30)) };
    const stream: IncomeStream =
      cadence === "monthly" ? { ...base, cadence, paydayDay: pick(r, [1, 15, 28, "last"] as Payday[]) } : cadence === "semimonthly" ? { ...base, cadence, paydayDays: [15, "last"] } : { ...base, cadence };
    const dayOfMonth = Number(today.slice(8));
    return {
      today,
      accounts: [{ kind: "cash", counted: true, balanceCents: pick(r, [0, 5_000, 15_000, 30_000, 60_000, 120_000, 250_000]) }, ...(chance(r, 0.3) ? [{ kind: "card" as const, counted: null, balanceCents: int(r, 0, 60_000) }] : [])],
      bills: [
        { bill: "rent", coveredBy: "me", monthlyCents: pick(r, [30_000, 60_000, 90_000]), dueDay: pick(r, [1, 5, 15, 28]) },
        { bill: "phone", coveredBy: "me", monthlyCents: 4_000, dueDay: int(r, 1, 28) },
      ],
      savingsMonthlyCents: pick(r, [0, 5_000, 10_000]),
      ...(chance(r, 0.3) ? { income: [], leastMonthlyCents: pay * 2 } : { income: [stream], ...(chance(r, 0.7) ? { monthIncome: [stream] } : {}) }),
      ...(chance(r, 0.4) ? { longBills: [randomLongBill(r, today)] } : {}),
      // Not read, or spent about the pace, under it or over it since the 1st.
      spentThisMonthCents: pick(r, [null, (dayOfMonth - 1) * 1_500, (dayOfMonth - 1) * 500, (dayOfMonth - 1) * 3_000]),
      payments: [],
    };
  };
  const rising = (plans: { label: string; cents: number }[], label: string, problems: string[]) => {
    for (let i = 1; i < plans.length; i += 1) if (plans[i].cents < plans[i - 1].cents) problems.push(`${label}: ${plans[i - 1].label} gave ${plans[i - 1].cents}, ${plans[i].label} gave ${plans[i].cents}`);
  };

  it("for 1,500 students: more pay, a higher answer and more cash, each never a lower number", { timeout: 60_000 }, () => {
    const problems: string[] = [];
    const r = rng(20261208);
    let cushioned = 0;
    for (let i = 0; i < 1_500; i += 1) {
      const input = student(r);
      const steps = Array.from({ length: 25 }, (_, k) => k * 2_500);
      if (input.income.length > 0) {
        const bump = (stream: IncomeStream, cents: number) => ({ ...stream, amountCents: stream.amountCents + cents });
        rising(steps.map((cents) => {
          const plan = planSafeToSpend({ ...input, income: input.income.map((stream) => bump(stream, cents)), ...(input.monthIncome ? { monthIncome: input.monthIncome.map((stream) => bump(stream, cents)) } : {}) });
          if (plan.cushion) cushioned += 1;
          return { label: `pay +${cents}`, cents: plan.dailyCents };
        }), `pay#${i} ${JSON.stringify(input)}`, problems);
      } else {
        rising(steps.map((cents) => {
          const plan = planSafeToSpend({ ...input, leastMonthlyCents: (input.leastMonthlyCents ?? 0) + cents * 2 });
          if (plan.cushion) cushioned += 1;
          return { label: `least +${cents * 2}`, cents: plan.dailyCents };
        }), `least#${i} ${JSON.stringify(input)}`, problems);
      }
      rising(steps.map((cents) => ({ label: `cash +${cents * 4}`, cents: planSafeToSpend({ ...input, accounts: [...input.accounts, { kind: "cash", counted: true, balanceCents: cents * 4 }] }).dailyCents })), `cash#${i} ${JSON.stringify(input)}`, problems);
    }
    expect(problems.slice(0, 3)).toEqual([]);
    // The sweeps really cross the cushion.
    expect(cushioned).toBeGreaterThan(5_000);
  });
});

// Day-by-day lives: paychecks land on a true schedule written here (not the
// planner's), bills leave on their due days, the set-asides leave a little
// each day, and the student spends exactly the number. The balance must never
// end a day below $0, and on days with no money in the number should not jump.
type Life = { name: string; start: string; cash: number; streams: { amount: number; dates: (from: string, to: string) => string[]; cadence: IncomeStream["cadence"]; days?: [Payday, Payday]; day?: Payday }[]; bills: BillAnswer[]; savings: number; spend?: "exact" | "nothing" | "double" };

const lastOfMonth = (iso: string) => { const [y, m] = iso.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
function monthly(day: Payday) {
  return (from: string, to: string) => {
    const out: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const dom = Number(d.slice(8));
      const last = lastOfMonth(d);
      const target = day === "last" ? last : Math.min(day, last);
      if (dom === target) out.push(d);
    }
    return out;
  };
}
function every(n: number, anchor: string) {
  return (from: string, to: string) => {
    const out: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const diff = Math.round((Date.parse(d) - Date.parse(anchor)) / 86_400_000);
      if (diff >= 0 && diff % n === 0) out.push(d);
    }
    return out;
  };
}
function semi(a: Payday, b: Payday) {
  const one = monthly(a);
  const two = monthly(b);
  return (from: string, to: string) => [...new Set([...one(from, to), ...two(from, to)])].sort();
}

// The cushion never spikes (audit, Dec 8): spread over the days left in the
// month, the whole shortfall (capped at half the pace) was taken on the 31st
// and a thirtieth of it on the 1st, so the number fell by up to half on the
// month's last days with nothing spent. Students short of cash, on a pay
// schedule, spending exactly the number, half of them in a month's last 10
// days: on a day with no money in or out (no payday, no bill, not the 1st,
// when this month's money starts again) and the same look-ahead, the cushion
// a day never rises by more than CUSHION_STEADY_CENTS, and one that starts
// starts that small. It may fall faster: a student held under the pace by the
// look-ahead closes the gap sooner.
const CUSHION_STEADY_CENTS = 3;
describe("the cushion a day is steady on days with no money in or out", () => {
  it("for 3,000 students short of cash, the day after each of 10 days", { timeout: 60_000 }, () => {
    const problems: string[] = [];
    const r = rng(20261213);
    let checked = 0;
    let monthEnds = 0;
    for (let i = 0; i < 3_000; i += 1) {
      const any = randomToday(r);
      const start = chance(r, 0.5) ? `${any.slice(0, 8)}${String(int(r, 20, 28)).padStart(2, "0")}` : any;
      const pay = pick(r, [20_000, 35_000, 50_000, 80_000]);
      const cadence = pick(r, ["weekly", "biweekly", "monthly", "semimonthly"] as const);
      const amountCents = cadence === "monthly" ? pay * 2 : cadence === "weekly" ? Math.round(pay / 2) : pay;
      const anchor = addDays(start, int(r, 1, 20));
      const paydayDay = pick(r, [1, 15, 28, "last"] as Payday[]);
      const dates = cadence === "monthly" ? monthly(paydayDay) : cadence === "semimonthly" ? semi(15, "last") : every(cadence === "weekly" ? 7 : 14, anchor);
      const rentDay = pick(r, [1, 5, 15, 28]);
      const bills: BillAnswer[] = [{ bill: "rent", coveredBy: "me", monthlyCents: pick(r, [30_000, 60_000, 90_000]), dueDay: rentDay }];
      let cash = int(r, 10, 200) * 1_000;
      let spent: number | null = chance(r, 0.5) ? 0 : null;
      for (let day = 0; day < 10; day += 1) {
        const today = addDays(start, day);
        const tomorrow = addDays(today, 1);
        const base = { key: "job", name: "Job", familySupport: false, amountCents };
        const stream = (date: string): IncomeStream => {
          const nextDate = dates(addDays(date, 1), addDays(date, 70))[0];
          return cadence === "monthly" ? { ...base, nextDate, cadence, paydayDay } : cadence === "semimonthly" ? { ...base, nextDate, cadence, paydayDays: [15, "last"] } : { ...base, nextDate, cadence };
        };
        const input = (date: string, balanceCents: number, spentThisMonthCents: number | null): PlanInput => ({ today: date, accounts: [{ kind: "cash", counted: true, balanceCents }], bills, savingsMonthlyCents: 0, income: [stream(date)], monthIncome: [stream(date)], spentThisMonthCents });
        const plan = planSafeToSpend(input(today, cash, spent));
        const quiet = !tomorrow.endsWith("-01") && Number(tomorrow.slice(8)) !== rentDay && dates(tomorrow, addDays(tomorrow, 1)).length === 0;
        if (quiet) {
          // No cushion is $0 a day: one that starts must start small too.
          const next = planSafeToSpend(input(tomorrow, cash - plan.dailyCents, spent === null ? null : spent + plan.dailyCents));
          if ((plan.cushion || next.cushion) && next.windowEnd === plan.windowEnd) {
            checked += 1;
            if (Number(today.slice(8)) >= 25) monthEnds += 1;
            const [before, after] = [plan.cushion?.dailyCents ?? 0, next.cushion?.dailyCents ?? 0];
            if (after - before > CUSHION_STEADY_CENTS) problems.push(`#${i} ${today}: ${before} then ${after} | ${JSON.stringify(input(today, cash, spent))}`);
          }
        }
        // Spend the number; the pay and bills of the day after land that morning.
        cash -= plan.dailyCents;
        if (spent !== null) spent = tomorrow.endsWith("-01") ? 0 : spent + plan.dailyCents;
        if (dates(tomorrow, tomorrow).length > 0) cash += amountCents;
        if (Number(tomorrow.slice(8)) === rentDay) cash -= bills[0].monthlyCents!;
      }
    }
    expect(problems.slice(0, 3)).toEqual([]);
    expect(checked).toBeGreaterThan(1_500);
    expect(monthEnds).toBeGreaterThan(300);
  });
});

// pattern (rollover lives): "exact" spends the number every day; "nothing3"
// spends nothing the first three days, then the number; "double3" spends
// double the number the first three days, then the number.
function live(life: Life, days = 150, readSpending = false, pattern: "exact" | "nothing3" | "double3" = "exact") {
  let spentMonth = 0;
  let balance = life.cash;
  const out: { date: string; daily: number; balance: number; moneyIn: number; line: string }[] = [];
  // Bills due in the 10 days before the start were paid on their days (the
  // bank's recent payments show them), so none is mistaken for late.
  const paid: Payment[] = life.bills.flatMap((bill): Payment[] =>
    bill.coveredBy === "me" && bill.dueDay !== null && !(bill.bill === "groceries" && bill.dueDay === 31)
      ? monthly(bill.dueDay as Payday)(addDays(life.start, -10), addDays(life.start, -1)).map((postedOn) => ({ postedOn, amountCents: bill.monthlyCents ?? 0, category: "RENT_AND_UTILITIES", categoryDetailed: bill.bill === "rent" ? "RENT_AND_UTILITIES_RENT" : bill.bill === "phone" ? "RENT_AND_UTILITIES_TELEPHONE" : null }))
      : [],
  );
  // The goal and bills with no date leave the balance a little each day, at
  // the month's own days, as the planner sets them aside (Dec 9; was 30.4).
  const asideMonthly =
    life.savings +
    life.bills.filter((b) => b.coveredBy === "me" && (b.dueDay === null || (b.bill === "groceries" && b.dueDay === 31))).reduce((s, b) => s + (b.monthlyCents ?? 0), 0);
  for (let t = 0; t < days; t += 1) {
    const today = addDays(life.start, t);
    let moneyIn = 0;
    for (const stream of life.streams) if (stream.dates(today, today).length) moneyIn += stream.amount;
    balance += moneyIn;
    for (const bill of life.bills) {
      if (bill.coveredBy !== "me" || bill.dueDay === null || (bill.bill === "groceries" && bill.dueDay === 31)) continue;
      if (monthly(bill.dueDay as Payday)(today, today).length) {
        balance -= bill.monthlyCents ?? 0;
        paid.push({ postedOn: today, amountCents: bill.monthlyCents ?? 0, category: "RENT_AND_UTILITIES", categoryDetailed: bill.bill === "rent" ? "RENT_AND_UTILITIES_RENT" : bill.bill === "phone" ? "RENT_AND_UTILITIES_TELEPHONE" : null });
      }
    }
    // What the detector would hand over: each stream's next payday after today.
    const income: IncomeStream[] = life.streams.map((stream) => {
      const next = stream.dates(addDays(today, 1), addDays(today, 70))[0];
      const base = { name: "Job", familySupport: false, amountCents: stream.amount, nextDate: next };
      if (stream.cadence === "semimonthly") return { ...base, cadence: "semimonthly", paydayDays: stream.days! };
      if (stream.cadence === "monthly") return { ...base, cadence: "monthly", ...(stream.day !== undefined ? { paydayDay: stream.day } : {}) };
      return { ...base, cadence: stream.cadence };
    });
    const plan = planSafeToSpend({
      today,
      accounts: [{ kind: "cash", counted: true, balanceCents: Math.round(balance) }],
      bills: life.bills,
      savingsMonthlyCents: life.savings,
      income,
      payments: paid.filter((p) => p.postedOn >= addDays(today, -10)),
      spentThisMonthCents: readSpending ? spentMonth : null,
    });
    const first3 = t < 3;
    const spend =
      pattern === "nothing3" ? (first3 ? 0 : plan.dailyCents)
      : pattern === "double3" ? (first3 ? plan.dailyCents * 2 : plan.dailyCents)
      : life.spend === "nothing" ? 0 : life.spend === "double" ? plan.dailyCents * 2 : plan.dailyCents;
    balance -= spend + asideMonthly / daysPerMonthOn(today);
    // Spending since the 1st, as This month reads it; a new month starts at $0.
    spentMonth = addDays(today, 1).endsWith("-01") ? 0 : spentMonth + spend;
    out.push({ date: today, daily: plan.dailyCents, balance, moneyIn, line: planHeadline(plan) });
  }
  return out;
}

const LIVES: Life[] = [
  { name: "Maya biweekly $500, rent 1st", start: "2026-12-04", cash: 62_000, streams: [{ amount: 50_000, cadence: "biweekly", dates: every(14, "2026-12-11") }], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 50_000, dueDay: 1 }, { bill: "phone", coveredBy: "me", monthlyCents: 4_000, dueDay: 15 }], savings: 5_000 },
  { name: "semimonthly 15/last, rent 31st", start: "2026-01-20", cash: 30_000, streams: [{ amount: 70_000, cadence: "semimonthly", days: [15, "last"], dates: semi(15, "last") }], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 90_000, dueDay: 31 }], savings: 0 },
  { name: "monthly 31st pay, rent 1st, tight", start: "2026-01-02", cash: 5_000, streams: [{ amount: 120_000, cadence: "monthly", day: 31, dates: monthly(31) }], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 100_000, dueDay: 1 }], savings: 2_000 },
  { name: "weekly $95, phone 29th, groceries", start: "2027-02-01", cash: 2_000, streams: [{ amount: 9_500, cadence: "weekly", dates: every(7, "2027-02-03") }], bills: [{ bill: "phone", coveredBy: "me", monthlyCents: 3_000, dueDay: 29 }, { bill: "groceries", coveredBy: "me", monthlyCents: 12_000, dueDay: 31 }], savings: 1_000 },
  { name: "two jobs + family monthly", start: "2026-08-28", cash: 40_000, streams: [{ amount: 30_000, cadence: "biweekly", dates: every(14, "2026-09-04") }, { amount: 20_000, cadence: "weekly", dates: every(7, "2026-08-31") }, { amount: 25_000, cadence: "monthly", day: 1, dates: monthly(1) }], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 110_000, dueDay: 1 }, { bill: "car", coveredBy: "me", monthlyCents: 25_000, dueDay: 20 }, { bill: "tuition", coveredBy: "me", monthlyCents: 60_000, dueDay: null }], savings: 10_000 },
  { name: "bills above income", start: "2026-12-01", cash: 300_000, streams: [{ amount: 40_000, cadence: "monthly", day: 15, dates: monthly(15) }], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 90_000, dueDay: 3 }], savings: 0 },
  { name: "leap year Feb 29 payday", start: "2028-02-10", cash: 10_000, streams: [{ amount: 80_000, cadence: "semimonthly", days: [14, 29], dates: semi(14, 29) }], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 60_000, dueDay: 30 }], savings: 3_000 },
  { name: "never spends", start: "2026-12-04", cash: 62_000, streams: [{ amount: 50_000, cadence: "biweekly", dates: every(14, "2026-12-11") }], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 50_000, dueDay: 1 }], savings: 5_000, spend: "nothing" },
  { name: "spends double", start: "2026-12-04", cash: 62_000, streams: [{ amount: 50_000, cadence: "biweekly", dates: every(14, "2026-12-11") }], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 50_000, dueDay: 1 }], savings: 5_000, spend: "double" },
  { name: "year boundary, payday Jan 1", start: "2026-12-20", cash: 15_000, streams: [{ amount: 100_000, cadence: "monthly", day: 1, dates: monthly(1) }], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 80_000, dueDay: 1 }], savings: 0 },
];

describe("lives on a true schedule, spending exactly the number", () => {
  for (const life of LIVES) {
    it(life.name + (life.spend ? ` (${life.spend})` : ""), () => {
      const days = live(life);
      // Bills above pay: the number is $0 every day and the bills alone take the balance under.
      if (life.name === "bills above income") {
        expect(days.every((d) => d.daily === 0)).toBe(true);
        return;
      }
      if (life.name.startsWith("two jobs")) {
        // Rent, car, tuition and savings ($2,050) are more than the pay counted ($1,650): $0 every day.
        expect(days.every((d) => d.daily === 0)).toBe(true);
        return;
      }
      if (life.spend !== "double") expect(days.filter((d) => d.balance < -1)).toEqual([]);
      for (let i = 1; i < days.length; i += 1) {
        // The 1st of a month may move by the change in the month's length
        // (Dec 9: each month's own days, 28 to 31), never any other day.
        if (days[i].moneyIn > 0 || days[i - 1].moneyIn > 0 || life.spend || days[i].date.endsWith("-01")) continue;
        // Dec 9, for Yunho's review: each month now spends exactly its own
        // money over its own days (no 30.4, which quietly under-spent short
        // months), so near a month's end a student spending exactly the number
        // can come closer to the next month's bills, and the look-ahead or
        // the bill cushion may trim the number a little on a day that is not
        // the 1st (worst seen: Feb 25 to 26, $17.85 to $16.74). Only when one
        // of them is what the number says on either day, and at most 7%.
        if (days[i].line !== PLAN_COPY.fromPay || days[i - 1].line !== PLAN_COPY.fromPay) {
          expect(Math.abs(days[i].daily - days[i - 1].daily)).toBeLessThanOrEqual(Math.max(1, Math.ceil(0.07 * days[i - 1].daily)));
          continue;
        }
        expect(Math.abs(days[i].daily - days[i - 1].daily)).toBeLessThanOrEqual(1);
      }
    });
  }
});


describe("lives with spending read: money not spent rolls over within the month", () => {
  for (const life of LIVES.filter((l) => !l.spend && !["bills above income", "two jobs + family monthly"].includes(l.name))) {
    it(life.name, () => {
      const exact = live(life, 60, true, "exact");
      const nothing = live(life, 60, true, "nothing3");
      const double = live(life, 60, true, "double3");
      expect(exact.filter((d) => d.balance < -1)).toEqual([]);
      const later = (days: typeof exact) => days.slice(3).map((d) => d.daily);
      const [e, n, d] = [later(exact), later(nothing), later(double)];
      // Not spending for three days never lowers a later day, and raises some.
      expect(n.every((cents, i) => cents >= e[i] - 1)).toBe(true);
      expect(n.some((cents, i) => cents > e[i])).toBe(true);
      // Spending double never raises a later day, and lowers some.
      expect(d.every((cents, i) => cents <= e[i] + 1)).toBe(true);
      expect(d.some((cents, i) => cents < e[i])).toBe(true);
    });
  }
});
