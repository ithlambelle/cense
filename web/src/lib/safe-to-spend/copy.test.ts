// Created with Claude Code (2026-12-04). The line under the number never
// contradicts it (review of #191: "$0 a day" over "From your pay").
import { describe, expect, it } from "vitest";

import { cushionExplainer, cushionLine, foundBillsLine, monthSpendingLine, PLAN_COPY, planHeadline, planNotes, readyDate, rolloverLine, spendingMoneyLine } from "./copy";
import { planSafeToSpend, type IncomeStream, type PlanInput } from "./plan";

const job = (nextDate: string): IncomeStream => ({ name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate });
const plan = (input: Partial<PlanInput>) =>
  planSafeToSpend({ today: "2026-12-04", accounts: [], bills: [], savingsMonthlyCents: 0, income: [], spentThisMonthCents: null, ...input });
const cash = (balanceCents: number) => ({ kind: "cash" as const, counted: true, balanceCents });

describe("planHeadline", () => {
  it("says the balance is below $0", () => {
    expect(planHeadline(plan({ accounts: [cash(-2_000)], income: [job("2026-12-11")] }))).toBe("Your balance is below $0");
    expect(planHeadline(plan({ accounts: [cash(-2_000)] }))).toBe("Your balance is below $0");
  });
  it("names the savings goal when it is what holds the number down", () => {
    // Pace (100,000 − 5,000) ÷ 30.4 = 3,125¢; $320 over 10 days is 3,200¢ before the goal, 3,035¢ after.
    expect(planHeadline(plan({ accounts: [cash(32_000)], savingsMonthlyCents: 5_000, income: [job("2026-12-14")] }))).toBe("Keeping $50 for your savings goal");
  });
  it("names a short gap to payday as that, never the savings goal", () => {
    expect(planHeadline(plan({ accounts: [cash(2_000)], savingsMonthlyCents: 5_000, income: [job("2026-12-14")] }))).toBe("Making your cash last until money comes in on Dec 14");
  });
  it("says when bills and savings are more than pay", () => {
    const result = plan({ accounts: [cash(500_000)], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 120_000, dueDay: 1 }], income: [job("2026-12-11")] });
    expect(result.dailyCents).toBe(0);
    expect(planHeadline(result)).toBe("Bills and savings are more than your pay");
  });
  it("tells income unknown from no income", () => {
    expect(planHeadline(plan({ accounts: [cash(90_000)], incomeRead: "failed" }))).toBe("We couldn’t read your latest pay");
    expect(planHeadline(plan({ accounts: [cash(90_000)], incomeRead: "too_new" }))).toBe("Still reading your pay");
    expect(planHeadline(plan({ accounts: [cash(90_000)] }))).toBe("We couldn’t find your paycheck");
  });
  it("is From your pay on the pace", () => {
    expect(planHeadline(plan({ accounts: [cash(90_000)], income: [job("2026-12-11")] }))).toBe("From your pay");
  });
});

describe("planNotes", () => {
  it("an overdrawn student with no income gets the income line as a note", () => {
    expect(planNotes(plan({ accounts: [cash(-2_000)] }))).toEqual(["We couldn’t find your paycheck"]);
  });
});

// Audit of Dec 6, finding 9: the words under a $0 must say why it is $0.
describe("a $0 pace, an overdraft, and found bills by name", () => {
  const twice = (monthlyCents: number) => [{ bill: "rent" as const, coveredBy: "me" as const, monthlyCents, dueDay: 1 }];
  it("20¢ left a month is a $0 pace: bills and savings are more than pay, with no extra-cash note", () => {
    // $500 every two weeks = $1,000; rent $999.80 leaves 20¢, 0.66¢ a day: $0.
    const result = plan({ accounts: [cash(500_000)], bills: twice(99_980), income: [job("2026-12-11")] });
    expect(result).toMatchObject({ leftMonthlyCents: 20, paceDailyCents: 0, dailyCents: 0, limitedBy: "pace" });
    // Before: "From your pay" and "Your extra $4,999 stays as a cushion".
    expect(planHeadline(result)).toBe("Bills and savings are more than your pay");
    expect(planNotes(result)).toEqual(["Counted based on a low recent paycheck, so you’re rarely short. Extra pay is a bonus."]);
  });
  it("overdrawn with bills over pay says both", () => {
    // −$200 cash; rent $3,000 against $1,000 pay. Before: only "Bills and savings are more than your pay".
    const result = plan({ accounts: [cash(-20_000)], bills: twice(300_000), income: [job("2026-12-11")] });
    expect(planHeadline(result)).toBe("Your balance is below $0");
    expect(planNotes(result)[0]).toBe("Bills and savings are more than your pay");
  });
  it("two found bills with one name are named once", () => {
    const bill = (amountCents: number, nextDate: string) => ({ name: "Recurring payment", amountCents, nextDate, categoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" });
    const result = plan({ accounts: [cash(500_000)], income: [job("2026-12-11")], foundBills: [bill(5_000, "2026-12-10"), bill(8_000, "2026-12-20")] });
    expect(foundBillsLine(result)).toBe("Recurring payment");
    const spotify = { name: "Spotify", amountCents: 1_200, nextDate: "2026-12-14", categoryDetailed: "ENTERTAINMENT_MUSIC_AND_AUDIO" };
    expect(foundBillsLine(plan({ accounts: [cash(500_000)], income: [job("2026-12-11")], foundBills: [bill(5_000, "2026-12-10"), spotify, bill(8_000, "2026-12-20")] }))).toBe("Recurring payment and Spotify");
  });
});

// Ben, Dec 7: "$X over pace this month" became one line that says what the
// rollover did. Job: $500 every two weeks, $1,000 a month, pace 3,289¢
// (100,000 ÷ 30.4 = 3,289.47); Dec 4 had 3 days before it: 9,867¢ of pace.
describe("rolloverLine", () => {
  const job4 = (spentThisMonthCents: number) => plan({ accounts: [cash(500_000)], income: [job("2026-12-11")], spentThisMonthCents });
  it("says money not spent is included, or overspending lowered it, from $5", () => {
    // 9,867 − 0 = 9,867¢ not spent: $98.
    expect(rolloverLine(job4(0))).toBe("Includes $98 you didn’t spend this month");
    // 9,867 − 30,000 = −20,133¢: $201 over.
    expect(rolloverLine(job4(30_000))).toBe("Lowered by $201 you spent over pace this month");
    expect(planNotes(job4(30_000))).toContain("Lowered by $201 you spent over pace this month");
    // Still $25.69 a day ((101,959 − 30,000) ÷ 28), 78% of the pace: the headline stays "From your pay".
    expect(planHeadline(job4(30_000))).toBe("From your pay");
    // 9,867 − 9,500 = 367¢: under $5, no line.
    expect(rolloverLine(job4(9_500))).toBeNull();
    // Spending not read: no rollover, no line.
    expect(rolloverLine(plan({ accounts: [cash(500_000)], income: [job("2026-12-11")] }))).toBeNull();
  });
});

// Audit, Dec 8 (simA: 41,604 days, 3,719 at $0): a $0 from overspending
// earlier this month said "From your pay". Ben, Dec 8: students will not know
// what "pace" is, so Home never says why the number went down; a $0 says the
// month's spending money is used up, and the reason is a note under How it
// adds up for a student who looks.
describe("overspending earlier this month", () => {
  const job4 = (spentThisMonthCents: number) => plan({ accounts: [cash(500_000)], income: [job("2026-12-11")], spentThisMonthCents });
  it("a lower number: no reason on Home, the reason under How it adds up; a $0: used up", () => {
    // $600 spent by Dec 4: 9,867 − 60,000 = −50,133¢; (101,959 − 60,000) ÷ 28
    // = 1,498.5 → $14.98, under 75% of $32.89 ($24.67).
    const over = job4(60_000);
    expect(over.dailyCents).toBe(1_498);
    expect(planHeadline(over)).toBe("From your pay");
    expect(planNotes(over)).toContain("Lowered by $501 you spent over pace this month");
    // $1,100 spent: more than the month's $1,019.59, so $0.
    const zero = job4(110_000);
    expect(zero.dailyCents).toBe(0);
    expect(planHeadline(zero)).toBe("This month’s spending money is used up");
    expect(planNotes(zero)).toContain("Lowered by $1,001 you spent over pace this month");
  });
  it("$0 because the pay found on the 1st did not cover the bills: says so, never From your pay", () => {
    // Pay found as of Dec 1: $250 a month, rent $300: this month's pace $0.
    // Today a $500 paycheck is found every two weeks (today's pace 2,302¢), counted from the 1st.
    const mom: IncomeStream = { name: "Job", familySupport: false, amountCents: 25_000, cadence: "monthly", nextDate: "2027-01-01" };
    const result = plan({ accounts: [cash(500_000)], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 30_000, dueDay: 2 }], income: [{ ...job("2026-12-11"), countedFrom: "2026-11-20" }], monthIncome: [mom], spentThisMonthCents: 0 });
    expect(result).toMatchObject({ dailyCents: 0, rollover: { paceDailyCents: 0 } });
    expect(planHeadline(result)).toBe("Bills and savings are more than your pay");
  });

  it("on the month's last day, and under a dollar over: no line anywhere", () => {
    // Dec 31: 3,289 × 30 = 98,670¢ of pace before today; $987 spent is 30¢
    // over: (101,959 − 98,700) ÷ 1 = $32.59, the pace or more: From your pay.
    expect(planHeadline(plan({ today: "2026-12-31", accounts: [cash(500_000)], income: [job("2027-01-08")], spentThisMonthCents: 98_700 }))).toBe("From your pay");
    // A $1.00 pace ((100,000 − 96,960) ÷ 30.4): 30 × 100 = 3,000¢ before
    // Dec 31 and $30.50 spent leaves (3,100 − 3,050) ÷ 1 = 50¢, half the pace.
    const small = plan({ today: "2026-12-31", accounts: [cash(500_000)], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 96_960, dueDay: 1 }], income: [job("2027-01-08")], spentThisMonthCents: 3_050 });
    expect(small).toMatchObject({ paceDailyCents: 100, dailyCents: 50 });
    // Under $5 over is under the note's floor (ROLLOVER_NOTE_MIN_CENTS).
    expect(planHeadline(small)).toBe("From your pay");
    expect(planNotes(small).some((note) => note.startsWith("Lowered by"))).toBe(false);
  });
});

// Audit, Dec 8 (probe6): lines that were not true for a student with no payday.
describe("no set payday", () => {
  it("$0 answered with nothing to pay: says that, not \"more than your pay\"", () => {
    const result = plan({ today: "2027-01-15", accounts: [cash(80_000)], leastMonthlyCents: 0 });
    expect(result.dailyCents).toBe(0);
    expect(planHeadline(result)).toBe("The least you’re sure of is $0");
    // With rent, bills are more than $0 of pay: as before.
    expect(planHeadline(plan({ today: "2027-01-15", accounts: [cash(80_000)], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 50_000, dueDay: 1 }], leastMonthlyCents: 0 }))).toBe("Bills and savings are more than your pay");
  });
  it("the bill cushion never says payday", () => {
    // $980 a month, $150 in the bank, no bills: 35 × 3,223 − 15,000 short.
    const result = plan({ today: "2027-01-15", accounts: [cash(15_000)], leastMonthlyCents: 98_000 });
    expect(cushionLine(result)).toMatch(/^Building a \$\d+ bill cushion by \w+ \d+, so bills are paid on time$/);
    expect(cushionExplainer(result)!.join(" ")).not.toMatch(/payday|paycheck/);
  });
});

// Ben, Dec 7: the counted-pay note, word for word.
describe("approved wording", () => {
  it("the counted-pay note", () => {
    expect(PLAN_COPY.lowPay).toBe("Counted based on a low recent paycheck, so you’re rarely short. Extra pay is a bonus.");
  });
});

// Dec 7 (step 8): the month's pace was set on the 1st. When today's pace has
// moved since, the Spending money row says whose pace it is.
describe("spendingMoneyLine", () => {
  it("names the 1st only when the month's pace differs from today's", () => {
    expect(spendingMoneyLine(986, 31)).toBe("$9.86 a day × 31 days");
    expect(spendingMoneyLine(986, 31, "2026-12-01", 986)).toBe("$9.86 a day × 31 days");
    expect(spendingMoneyLine(986, 31, "2026-12-01", 328)).toBe("$9.86 a day × 31 days, your pace on Dec 1");
  });

  it("names the day new pay raised the pace, and what the days before had (Dec 8)", () => {
    const month = { paceDailyCents: 3_125, paceSetOn: "2026-12-01", daysInMonth: 31, paceFrom: "2026-12-18" };
    // 3,125 × 14 = 43,750 from Dec 18; nothing before.
    expect(monthSpendingLine({ ...month, monthSpendingCents: 43_750 }, 3_125)).toBe("$31.25 a day × 14 days from Dec 18");
    // $9.86 a day on Dec 1 to 17: 17 × 986 = 16,762 → $167 (rounded down, as every rollover line).
    expect(monthSpendingLine({ ...month, monthSpendingCents: 43_750 + 16_762 }, 3_125)).toBe("$31.25 a day × 14 days from Dec 18, $167 before");
    expect(monthSpendingLine({ ...month, paceFrom: null, monthSpendingCents: 96_875 }, 3_125)).toBe("$31.25 a day × 31 days");
  });
});

describe("readyDate", () => {
  it("names the year only when the day is most of a year away, so it never reads as past", () => {
    expect(readyDate("2027-01-16", "2026-12-07")).toBe("Jan 16");
    expect(readyDate("2027-10-01", "2026-12-07")).toBe("Oct 1");
    expect(readyDate("2027-12-03", "2026-12-07")).toBe("Dec 3, 2027");
  });
});

describe("a paycheck question on the same screen", () => {
  it("says to answer below instead of \"couldn't find\", which would contradict the card", () => {
    const p = plan({ accounts: [cash(90_000)] });
    expect(planHeadline(p, true)).toBe("Answer below to count your pay");
    expect(planHeadline(p)).toBe("We couldn’t find your paycheck");
    expect(planNotes(plan({ accounts: [cash(-2_000)] }), true)).toEqual(["Answer below to count your pay"]);
  });
});
