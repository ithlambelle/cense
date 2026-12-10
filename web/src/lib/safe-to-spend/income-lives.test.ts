// Created with Claude Code (2026-12-07). Day-by-day lives for safe to spend
// v2.1, phase 3, through the whole server reading (the detector, the
// student's answers, the pay found as of the 1st, the planner): each student
// spends exactly the number every day for 60 days, pay and rent land on their
// own true schedule written here, and no day may end below $0.
//
// - Dana drives for DoorDash, paid on no set day, and answered the least she
//   is sure to make with the prefilled lowest month.
// - Sam started a campus job and said Yes to "Is this your paycheck?" after
//   his 2nd paycheck (and, again, answered "New job?" after his 1st).
// - Riley has a campus job on a schedule and said No about a second payer
//   (a lab stipend paid through payroll, Dec 8: reimbursements are no
//   longer asked about at all): it is never counted.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { RecurringTransaction } from "@/lib/budget/recurring";
import { addDays } from "@/lib/reminders/schedule";

import type { BillAnswer } from "./compute";
import { paycheckQuestion, type IncomeAnswers, type PaycheckAnswer } from "./income-questions";
import { planSafeToSpend, type SafeToSpendPlan } from "./plan";
import { answeredIncome, incomeFromTransactions, monthIncomeFromTransactions, withCountedFrom } from "./plan-inputs";

const READ_DAYS = 124;
let n = 0;
const tx = (posted_on: string, amount_cents: number, merchant: string, category: string, category_detailed: string, description: string | null = null): RecurringTransaction => ({
  transaction_id: `l${(n += 1)}`, account_id: "chk", posted_on, amount_cents, pending: false, category, category_detailed, merchant_name: merchant, description,
});
const rent = (date: string, cents: number) => tx(date, cents, "Brighton Ave Apartments", "RENT_AND_UTILITIES", "RENT_AND_UTILITIES_RENT");
const coffee = (date: string, cents: number) => tx(date, cents, "Cafe", "FOOD_AND_DRINK", "FOOD_AND_DRINK_COFFEE");

type Life = {
  start: string;
  cash: number;
  history: RecurringTransaction[];
  // What posts on a day (pay, rent), from the true schedule.
  on: (date: string) => RecurringTransaction[];
  bills: BillAnswer[];
  // The student's answers: what they say when asked, and the least they make.
  least: number | null;
  // null: the student leaves the card unanswered today.
  says: (question: NonNullable<ReturnType<typeof paycheckQuestion>>) => PaycheckAnswer | null;
};

function live(life: Life, days = 60) {
  const rows = [...life.history];
  let balance = life.cash;
  let lowest = Infinity;
  const answeredOn = new Map<string, string>();
  const answers: IncomeAnswers = { leastMonthlyCents: life.least, paychecks: new Map(), answeredOn };
  const spentByMonth = new Map<string, number>();
  const numbers: number[] = [];
  const plans: SafeToSpendPlan[] = [];
  const asked: string[] = [];
  for (let day = 0; day < days; day += 1) {
    const date = addDays(life.start, day);
    // The morning: what posts today (Plaid's sign: money in is below 0).
    for (const row of life.on(date)) {
      rows.push(row);
      balance -= row.amount_cents;
    }
    const recent = rows.filter((row) => row.posted_on >= addDays(date, -READ_DAYS) && row.posted_on <= date);
    const read = incomeFromTransactions(recent, date);
    let answered = answeredIncome(recent, date, read, answers);
    // Asked today: the student answers, and the number is read again (as the app does).
    const question = answered.questions?.paycheckQuestion;
    if (question) {
      const said = life.says(question);
      if (!asked.some((ask) => ask.endsWith(`${question.kind} ${said ?? "unanswered"}`))) asked.push(`${date} ${question.kind} ${said ?? "unanswered"}`);
      if (said) {
        (answers.paychecks as Map<string, PaycheckAnswer>).set(question.key, said);
        answeredOn.set(question.key, date);
        answered = answeredIncome(recent, date, read, answers);
      }
    }
    const month = date.slice(0, 7);
    const monthIncome = monthIncomeFromTransactions(rows.filter((row) => row.posted_on <= date), date, READ_DAYS).filter((stream) => !(stream.key && answered.rejected.has(stream.key)));
    const plan = planSafeToSpend({
      today: date,
      accounts: [{ kind: "cash", counted: true, balanceCents: balance }],
      bills: life.bills,
      savingsMonthlyCents: 0,
      // As the server reads it (store.ts): pay not found on the 1st counts from the day it was (Dec 8).
      income: withCountedFrom(answered.income, monthIncome, recent, date, answeredOn),
      foundBills: read.foundBills,
      payments: read.payments,
      incomeRead: read.incomeRead,
      spentThisMonthCents: spentByMonth.get(month) ?? 0,
      monthIncome,
      leastMonthlyCents: answered.questions?.leastMonthlyCents ?? null,
    });
    // Spends exactly the number.
    numbers.push(plan.dailyCents);
    plans.push(plan);
    if (plan.dailyCents > 0) {
      rows.push(coffee(date, plan.dailyCents));
      balance -= plan.dailyCents;
      spentByMonth.set(month, (spentByMonth.get(month) ?? 0) + plan.dailyCents);
    }
    lowest = Math.min(lowest, balance);
  }
  return { lowest, numbers, plans, asked, balance };
}

const due = (bill: BillAnswer["bill"], monthlyCents: number, dueDay: number): BillAnswer => ({ bill, coveredBy: "me", monthlyCents, dueDay });
const average = (values: number[]) => Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);

describe("60 days spending exactly the number", () => {
  it("Dana, DoorDash with no set payday, answered $980: never below $0", () => {
    // Payouts on no set day: three in September to November history, then the same pattern on.
    const payouts = new Map<string, number>([
      ["2026-09-03", 30_000], ["2026-09-11", 41_000], ["2026-09-14", 18_000], ["2026-09-26", 35_000],
      ["2026-10-02", 22_000], ["2026-10-15", 39_000], ["2026-10-27", 37_000],
      ["2026-11-04", 51_000], ["2026-11-08", 16_000], ["2026-11-19", 44_000], ["2026-11-30", 30_000],
      ["2026-12-05", 27_000], ["2026-12-12", 33_000], ["2026-12-19", 21_000], ["2026-12-28", 30_000],
      ["2027-01-06", 24_000], ["2027-01-09", 35_000], ["2027-01-20", 26_000], ["2027-01-29", 29_000],
      ["2027-02-03", 31_000],
    ]);
    const payout = (date: string) => (payouts.has(date) ? [tx(date, -payouts.get(date)!, "DoorDash", "INCOME", "INCOME_OTHER_INCOME", "DOORDASH DASHER PAYOUT")] : []);
    const history = [coffee("2026-08-20", 450), ...[...payouts.keys()].filter((date) => date < "2026-12-07").flatMap(payout), rent("2026-09-01", 50_000), rent("2026-10-01", 50_000), rent("2026-11-01", 50_000), rent("2026-12-01", 50_000)];
    const result = live({
      start: "2026-12-07", cash: 70_000, history, bills: [due("rent", 50_000, 1)], least: 98_000, says: () => "no",
      on: (date) => [...payout(date), ...(date.endsWith("-01") ? [rent(date, 50_000)] : [])],
    });
    // (98,000 − 50,000 rent) ÷ 31 days in December = 1,548.4 → 1,548¢.
    expect(result.plans[0]).toMatchObject({ leastMonthlyCents: 98_000, paceDailyCents: 1_548 });
    expect(result.asked).toEqual([]);
    expect(result.lowest).toBeGreaterThanOrEqual(0);
    // What the student saw: a number most days, never more than the pace's month.
    expect(Math.max(...result.numbers)).toBeGreaterThan(0);
    console.info(`Dana: lowest balance ${result.lowest}¢, average number ${average(result.numbers)}¢, range ${Math.min(...result.numbers)} to ${Math.max(...result.numbers)}¢, days at $0 ${result.numbers.filter((x) => x === 0).length}`);
  });

  // $500 every other Friday from Dec 4 (CAMPUS CAFE PAYROLL), rent $400 on the 1st, $300 to start.
  const paydays = Array.from({ length: 6 }, (_, k) => addDays("2026-12-04", 14 * k));
  const pay = (date: string) => (paydays.includes(date) ? [tx(date, -50_000, "Campus Cafe", "INCOME", "INCOME_WAGES", "CAMPUS CAFE PAYROLL")] : []);
  const samHistory = [coffee("2026-08-20", 450), rent("2026-09-01", 40_000), rent("2026-10-01", 40_000), rent("2026-11-01", 40_000), rent("2026-12-01", 40_000)];
  const sam = (says: Life["says"]) =>
    live({ start: "2026-12-04", cash: 30_000, history: samHistory, bills: [due("rent", 40_000, 1)], least: null, says, on: (date) => [...pay(date), ...(date.endsWith("-01") ? [rent(date, 40_000)] : [])] });

  it("Sam, a new campus job, said Yes after 2 paychecks: never below $0", () => {
    // He leaves "New job?" unanswered; on Dec 18 (the 2nd paycheck) he is
    // asked "Is this your paycheck?" and says Yes. Until then nothing is
    // counted: $0, as before. The detector takes over at the 3rd paycheck.
    const result = sam((question) => (question.kind === "confirm" ? "yes" : null));
    expect(result.asked).toEqual(["2026-12-04 frequency unanswered", "2026-12-18 confirm yes"]);
    expect(result.numbers.slice(0, 14).every((cents) => cents === 0)).toBe(true);
    expect(result.plans[14]).toMatchObject({ incomeMonthlyCents: 100_000, streams: [{ name: "Campus Cafe", nextPayday: "2027-01-01" }] });
    expect(result.lowest).toBeGreaterThanOrEqual(0);
    console.info(`Sam (yes after 2): lowest balance ${result.lowest}¢, average number ${average(result.numbers)}¢, range ${Math.min(...result.numbers)} to ${Math.max(...result.numbers)}¢, average from Dec 18 ${average(result.numbers.slice(14))}¢`);
  });

  it("Sam answering New job? with every two weeks after the 1st paycheck: never below $0", () => {
    const result = sam((question) => (question.kind === "frequency" ? "biweekly" : "yes"));
    expect(result.asked).toEqual(["2026-12-04 frequency biweekly"]);
    expect(result.lowest).toBeGreaterThanOrEqual(0);
    console.info(`Sam (every two weeks): lowest balance ${result.lowest}¢, average number ${average(result.numbers)}¢, range ${Math.min(...result.numbers)} to ${Math.max(...result.numbers)}¢`);
  });

  it("Riley said No about a stipend through payroll: never counted, never below $0", () => {
    // Campus job: $600 every other Friday since September. A lab stipend: $300 from "LAB STIPEND PAYROLL" on Nov 27 and Dec 11, then Dec 25.
    const job = Array.from({ length: 14 }, (_, k) => addDays("2026-09-04", 14 * k));
    const reimb = ["2026-11-27", "2026-12-11", "2026-12-25", "2027-01-08"];
    const posts = (date: string) => [
      ...(job.includes(date) ? [tx(date, -60_000, "BU Dining", "INCOME", "INCOME_WAGES", "BU DINING PAYROLL")] : []),
      ...(reimb.includes(date) ? [tx(date, -30_000, "Lab Stipend", "INCOME", "INCOME_OTHER_INCOME", "LAB STIPEND PAYROLL")] : []),
      ...(date.endsWith("-01") ? [rent(date, 70_000)] : []),
    ];
    const history = [coffee("2026-08-20", 450), ...Array.from({ length: 110 }, (_, k) => addDays("2026-08-30", k)).filter((date) => date < "2026-12-12").flatMap(posts)];
    const result = live({ start: "2026-12-12", cash: 40_000, history, bills: [due("rent", 70_000, 1)], least: null, says: () => "no", on: posts });
    // Asked once (the 2 stipend payments), said No: only the job counts, 2 × $600.
    expect(result.asked).toEqual(["2026-12-12 confirm no"]);
    for (const plan of result.plans) expect(plan.streams.map((stream) => stream.name)).toEqual(["BU Dining"]);
    expect(result.plans.at(-1)!.incomeMonthlyCents).toBe(120_000);
    expect(result.lowest).toBeGreaterThanOrEqual(0);
    console.info(`Riley: lowest balance ${result.lowest}¢, average number ${average(result.numbers)}¢, range ${Math.min(...result.numbers)} to ${Math.max(...result.numbers)}¢`);
  });
});
