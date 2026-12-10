// Created with Claude Code (2026-12-07). Income that is honest about
// uncertainty (safe to spend v2.1, phase 3, Ben approved section 3 of the
// proposal): the least a student with no set payday is sure to make, and
// "Is this your paycheck?" after 2 paychecks. Every expected number has its
// arithmetic beside it.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { incomeGroups, payrollCue, type RecurringTransaction } from "@/lib/budget/recurring";
import { addDays } from "@/lib/reminders/schedule";

import { planHeadline, planNotes } from "./copy";
import { irregularIncome, pairSchedule, paycheckQuestion, probableStreams, type IncomeAnswers, type PaycheckAnswer } from "./income-questions";
import { daysPerMonthOn, planSafeToSpend, type PlanInput } from "./plan";
import { answeredIncome, incomeFromTransactions } from "./plan-inputs";

let n = 0;
const row = (posted_on: string, amount_cents: number, merchant: string | null, overrides: Partial<RecurringTransaction> = {}): RecurringTransaction => ({
  transaction_id: `t${(n += 1)}`, account_id: "chk", posted_on, amount_cents, pending: false,
  category: "INCOME", category_detailed: "INCOME_OTHER_INCOME", merchant_name: merchant, description: null, ...overrides,
});
const answers = (least: number | null, paychecks: [string, PaycheckAnswer][] = []): IncomeAnswers => ({ leastMonthlyCents: least, paychecks: new Map(paychecks) });
const plan = (input: Partial<PlanInput> & Pick<PlanInput, "today">) =>
  planSafeToSpend({ accounts: [], bills: [], savingsMonthlyCents: 0, income: [], spentThisMonthCents: null, ...input });

describe("the payroll cue", () => {
  it("is in the bank line (PAYROLL, DIR DEP, DIRECT DEP) or Plaid's wages category", () => {
    const cue = (description: string | null, category_detailed: string | null = "INCOME_OTHER_INCOME", merchant_name: string | null = null, amount_cents = -50_000) => payrollCue({ description, category_detailed, merchant_name, amount_cents });
    expect(cue("CAMPUS CAFE PAYROLL")).toBe("bank_line");
    expect(cue("ACME DIR DEP 1234")).toBe("bank_line");
    expect(cue("DIRECT DEPOSIT ACME")).toBe("bank_line");
    expect(cue(null, "INCOME_WAGES")).toBe("category");
    expect(cue(null, "INCOME_SALARY")).toBe("category");
    expect(cue("ACME PAYROLL", "INCOME_WAGES")).toBe("both");
    expect(cue(null, null, "Gusto Payroll")).toBe("bank_line");
    // Not pay cues: a deposit, family money, a gig payout with no payroll words.
    expect(cue("DEPOSIT")).toBeNull();
    expect(cue("ZELLE FROM MOM")).toBeNull();
    expect(cue("DOORDASH DASHER PAYOUT")).toBeNull();
    expect(cue("PAYPAL TRANSFER")).toBeNull();
  });

  // Audit, Dec 8 (probe4): PPD is the ACH code for any company's deposit,
  // and refunds and claims carry payroll categories now and then.
  it("is never PPD, never a line that says it is a refund, a claim or the like, never under $50", () => {
    const cue = (description: string, category_detailed = "INCOME_OTHER_INCOME", amount_cents = -50_000) => payrollCue({ description, category_detailed, merchant_name: null, amount_cents });
    expect(cue("ACME CORP PPD ID: 99")).toBeNull();
    for (const line of ["BU PAYROLL REFUND", "GEICO CLAIM PAYROLL", "LAB REIMB PAYROLL", "REIMBURSEMENT DIR DEP", "VISA REBATE DIRECT DEP", "RETURN DIR DEP", "ACH REVERSAL PAYROLL", "PAYROLL ADJ", "PAYROLL ADJUSTMENT", "INTEREST DIR DEP", "IRS TAX REFUND DIR DEP"]) {
      expect([line, cue(line)]).toEqual([line, null]);
      expect([line, cue(line, "INCOME_WAGES")]).toEqual([line, null]);
    }
    // $49.99 is not a paycheck to ask about; $50 is.
    expect(cue("ACME PAYROLL", "INCOME_WAGES", -4_999)).toBeNull();
    expect(cue("ACME PAYROLL", "INCOME_WAGES", -5_000)).toBe("both");
  });

  // The audit's table (probe4): before, every row but the transfers asked "Is
  // this your paycheck?" (an aid refund twice, as "Deposit"; an insurance
  // claim; a parent's ACH by name; unemployment as "Income"), and an Amazon
  // refund asked "New job?".
  it("asks about none of the audit's deposits that are not pay", () => {
    let k = 0;
    const tx = (date: string, cents: number, merchant: string | null, category: string, detail: string, description: string): RecurringTransaction =>
      ({ transaction_id: `p${(k += 1)}`, account_id: "chk", posted_on: date, amount_cents: cents, pending: false, category, category_detailed: detail, merchant_name: merchant, description });
    const cases: [string, RecurringTransaction[], string][] = [
      ["aid refund", [tx("2026-09-03", -250_000, "Boston University", "INCOME", "INCOME_OTHER_INCOME", "BOSTON UNIVERSITY REFUND PPD ID: 1234"), tx("2026-09-17", -180_000, "Boston University", "INCOME", "INCOME_OTHER_INCOME", "BOSTON UNIVERSITY REFUND PPD ID: 1234")], "2026-09-18"],
      ["aid refund, no merchant", [tx("2026-09-03", -250_000, null, "TRANSFER_IN", "TRANSFER_IN_DEPOSIT", "BOSTON UNIV STDNT REFUND PPD ID: 99"), tx("2026-09-17", -180_000, null, "TRANSFER_IN", "TRANSFER_IN_DEPOSIT", "BOSTON UNIV STDNT REFUND PPD ID: 99")], "2026-09-18"],
      ["insurance claim", [tx("2026-10-01", -40_000, "Geico", "INCOME", "INCOME_OTHER_INCOME", "GEICO CLAIM PMT PPD ID: 55"), tx("2026-10-15", -30_000, "Geico", "INCOME", "INCOME_OTHER_INCOME", "GEICO CLAIM PMT PPD ID: 55")], "2026-10-16"],
      ["Amazon refund", [tx("2026-10-10", -8_999, "Amazon", "INCOME", "INCOME_OTHER_INCOME", "AMAZON.COM REFUND PPD ID: 77")], "2026-10-11"],
      ["unemployment", [tx("2026-10-02", -45_000, null, "INCOME", "INCOME_UNEMPLOYMENT", "MA DUA UI BENEFITS PPD ID: 1"), tx("2026-10-09", -45_000, null, "INCOME", "INCOME_UNEMPLOYMENT", "MA DUA UI BENEFITS PPD ID: 1")], "2026-10-10"],
      ["parent ACH by name", [tx("2026-10-02", -30_000, null, "TRANSFER_IN", "TRANSFER_IN_DEPOSIT", "DOE JOHN PERSONAL PPD ID: 4"), tx("2026-10-16", -30_000, null, "TRANSFER_IN", "TRANSFER_IN_DEPOSIT", "DOE JOHN PERSONAL PPD ID: 4")], "2026-10-17"],
      ["parent through INCOME", [tx("2026-10-02", -30_000, "John Doe", "INCOME", "INCOME_OTHER_INCOME", "JOHN DOE PPD ID: 4"), tx("2026-10-16", -30_000, "John Doe", "INCOME", "INCOME_OTHER_INCOME", "JOHN DOE PPD ID: 4")], "2026-10-17"],
    ];
    for (const [label, rows, date] of cases) expect([label, paycheckQuestion(incomeGroups(rows, date), new Set(), new Map(), date)]).toEqual([label, null]);
  });

  it("names a payer the bank line names, not \"Deposit\" or \"Income\"", () => {
    const pay = (date: string) => row(date, -48_000, null, { category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_DEPOSIT", description: "BOSTONUNIVERSITY PAYROLL DEPOSIT" });
    const question = paycheckQuestion(incomeGroups([pay("2026-11-20"), pay("2026-12-04")], "2026-12-07"), new Set(), new Map(), "2026-12-07");
    expect(question).toMatchObject({ kind: "confirm", name: "Bostonuniversity", cue: "bank_line" });
  });
});

// Dana drives for DoorDash: payouts on no set day, $1,240 in September, $980
// in October and $1,410 in November. Today is Dec 7; her bank has sent rows
// since Aug 20.
describe("irregular income: the least you're sure you'll make", () => {
  const today = "2026-12-07";
  const dash = (date: string, cents: number) => row(date, -cents, "DoorDash", { description: "DOORDASH DASHER PAYOUT" });
  const dana = [
    row("2026-08-20", 450, "Cafe", { category: "FOOD_AND_DRINK", category_detailed: "FOOD_AND_DRINK_COFFEE" }),
    // September: 300 + 410 + 180 + 350 = $1,240.
    dash("2026-09-03", 30_000), dash("2026-09-11", 41_000), dash("2026-09-14", 18_000), dash("2026-09-26", 35_000),
    // October: 220 + 390 + 370 = $980.
    dash("2026-10-02", 22_000), dash("2026-10-15", 39_000), dash("2026-10-27", 37_000),
    // November: 510 + 160 + 440 + 300 = $1,410.
    dash("2026-11-04", 51_000), dash("2026-11-08", 16_000), dash("2026-11-19", 44_000), dash("2026-11-30", 30_000),
    // December so far: not a full month, not counted.
    dash("2026-12-05", 27_000),
  ];

  it("finds no paycheck on a schedule, so the number was $0", () => {
    expect(incomeFromTransactions(dana, today).income).toEqual([]);
  });

  it("shows the average and the lowest of the last 3 full months: $1,210 and $980", () => {
    // (1,240 + 980 + 1,410) ÷ 3 = $1,210 a month on average; October is the lowest.
    expect(irregularIncome(incomeGroups(dana, today), today, "2026-08-20")).toEqual({ averageMonthlyCents: 121_000, lowestMonthlyCents: 98_000, months: 3, suggestedMonthlyCents: 98_000 });
    const read = incomeFromTransactions(dana, today);
    expect(answeredIncome(dana, today, read, answers(null)).questions).toEqual({ irregular: { averageMonthlyCents: 121_000, lowestMonthlyCents: 98_000, months: 3, suggestedMonthlyCents: 98_000 }, leastMonthlyCents: null, paycheckQuestion: null });
  });

  it("only months the bank's history covers from their 1st; none when money in is under $50 a month", () => {
    // History from Oct 3: only November is a full month the bank covers.
    expect(irregularIncome(incomeGroups(dana, today), today, "2026-10-03")).toEqual({ averageMonthlyCents: 141_000, lowestMonthlyCents: 141_000, months: 1, suggestedMonthlyCents: 141_000 });
    expect(irregularIncome(incomeGroups(dana, today), today, "2026-12-01")).toBeNull();
    const tiny = [row("2026-08-20", 450, "Cafe", { category: "FOOD_AND_DRINK" }), row("2026-10-10", -2_000, null, { category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_ACCOUNT_TRANSFER", description: "ZELLE FROM SAM LEE" })];
    expect(irregularIncome(incomeGroups(tiny, today), today, "2026-08-20")).toBeNull();
  });

  // Audit, Dec 8: a $0 month prefilled $0, and an aid refund counted as months of pay.
  it("a month with no money in: the prefill is the lowest month above $0 when 2 had money in, else none", () => {
    // September $1,240, October nothing, November $1,410: (1,240 + 0 + 1,410) ÷ 3 = $883.33.
    const gap = dana.filter((r) => !r.posted_on.startsWith("2026-10"));
    expect(irregularIncome(incomeGroups(gap, today), today, "2026-08-20")).toEqual({ averageMonthlyCents: 88_333, lowestMonthlyCents: 0, months: 3, suggestedMonthlyCents: 124_000 });
    // November only: $1,410 ÷ 3 = $470, and no prefill.
    const once = dana.filter((r) => !r.posted_on.startsWith("2026-10") && !r.posted_on.startsWith("2026-09"));
    expect(irregularIncome(incomeGroups(once, today), today, "2026-08-20")).toEqual({ averageMonthlyCents: 47_000, lowestMonthlyCents: 0, months: 3, suggestedMonthlyCents: null });
  });

  it("a lump sum is left out: a $2,500 aid refund is not $833 a month", () => {
    // $2,500 on Sep 3, over 3 × the median of the other months' payouts
    // ($370: 220, 300, 370, 390, 440, 510 and 160 → 160, 220, 300, 370, 390, 440, 510).
    const aid = [...dana, row("2026-09-03", -250_000, "Boston University", { description: "BU STUDENT AID REFUND" })];
    expect(irregularIncome(incomeGroups(aid, today), today, "2026-08-20")).toEqual({ averageMonthlyCents: 121_000, lowestMonthlyCents: 98_000, months: 3, suggestedMonthlyCents: 98_000 });
    // $1,000 is not a lump next to $1,200 months of family money: under 3 × $1,200.
    const family = (date: string, cents: number) => row(date, -cents, null, { category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_ACCOUNT_TRANSFER", description: "ZELLE FROM JANE DOE" });
    const steady = [dana[0], family("2026-09-02", 120_000), family("2026-10-02", 120_000), family("2026-11-02", 100_000)];
    expect(irregularIncome(incomeGroups(steady, today), today, "2026-08-20")?.averageMonthlyCents).toBe(113_333);
  });

  it("answered with the prefilled $980: a pace from $980, spread over the month, no paycheck expected", () => {
    const read = incomeFromTransactions(dana, today);
    const answered = answeredIncome(dana, today, read, answers(98_000));
    // Rent $500 on the 1st (paid). Pace (980 − 500) ÷ 31 days in December = 1,548.4 → $15.48 a day.
    const result = plan({
      today, accounts: [{ kind: "cash", counted: true, balanceCents: 120_000 }], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 50_000, dueDay: 1 }],
      income: answered.income, leastMonthlyCents: answered.questions!.leastMonthlyCents, payments: [{ postedOn: "2026-12-01", amountCents: 50_000, category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_RENT" }],
    });
    expect(result).toMatchObject({ incomeFound: true, incomeStatus: "found", streams: [], leastMonthlyCents: 98_000, incomeMonthlyCents: 98_000, paceDailyCents: 1_548 });
    expect(Math.floor((98_000 - 50_000) / daysPerMonthOn(today))).toBe(1_548);
    // The look-ahead counts no pay: 35 days from Dec 7 (Jan 10), with Jan 1's
    // rent in it: (1,200 − 500) ÷ 35 = $20.00 a day, over the pace. The pace
    // at $15.48 a day for 35 days is $541.94, and $700 covers it: no cushion.
    expect(result).toMatchObject({ windowEnd: "2027-01-10", windowDays: 35, safetyDailyCents: 2_000, dailyCents: 1_548, limitedBy: "pace", cushion: null });
    expect(planHeadline(result)).toBe("From your pay");
    // Ben's line for the answer; 70,000 − 54,193.5 (48,000 ÷ 31 × 35) = $158 is cash beyond the pace.
    expect(planNotes(result)).toEqual(["If you make more, it’s extra.", "Your extra $158 stays as a cushion, not spending money"]);
  });

  it("answered $500: a pace from $500", () => {
    // No bills: 50,000 ÷ 31 = 1,612.9 → $16.12 a day.
    const result = plan({ today, accounts: [{ kind: "cash", counted: true, balanceCents: 100_000 }], leastMonthlyCents: 50_000 });
    expect(result).toMatchObject({ leastMonthlyCents: 50_000, paceDailyCents: 1_612, dailyCents: 1_612 });
  });

  it("only cash already in counts: low cash is the number, and the line says so", () => {
    // $980 a month, $150 in the bank, no bills: (15,000 ÷ 35) = $4.28 a day.
    const result = plan({ today, accounts: [{ kind: "cash", counted: true, balanceCents: 15_000 }], leastMonthlyCents: 98_000 });
    expect(result).toMatchObject({ limitedBy: "safety", dailyCents: 428, protecting: { kind: "on_hand" } });
    expect(planHeadline(result)).toBe("Counting only money you have now");
  });

  it("a paycheck on a schedule wins: the answer is never added to it", () => {
    const job = { name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly" as const, nextDate: "2026-12-11" };
    expect(plan({ today, income: [job], leastMonthlyCents: 98_000 })).toMatchObject({ leastMonthlyCents: null, incomeMonthlyCents: 100_000 });
  });

  // Audit, Dec 8 (probe3): payouts Aug 5 to Nov 30 (September $1,060,
  // October $980, November $1,250), then the student stops driving. Before,
  // the $980 answer counted forever: $442.85 a day on Mar 30 from $15,500.
  it("the answer counts only while money with no schedule still comes in, at most its average now", () => {
    const rows: RecurringTransaction[] = [];
    for (let date = "2026-08-01"; date <= "2027-03-31"; date = addDays(date, 1)) rows.push(row(date, 600, "Cafe", { category: "FOOD_AND_DRINK", category_detailed: "FOOD_AND_DRINK_COFFEE" }));
    const payouts: [string, number][] = [["2026-08-05", 30_000], ["2026-08-19", 40_000], ["2026-09-03", 30_000], ["2026-09-14", 41_000], ["2026-09-26", 35_000], ["2026-10-02", 22_000], ["2026-10-15", 39_000], ["2026-10-27", 37_000], ["2026-11-04", 51_000], ["2026-11-19", 44_000], ["2026-11-30", 30_000]];
    for (const [date, cents] of payouts) rows.push(dash(date, cents));
    const counted = (date: string) => {
      const recent = rows.filter((r) => r.posted_on <= date && r.posted_on >= addDays(date, -124));
      return answeredIncome(recent, date, incomeFromTransactions(recent, date), answers(98_000));
    };
    // Dec 7: (1,060 + 980 + 1,250) ÷ 3 = $1,096.67 on average, over $980: $980 counts.
    expect(counted("2026-12-07")).toMatchObject({ leastCountedCents: 98_000, questions: { leastMonthlyCents: 98_000, irregular: { averageMonthlyCents: 109_666 } } });
    // Jan 15: (980 + 1,250 + 0) ÷ 3 = $743.33, under $980: the average counts.
    expect(counted("2027-01-15")).toMatchObject({ leastCountedCents: 74_333, questions: { leastMonthlyCents: 98_000 } });
    // Mar 30: nothing since November: no money in with no schedule, nothing counts.
    const march = counted("2027-03-30");
    expect(march).toMatchObject({ leastCountedCents: null, questions: { irregular: null, leastMonthlyCents: 98_000 } });
    const result = plan({ today: "2027-03-30", accounts: [{ kind: "cash", counted: true, balanceCents: 1_550_000 }], leastMonthlyCents: march.leastCountedCents });
    expect(result).toMatchObject({ dailyCents: 0, limitedBy: "no_income" });
    expect(planHeadline(result)).toBe("We couldn’t find your paycheck");
  });

  it("no answer: $0 and \"We couldn't find your paycheck\", as before", () => {
    const result = plan({ today, accounts: [{ kind: "cash", counted: true, balanceCents: 100_000 }], leastMonthlyCents: null });
    expect(result).toMatchObject({ dailyCents: 0, limitedBy: "no_income", incomeStatus: "not_found" });
    expect(planHeadline(result)).toBe("We couldn’t find your paycheck");
  });
});

// Sam started at the campus cafe: $480 on Nov 20 and $500 on Dec 4, "CAMPUS
// CAFE PAYROLL". The detector needs 3 paychecks, so it finds nothing yet.
describe("Is this your paycheck? after 2 paychecks", () => {
  const today = "2026-12-07";
  const cafe = (date: string, cents: number, overrides: Partial<RecurringTransaction> = {}) => row(date, -cents, "Campus Cafe", { description: "CAMPUS CAFE PAYROLL", ...overrides });
  const old = row("2026-08-20", 450, "Cafe", { category: "FOOD_AND_DRINK", category_detailed: "FOOD_AND_DRINK_COFFEE" });
  const sam = [old, cafe("2026-11-20", 48_000), cafe("2026-12-04", 50_000)];
  const groups = incomeGroups(sam, today);
  const key = groups.find((group) => group.name === "Campus Cafe")!.key!;

  it("asks with the payer, the smaller paycheck and how often", () => {
    expect(incomeFromTransactions(sam, today).income).toEqual([]);
    expect(paycheckQuestion(groups, new Set(), new Map(), today)).toEqual({ kind: "confirm", key, name: "Campus Cafe", amountCents: 48_000, cadence: "biweekly", cue: "bank_line" });
  });

  it("asks only with a payroll cue, on a plausible schedule, about a named payer who is not family", () => {
    const noCue = [old, cafe("2026-11-20", 48_000, { description: "CAMPUS CAFE" }), cafe("2026-12-04", 50_000, { description: "CAMPUS CAFE" })];
    expect(paycheckQuestion(incomeGroups(noCue, today), new Set(), new Map(), today)).toBeNull();
    // Nine days apart is no schedule.
    const odd = [old, cafe("2026-11-25", 48_000), cafe("2026-12-04", 50_000)];
    expect(paycheckQuestion(incomeGroups(odd, today), new Set(), new Map(), today)).toBeNull();
    // A refund-size deposit next to a paycheck is not a pair.
    const small = [old, cafe("2026-11-20", 9_000), cafe("2026-12-04", 50_000)];
    expect(paycheckQuestion(incomeGroups(small, today), new Set(), new Map(), today)).toBeNull();
    // Family money is never asked about.
    const mom = [old, row("2026-11-20", -20_000, null, { category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_ACCOUNT_TRANSFER", description: "ZELLE FROM JANE DOE PAYROLL" }), row("2026-12-04", -20_000, null, { category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_ACCOUNT_TRANSFER", description: "ZELLE FROM JANE DOE PAYROLL" })];
    expect(paycheckQuestion(incomeGroups(mom, today), new Set(), new Map(), today)).toBeNull();
    // Stale: the next payday (Nov 20) is more than 5 days past.
    const stale = [old, cafe("2026-10-23", 48_000), cafe("2026-11-06", 50_000)];
    expect(paycheckQuestion(incomeGroups(stale, today), new Set(), new Map(), today)).toBeNull();
    // Already a stream the detector found: nothing to ask.
    expect(paycheckQuestion(groups, new Set([key]), new Map(), today)).toBeNull();
  });

  it("the schedule two paychecks fit", () => {
    expect(pairSchedule("2026-11-27", "2026-12-04")).toEqual({ cadence: "weekly" });
    expect(pairSchedule("2026-11-20", "2026-12-04")).toEqual({ cadence: "biweekly" });
    expect(pairSchedule("2026-11-15", "2026-11-30")).toEqual({ cadence: "semimonthly", paydayDays: [15, "last"] });
    expect(pairSchedule("2026-11-01", "2026-11-15")).toEqual({ cadence: "semimonthly", paydayDays: [1, 15] });
    expect(pairSchedule("2026-11-05", "2026-12-05")).toEqual({ cadence: "monthly", paydayDay: 5 });
    expect(pairSchedule("2026-11-05", "2026-11-25")).toBeNull();
  });

  it("Yes counts it from its next payday, at the smaller paycheck: $960 a month", () => {
    const streams = probableStreams(groups, new Set(), new Map([[key, "yes"]]), today);
    expect(streams).toEqual([{ key, name: "Campus Cafe", familySupport: false, amountCents: 48_000, typicalCents: 48_000, cadence: "biweekly", nextDate: "2026-12-18" }]);
    const read = incomeFromTransactions(sam, today);
    const answered = answeredIncome(sam, today, read, answers(null, [[key, "yes"]]));
    // 2 × $480 = $960 a month; 96,000 ÷ 31 = 3,096.8 → $30.96 a day.
    const result = plan({ today, accounts: [{ kind: "cash", counted: true, balanceCents: 200_000 }], income: answered.income });
    expect(result).toMatchObject({ incomeMonthlyCents: 96_000, paceDailyCents: 3_096, streams: [{ name: "Campus Cafe", nextPayday: "2026-12-18" }] });
    // Answered: never asked again.
    expect(answered.questions?.paycheckQuestion).toBeNull();
  });

  it("No never counts it and never asks again, even once the detector finds the schedule", () => {
    const read = incomeFromTransactions(sam, today);
    const no = answeredIncome(sam, today, read, answers(null, [[key, "no"]]));
    expect(no.income).toEqual([]);
    expect(no.questions?.paycheckQuestion).toBeNull();
    // Three paychecks later the detector finds it; it is still left out.
    const later = [...sam, cafe("2026-12-18", 50_000), cafe("2027-01-01", 50_000)];
    const laterRead = incomeFromTransactions(later, "2027-01-02");
    expect(laterRead.income.map((stream) => stream.key)).toEqual([key]);
    expect(answeredIncome(later, "2027-01-02", laterRead, answers(null, [[key, "no"]])).income).toEqual([]);
    // Said Yes: once the detector finds it, its own stream is counted, once.
    const yes = answeredIncome(later, "2027-01-02", laterRead, answers(null, [[key, "yes"]]));
    expect(yes.income).toHaveLength(1);
    expect(yes.income[0]).toMatchObject({ key, cadence: "biweekly" });
  });

  it("a payer said No to is not irregular income either", () => {
    const read = incomeFromTransactions(sam, today);
    expect(answeredIncome(sam, today, read, answers(null, [[key, "no"]])).questions?.irregular).toBeNull();
  });

  it("with the answers not readable (the migration not applied): the reading as before, nothing asked", () => {
    const read = incomeFromTransactions(sam, today);
    expect(answeredIncome(sam, today, read, null)).toEqual({ income: [], rejected: new Set(), questions: null, leastCountedCents: null, answered: [], askedAccountId: null });
  });
});

// Riley's first paycheck from a new job landed Dec 4, "ACME DIR DEP".
describe("New job? How often are you paid? after 1 paycheck", () => {
  const today = "2026-12-07";
  const old = row("2026-08-20", 450, "Cafe", { category: "FOOD_AND_DRINK", category_detailed: "FOOD_AND_DRINK_COFFEE" });
  const riley = [old, row("2026-12-04", -61_000, "Acme", { description: "ACME DIR DEP", category_detailed: "INCOME_WAGES" })];
  const groups = incomeGroups(riley, today);
  const key = groups[groups.length - 1].key!;

  it("asks about a first paycheck with a payroll cue from the last 14 days", () => {
    expect(paycheckQuestion(groups, new Set(), new Map(), today)).toEqual({ kind: "frequency", key, name: "Acme", amountCents: 61_000, date: "2026-12-04", cue: "both" });
    expect(paycheckQuestion(groups, new Set(), new Map(), "2026-12-19")).toBeNull();
  });

  it("an answer counts it from the next expected payday", () => {
    const stream = (answer: PaycheckAnswer) => probableStreams(groups, new Set(), new Map([[key, answer]]), today)[0];
    expect(stream("biweekly")).toMatchObject({ cadence: "biweekly", nextDate: "2026-12-18", amountCents: 61_000 });
    expect(stream("weekly")).toMatchObject({ cadence: "weekly", nextDate: "2026-12-11" });
    expect(stream("monthly")).toMatchObject({ cadence: "monthly", paydayDay: 4, nextDate: "2027-01-04" });
    // Twice a month from the 4th: the 4th and the 19th, so pay is never expected sooner than it comes.
    expect(stream("semimonthly")).toMatchObject({ cadence: "semimonthly", paydayDays: [4, 19], nextDate: "2026-12-19" });
    // Not sure: counted as monthly, the fewest paychecks a month.
    expect(stream("not_sure")).toMatchObject({ cadence: "monthly", nextDate: "2027-01-04" });
    expect(probableStreams(groups, new Set(), new Map([[key, "no"]]), today)).toEqual([]);
  });

  // Audit, Dec 8 (probe10): "Every week" was the answer, but the second
  // paycheck came two weeks after the first. Before: weekly at $500, 4 a
  // month ($2,000 for $1,000 of pay), then not counted at all from Dec 31
  // (Dec 25 expected, more than 5 days past).
  it("once two paychecks fit a schedule, it wins over the one the student picked", () => {
    const pay = (date: string) => row(date, -50_000, "Campus Cafe", { category_detailed: "INCOME_WAGES", description: "CAMPUS CAFE PAYROLL" });
    const counted = (seen: string[], on: string) => {
      const found = incomeGroups(seen.map(pay), on);
      return probableStreams(found, new Set(), new Map([[found[0].key!, "weekly" as const]]), on);
    };
    // One paycheck: the answer is all there is, and it is not seen yet:
    // the look-ahead expects none of its paydays (Dec 8).
    expect(counted(["2026-12-04"], "2026-12-05")).toMatchObject([{ cadence: "weekly", nextDate: "2026-12-11", unconfirmed: true }]);
    expect(counted(["2026-12-04", "2026-12-18"], "2026-12-19")[0].unconfirmed).toBeUndefined();
    // Two weeks apart: every two weeks, next Jan 1, still counted on Dec 31.
    expect(counted(["2026-12-04", "2026-12-18"], "2026-12-19")).toMatchObject([{ cadence: "biweekly", nextDate: "2027-01-01", amountCents: 50_000 }]);
    expect(counted(["2026-12-04", "2026-12-18"], "2026-12-31")).toMatchObject([{ cadence: "biweekly", nextDate: "2027-01-01" }]);
  });

  it("a payday more than 5 days past with no pay: not counted (the job may have ended)", () => {
    expect(probableStreams(groups, new Set(), new Map([[key, "weekly"]]), "2026-12-17")).toEqual([]);
    expect(probableStreams(groups, new Set(), new Map([[key, "weekly"]]), "2026-12-16")).toHaveLength(1);
  });
});
