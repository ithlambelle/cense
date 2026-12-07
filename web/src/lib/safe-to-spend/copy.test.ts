// Created with Claude Code (2026-12-04). The line under the number never
// contradicts it (review of #191: "$0 a day" over "From your pay").
import { describe, expect, it } from "vitest";

import { foundBillsLine, monthSpendingLine, PLAN_COPY, planHeadline, planNotes, rolloverLine, spendingMoneyLine } from "./copy";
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
    // 9,867 − 9,500 = 367¢: under $5, no line.
    expect(rolloverLine(job4(9_500))).toBeNull();
    // Spending not read: no rollover, no line.
    expect(rolloverLine(plan({ accounts: [cash(500_000)], income: [job("2026-12-11")] }))).toBeNull();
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
