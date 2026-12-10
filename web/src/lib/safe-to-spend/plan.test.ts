// Created with Claude Code (2026-12-04). Safe to spend v2's planner, checked
// by hand. Every expected number has its arithmetic beside it. Shorthand:
// "s" is the savings goal taken a day (monthly ÷ the month's days), and a look-ahead
// bound on day k is (cash − cards + money in − bills so far − k × s) ÷ k,
// with today as day 1. The safe number is the smallest bound; the number is
// the smaller of that and the pace, rounded down to the cent.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { detectRecurringTransactions, type RecurringTransaction } from "@/lib/budget/recurring";
import { addDays, datesOnDay } from "@/lib/reminders/schedule";

import type { BillAnswer } from "./compute";
import { planHeadline, planNotes } from "./copy";
import {
  CUSHION_MAX_SHARE,
  daysPerMonthOn,
  incomeStreams,
  LOOKAHEAD_DAYS,
  PAYCHECKS_PER_MONTH,
  paydaysBetween,
  payInDates,
  planSafeToSpend,
  spentThisMonth,
  PAYCHECK_AMOUNT,
  foundBillsFrom,
  uncoveredFoundBills,
  type FoundBill,
  withPendingPaychecks,
  type IncomeStream,
  type MonthTransaction,
  type Payday,
  type Payment,
  type PlanInput,
} from "./plan";

const cash = (balanceCents: number) => ({ kind: "cash" as const, counted: true, balanceCents });
const due = (bill: BillAnswer["bill"], monthlyCents: number, dueDay: number | null): BillAnswer => ({ bill, coveredBy: "me", monthlyCents, dueDay });
const plan = (input: Partial<PlanInput> & Pick<PlanInput, "today">) =>
  planSafeToSpend({ accounts: [], bills: [], savingsMonthlyCents: 0, income: [], spentThisMonthCents: null, ...input });

it("keeps the open constants where Ben can change them", () => {
  // A month's money is spread over its own days (Dec 9; was 30.4).
  expect(["2026-11-05", "2026-12-09", "2027-02-01", "2028-02-29"].map(daysPerMonthOn)).toEqual([30, 31, 28, 29]);
  expect(LOOKAHEAD_DAYS).toBe(35);
});

// Maya: $500 every other Friday (Dec 11, Dec 25, Jan 8 ...), rent $500 on the
// 1st, phone $40 on the 15th, saves $50 a month.
// Income = 2 × $500 = $1,000 a month. Left = 1,000 − 540 − 50 = $410.
// Pace = 41,000¢ ÷ 31 (December's days, Dec 9; was 30.4) = 1,322.58¢ → $13.22
// a day. s = 5,000 ÷ 31 = 161.29¢.
describe("Maya, paid every two weeks", () => {
  const job = (nextDate: string): IncomeStream => ({ name: "Campus cafe", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate });
  const maya = (today: string, checking: number, nextDate: string) =>
    plan({ today, accounts: [cash(checking)], bills: [due("rent", 50_000, 1), due("phone", 4_000, 15)], savingsMonthlyCents: 5_000, income: [job(nextDate)] });

  it("Dec 4, $620 in checking: the pace, and the cash beyond the cushion shown, not spent", () => {
    const result = maya("2026-12-04", 62_000, "2026-12-11");
    expect(result).toMatchObject({
      incomeFound: true,
      incomeMonthlyCents: 100_000,
      billsMonthlyCents: 54_000,
      leftMonthlyCents: 41_000,
      paceDailyCents: 1_322,
      // Day 35 is Jan 7; the first payday on or after it is Fri Jan 8: 36 days.
      windowEnd: "2027-01-08",
      windowDays: 36,
      // Tightest day Jan 7 (day 35, the day before Jan 8's pay):
      // 620 + 500 + 500 − 40 − 500 = $1,080; (108,000 − 35 × 161.29) ÷ 35 = 2,924.4¢.
      safetyDailyCents: 2_924,
      dailyCents: 1_322,
      limitedBy: "pace",
      protecting: null,
      // Spending the pace in whole cents (1,322¢, Dec 8), the lowest balance
      // is Dec 10, before the first pay: 62,000 − 7 × (1,322 + 161.29) = 51,616.97¢.
      beyondCushionCents: 51_616,
      // Phone Dec 15 + rent Jan 1 = $540; savings 36 × 161.29 = 5,806.45 → 5,807¢.
      heldInWindowCents: 59_807,
    });
    expect(result.streams).toEqual([
      { name: "Campus cafe", familySupport: false, cadence: "biweekly", amountCents: 50_000, paychecksPerMonth: 2, monthlyCents: 100_000, nextPayday: "2026-12-11" },
    ]);
  });

  it("Dec 31, $560 after overspending: lowered to keep rent on Jan 1 covered", () => {
    const result = maya("2026-12-31", 56_000, "2027-01-08");
    // Day 35 is Feb 3; the first payday on or after it is Feb 5: 37 days.
    expect(result.windowEnd).toBe("2027-02-05");
    expect(result.windowDays).toBe(37);
    // The look-ahead sets aside at today's month's rate (December, 161.29¢ a
    // day) for all its days. Jan 7 (day 8, before Jan 8's pay):
    // (56,000 − 50,000 − 8 × 161.29) ÷ 8 = 588.7¢. Jan 1 (day 2): (6,000 −
    // 322.6) ÷ 2 = 2,838.7¢. Feb 4 (day 36): (6,000 + 50,000 − 4,000 + 50,000
    // − 50,000 − 36 × 161.29) ÷ 36 = 1,283.7¢. All above 588.7.
    expect(result).toMatchObject({
      safetyDailyCents: 588,
      dailyCents: 588,
      limitedBy: "safety",
      protecting: { kind: "bill", bill: "rent", amountCents: 50_000, date: "2027-01-01" },
      beyondCushionCents: null,
    });
  });

  it("Jan 8, payday posted, $560: back on the pace with a small cushion", () => {
    const result = maya("2027-01-08", 56_000, "2027-01-22");
    // Day 35 is Feb 11; the first payday on or after it is Feb 19: 43 days.
    expect(result.windowEnd).toBe("2027-02-19");
    // January has 31 days too: pace 1,322¢, s 161.29¢.
    // Feb 4 (day 28): (56,000 − 4,000 + 50,000 − 50,000 − 28 × 161.29) ÷ 28 = 1,695.9¢.
    expect(result.safetyDailyCents).toBe(1_695);
    expect(result.dailyCents).toBe(1_322);
    // Lowest balance at the pace, Feb 4: 52,000 − 28 × (1,322 + 161.29) = 10,467.9¢.
    expect(result.beyondCushionCents).toBe(10_467);
  });
});

// Ben, Dec 7: money not spent rolls over within the month, but only as far
// as the cash beyond what the bills need at the pace (the walk's slack); the
// look-ahead still caps the number. Maya as above: January's $410 is shared
// over its 31 days to the cent, so 41,000¢ of spending money, exactly what is
// left each month (Dec 9), and Jan 1 to 7 had floor(41,000 × 7 ÷ 31) =
// 9,258¢ of it. Jan 8 leaves 24 days, today included.
describe("Maya's money rolls over within the month", () => {
  const job = (nextDate: string): IncomeStream => ({ name: "Campus cafe", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate });
  const maya = (checking: number, spentThisMonthCents: number) =>
    plan({ today: "2027-01-08", accounts: [cash(checking)], bills: [due("rent", 50_000, 1), due("phone", 4_000, 15)], savingsMonthlyCents: 5_000, income: [job("2027-01-22")], spentThisMonthCents });

  it("$50 spent by Jan 8 (Jan 1 to 7 had $92.58): $42.58 not spent raises the days left", () => {
    // (41,000 − 5,000) ÷ 24 = 1,500¢. Slack at the pace is 10,467.9¢ (above),
    // more than the 4,258¢ not spent, so all of it rolls over.
    const result = maya(56_000, 5_000);
    expect(result).toMatchObject({ dailyCents: 1_500, limitedBy: "pace", rollover: { monthSpendingCents: 41_000, keptCents: 0, leftCents: 36_000, rolledCents: 4_258 } });
    expect(planHeadline(result)).toBe("From your pay");
    // 10,467.9 − 4,258 = 6,209.9¢ beyond: the rolled-over money is not extra.
    expect(result.beyondCushionCents).toBe(6_209);
  });

  it("nothing spent: all $92.58 rolls over, and the look-ahead caps the number", () => {
    // (41,000 − 0) ÷ 24 = 1,708.3¢, but spending that every day through Feb 4
    // is more than the cash allows: the look-ahead's 1,695¢ is the number,
    // and the cash lasts until Feb 5's pay (never "for your savings goal").
    const result = maya(56_000, 0);
    expect(result).toMatchObject({ dailyCents: 1_695, limitedBy: "safety", rollover: { keptCents: 0, dailyCents: 1_708, rolledCents: 9_258 }, protecting: { kind: "payday", date: "2027-02-05" } });
    expect(planHeadline(result)).toBe("Making your cash last until money comes in on Feb 5");
  });

  it("$20 less cash: money not spent beyond the slack is kept for bills, not rolled over", () => {
    // Slack 10,467.9 − 2,000 = 8,467.9¢; 9,258¢ not spent, so 9,258 − 8,467 =
    // 791¢ is kept: (41,000 − 0 − 791) ÷ 24 = 1,675.4¢. The look-ahead,
    // (54,000 − 4,000 − 28 × 161.29) ÷ 28 = 1,624.4¢, is lower. ($10 less no
    // longer shows it: its 9,467.9¢ slack covers all 9,258¢.)
    const result = maya(54_000, 0);
    expect(result).toMatchObject({ dailyCents: 1_624, limitedBy: "safety", rollover: { keptCents: 791, leftCents: 40_209, dailyCents: 1_675, rolledCents: 8_467 } });
  });

  it("spending nothing on Jan 8 raises Jan 9 and every day after", () => {
    // Jan 8 with $10 spent this month: (41,000 − 1,000) ÷ 24 = 1,666.7¢.
    // Jan 9, nothing more spent (cash down only by a day of the savings goal,
    // 161¢): (41,000 − 1,000) ÷ 23 = 1,739.1¢, so Jan 8's 1,666¢ went to the 23 days left.
    const jan8 = maya(56_000, 1_000);
    const jan9 = plan({ today: "2027-01-09", accounts: [cash(56_000 - 161)], bills: [due("rent", 50_000, 1), due("phone", 4_000, 15)], savingsMonthlyCents: 5_000, income: [job("2027-01-22")], spentThisMonthCents: 1_000 });
    expect(jan8.rollover?.dailyCents).toBe(1_666);
    expect(jan9.rollover?.dailyCents).toBe(1_739);
  });
});

// Ben, Dec 7: when cash alone will not carry the student through the
// look-ahead at the pace, build a bill cushion, at most half the pace a day,
// ready the day it fills at that rate (review of phase 1, Dec 7: a fixed month
// end made more cash lower the number). The shortfall is measured at the pace
// in whole cents and spread over the look-ahead's days (audit, Dec 8: over
// the days left in this month it was the whole shortfall on the month's last
// day, and more pay could lower the number). Casey: $1,000 on the 1st (next
// Dec 1), rent $700 on the 1st (Nov 1's paid), phone $40 on the 10th. Pace
// in November (1,000 − 740) ÷ 30 = 866.67¢ → 866¢ (÷ the month's own days,
// Dec 9; was 30.4); half is 433¢. The look-ahead runs to Jan 1, the first
// payday 35 days on.
describe("a bill cushion for a student short of cash", () => {
  const rentPaid = { postedOn: "2026-11-01", amountCents: 70_000, category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_RENT" };
  const casey = (today: string, checking: number, input: Partial<PlanInput> = {}) =>
    plan({
      today,
      accounts: [cash(checking)],
      bills: [due("rent", 70_000, 1), due("phone", 4_000, 10)],
      income: [{ name: "Job", familySupport: false, amountCents: 100_000, cadence: "monthly", paydayDay: 1, nextDate: "2026-12-01" }],
      payments: [rentPaid],
      ...input,
    });

  it("keeps Ben's rule where it can be tuned", () => {
    expect(CUSHION_MAX_SHARE).toBe(0.5);
  });

  it("Oct 31, $900 before rent: the shortfall over the look-ahead's 63 days, not October's one day left", () => {
    // Before rent is paid (payments: none yet). October has 31 days: pace
    // 26,000 ÷ 31 = 838.7 → 838¢. At the pace the cash is lowest Nov 30 (day
    // 31): 90,000 − 70,000 − 4,000 − 31 × 838 = −9,978¢ (Dec 31, day 62, is
    // −9,956¢): a $99.78 cushion. Oct 31 to Jan 1 is 63 days: 9,978 ÷ 63 =
    // 158.4 → 159¢ a day, ready Jan 1 (62.8 → 63 days). Before Dec 8,
    // the shortfall ÷ 1 day left in October was over half the pace, so the
    // number was halved on the 31st alone.
    // The number is the look-ahead: $160 left after Nov 1's rent and Nov 10's
    // phone must last to Nov 30 (31 days): 16,000 ÷ 31 = 516.1 → 516¢.
    const result = casey("2026-10-31", 90_000, { payments: [] });
    expect(result).toMatchObject({ dailyCents: 516, limitedBy: "safety", windowDays: 63, cushion: { neededCents: 9_978, dailyCents: 159, readyBy: "2027-01-01" } });
    expect(planHeadline(result)).toBe("Keeping $700 for rent on Nov 1");
    expect(planNotes(result)).toContain("Building a $99 bill cushion by Jan 1, so bills never wait on payday");
  });

  it("within a month, following the plan keeps the same amount and date; not spending shrinks the gap", () => {
    // Nov 11, $170, phone paid on the 10th: lowest at the pace Dec 31 (day
    // 51): 17,000 + 100,000 − 70,000 − 4,000 − 51 × 866 = −1,166¢. Nov 11 to
    // Jan 1 is 52 days: 1,166 ÷ 52 = 22.4 → 23¢, ready Dec 31 (50.7 → 51
    // days). 866 − 23 = 843¢; the look-ahead (17,000 ÷ 20 days to Nov 30 =
    // 850¢) is higher, so 843¢ is the number.
    const phonePaid = { postedOn: "2026-11-10", amountCents: 4_000, category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_TELEPHONE" };
    const payments = [rentPaid, phonePaid];
    expect(casey("2026-11-11", 17_000, { payments })).toMatchObject({ dailyCents: 843, limitedBy: "pace", cushion: { neededCents: 1_166, dailyCents: 23, readyBy: "2026-12-31" } });
    // Nov 12 after spending the $8.43: 1,166 − 23 → 1,143¢ ÷ 51 = 22.4 → 23¢,
    // by Dec 31: the same number and date, never one that moves.
    expect(casey("2026-11-12", 17_000 - 843, { payments })).toMatchObject({ dailyCents: 843, cushion: { neededCents: 1_143, dailyCents: 23, readyBy: "2026-12-31" } });
    // Nothing spent on Nov 11: 866¢ better, so 1,166 − 866 = 300¢ ÷ 51 = 5.9
    // → 6¢, and the number rises to 866 − 6 = 860¢.
    expect(casey("2026-11-12", 17_000, { payments })).toMatchObject({ dailyCents: 860, cushion: { neededCents: 300, dailyCents: 6, readyBy: "2026-12-31" } });
  });

  it("more cash: a smaller cushion, less a day, a higher number (Nov 10, $150 and $200)", () => {
    // $150: lowest at the pace Dec 31 (day 52): 15,000 − 4,000 + 100,000 −
    // 70,000 − 4,000 − 52 × 866 = −8,032¢. Nov 10 to Jan 1 is 53 days: 8,032
    // ÷ 53 = 151.5 → 152¢, ready Jan 1. The look-ahead is the number: $110
    // after the phone until Dec 1, 11,000 ÷ 21 = 523.8 → 523¢.
    expect(casey("2026-11-10", 15_000)).toMatchObject({ dailyCents: 523, limitedBy: "safety", cushion: { neededCents: 8_032, dailyCents: 152, readyBy: "2027-01-01" } });
    // $200: 3,032 ÷ 53 = 57.2 → 58¢; 16,000 ÷ 21 = 761.9 → 761¢.
    expect(casey("2026-11-10", 20_000)).toMatchObject({ dailyCents: 761, cushion: { neededCents: 3_032, dailyCents: 58, readyBy: "2027-01-01" } });
    // $50 on Nov 20: 5,000 + 100,000 − 74,000 − 42 × 866 = −5,372¢ ÷ 43 days
    // to Jan 1 = 124.9 → 125¢; 5,000 ÷ 11 = 454.5 → 454¢.
    expect(casey("2026-11-20", 5_000)).toMatchObject({ dailyCents: 454, cushion: { neededCents: 5_372, dailyCents: 125, readyBy: "2027-01-01" } });
  });

  it("with spending read, the cushion is a row of this month: $1.82 × 30 days", () => {
    // Nov 1, $195.72: 61 × 866 − (19,572 − 4,000 + 100,000 − 70,000 − 4,000)
    // = 11,254¢ short; 11,254 ÷ 62 days = 181.5 → 182¢. November's spending
    // money is exactly its $260; cushion 182 × 30 = 5,460¢; left 20,540 ÷ 30
    // = 684.7 → 684¢. The look-ahead, 15,572 ÷ 30 = 519.1 → 519¢, is the number.
    const result = casey("2026-11-01", 19_572, { spentThisMonthCents: 0 });
    expect(result.rollover).toMatchObject({ monthSpendingCents: 26_000, spentCents: 0, keptCents: 0, cushionCents: 5_460, leftCents: 20_540, dailyCents: 684 });
    expect(result).toMatchObject({ dailyCents: 519, limitedBy: "safety" });
  });

  it("Nov 2, $160 after rent: the look-ahead is lower, and the gap closes faster than the plan", () => {
    // Lowest at the pace Dec 31 (day 60): 16,000 − 4,000 + 100,000 − 70,000 −
    // 4,000 − 60 × 866 = −13,960¢. 13,960 ÷ 61 days to Jan 1 = 228.9 → 229¢,
    // ready Jan 1 (60.96 → 61 days). The look-ahead, Nov 30 (day 29):
    // (16,000 − 4,000) ÷ 29 = 413.8¢, is lower.
    const result = casey("2026-11-02", 16_000);
    expect(result).toMatchObject({ dailyCents: 413, limitedBy: "safety", cushion: { neededCents: 13_960, dailyCents: 229, readyBy: "2027-01-01" } });
    expect(planNotes(result)).toContain("Building a $139 bill cushion by Jan 1, so bills never wait on payday");
    // Nov 3 after spending nothing: 13,960 − 866 → 13,094¢ (13,507¢ after spending the $4.13).
    expect(casey("2026-11-03", 16_000).cushion?.neededCents).toBe(13_094);
    expect(casey("2026-11-03", 16_000 - 413).cushion?.neededCents).toBe(13_507);
  });

  it("past a year at half the pace: built at half the pace, with no date", () => {
    // $1,000 on the 28th, rent $990 on the 8th, $0: pace 1,000 ÷ 31 = 32.26
    // → 32¢, half is 16¢. Lowest at the pace Dec 27 (day 21): 0 − 99,000 −
    // 21 × 32 = −99,672¢, so $996.72, which would take 6,230 days.
    const result = plan({ today: "2026-12-07", accounts: [cash(0)], bills: [due("rent", 99_000, 8)], income: [{ name: "Job", familySupport: false, amountCents: 100_000, cadence: "monthly", paydayDay: 28, nextDate: "2026-12-28" }] });
    expect(result.cushion).toEqual({ neededCents: 99_672, dailyCents: 16, readyBy: null });
    expect(planNotes(result)).toContain("Building a $996 bill cushion, so bills never wait on payday");
  });

  // Audit, Dec 8 (simA, student 928): a $9.58 shortfall on Aug 30 was taken
  // over the 2 days left in August, $4.81 a day, then on Aug 31 over 1 day,
  // capped at half the pace, $8.22: the number fell from $16.44 to $11.63 and
  // $8.22 with nothing spent, then back to $16.44 on Sep 2.
  it("a small shortfall at the month's end is spread over the look-ahead, never over the days left", () => {
    // $500 every two weeks from Sep 4, rent $500 on the 1st: pace in August
    // 50,000 ÷ 31 = 1,612.9 → 1,612¢. Aug 30, $572.62: lowest at the pace
    // Sep 3 (day 5): 57,262 − 50,000 − 5 × 1,612 = −798¢. Aug 30 to Oct 16
    // is 48 days: 798 ÷ 48 = 16.6 → 17¢; the look-ahead, 7,262 ÷ 5 = 1,452.4
    // → 1,452¢, is the number. Aug 31, $16.12 less: still 798¢ short, ÷ 47 =
    // 16.98 → 17¢, and 5,650 ÷ 4 = 1,412.5 → 1,412¢.
    const job: IncomeStream = { name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate: "2026-09-04" };
    const student = (today: string, checking: number) => plan({ today, accounts: [cash(checking)], bills: [due("rent", 50_000, 1)], income: [job], payments: [] });
    expect(student("2026-08-30", 57_262)).toMatchObject({ dailyCents: 1_452, windowDays: 48, cushion: { neededCents: 798, dailyCents: 17 } });
    expect(student("2026-08-31", 57_262 - 1_612)).toMatchObject({ dailyCents: 1_412, windowDays: 47, cushion: { neededCents: 798, dailyCents: 17 } });
  });

  it("no cushion when cash already carries the pace (Maya, Dec 4)", () => {
    expect(plan({ today: "2026-12-04", accounts: [cash(62_000)], bills: [due("rent", 50_000, 1), due("phone", 4_000, 15)], savingsMonthlyCents: 5_000, income: [{ name: "Campus cafe", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate: "2026-12-11" }] }).cushion).toBeNull();
  });
});

// Ben, Dec 7: pay is expected on the day this student's paychecks have been
// landing (landsDays, recurring.ts), and never called late. $1,000 on the
// 15th (next Dec 15), landing 2 days early; no bills. Pace 100,000 ÷ 31 =
// 3,225¢, so the look-ahead is the number while cash is short.
describe("pay expected when it lands", () => {
  const job = (landsDays: number): IncomeStream => ({ name: "Job", familySupport: false, amountCents: 100_000, cadence: "monthly", paydayDay: 15, nextDate: "2026-12-15", landsDays });
  const run = (today: string, checking: number, landsDays: number) =>
    plan({ today, accounts: [cash(checking)], income: [job(landsDays)] });

  it("moves each payday by landsDays; a landing day passed without pay falls back to the payday", () => {
    expect(payInDates(job(-2), "2026-12-07", "2027-02-20")).toEqual(["2026-12-13", "2027-01-13", "2027-02-13"]);
    // Dec 13 has passed with no pay: Dec 15 is still expected, never dropped.
    expect(payInDates(job(-2), "2026-12-13", "2027-01-20")).toEqual(["2026-12-15", "2027-01-13"]);
    // A payday that has passed is not counted until it posts, as before.
    expect(payInDates(job(-2), "2026-12-15", "2027-01-20")).toEqual(["2027-01-13"]);
  });

  it("Dec 7, $100: the cash lasts to Dec 12, not Dec 14", () => {
    // Expected Dec 13: (10,000) ÷ 6 days = 1,666.7¢. On the schedule (Dec 15): 10,000 ÷ 8 = 1,250¢.
    const early = run("2026-12-07", 10_000, -2);
    expect(early).toMatchObject({ dailyCents: 1_666, limitedBy: "safety", lookAhead: { through: "2026-12-12", days: 6 }, protecting: { kind: "payday", date: "2026-12-13" } });
    expect(early.streams[0].nextPayday).toBe("2026-12-13");
    expect(run("2026-12-07", 10_000, 0)).toMatchObject({ dailyCents: 1_250, lookAhead: { through: "2026-12-14", days: 8 } });
  });

  it("on the landing day and after it, before the pay posts: today's pay, never late", () => {
    // Dec 13: expected Dec 15 now; $10 lasts Dec 13 and 14: 500¢.
    const landing = run("2026-12-13", 1_000, -2);
    expect(landing).toMatchObject({ dailyCents: 500, protecting: { kind: "payday", date: "2026-12-13" } });
    expect(planHeadline(landing)).toBe("Making your cash last until today’s pay comes in");
    const after = run("2026-12-14", 1_000, -2);
    expect(planHeadline(after)).toBe("Making your cash last until today’s pay comes in");
    for (const result of [landing, after]) for (const line of [planHeadline(result), ...planNotes(result)]) expect(line).not.toMatch(/late/i);
  });
});

// Ben, Dec 7 (step 8): this month's spending money is set on the 1st. The pay
// estimate moves when a paycheck lands (the second lowest of the last 62 days
// is a different paycheck after each one), and the rollover used to price the
// days already gone at today's pace: one test student's number swung $11.18,
// $7.25, $12.62. That student's rows are not in the repo; Riley has the same
// shape. Riley: paid every two weeks, rent $500 on the 1st, $2,000 in checking
// (the look-ahead never binds). As of Dec 1 the counted paycheck was $400:
// December's spending money is exactly 800 − 500 = $300, shared over its 31
// days to the cent (Dec 9): 967¢ or 968¢ a day, floor(30,000 × d ÷ 31) by
// day d, so Dec 1 to 3 had 2,903¢. Then the estimate moves: $400 on Dec 4,
// $300 on Dec 5 (a low paycheck landed), $450 on Dec 6. Riley spends exactly
// the number.
describe("this month's spending money is set on the 1st", () => {
  const job = (amountCents: number): IncomeStream => ({ name: "Campus cafe", familySupport: false, amountCents, cadence: "biweekly", nextDate: "2026-12-18" });
  const riley = (today: string, estimate: number, spentThisMonthCents: number, monthIncome?: IncomeStream[]) =>
    plan({ today, accounts: [cash(200_000)], bills: [due("rent", 50_000, 1)], income: [job(estimate)], spentThisMonthCents, ...(monthIncome ? { monthIncome } : {}) });

  it("the swinging profile: before, $9.67 → $2.27 → $13.80; now $9.67 every day", () => {
    // Before (today's estimate priced the month):
    // Dec 4: $300 a month, spent 2,903: (30,000 − 2,903) ÷ 28 = 967.8 → 967.
    // Dec 5: $300 → 600 − 500 = $100 a month; spent 3,870: (10,000 − 3,870)
    //   ÷ 27 = 227.0 → 227.
    // Dec 6: $450 → 900 − 500 = $400; spent 3,870 + 227 = 4,097: (40,000 −
    //   4,097) ÷ 26 = 1,380.9 → 1,380.
    const before = [riley("2026-12-04", 40_000, 2_903), riley("2026-12-05", 30_000, 3_870), riley("2026-12-06", 45_000, 4_097)];
    expect(before.map((result) => result.dailyCents)).toEqual([967, 227, 1_380]);
    // Now, with the $400 found as of Dec 1:
    // Dec 4: (30,000 − 2,903) ÷ 28 = 967. Dec 5: (30,000 − 3,870) ÷ 27 = 967.
    // Dec 6: (30,000 − 4,837) ÷ 26 = 967.
    const first = [job(40_000)];
    const now = [riley("2026-12-04", 40_000, 2_903, first), riley("2026-12-05", 30_000, 3_870, first), riley("2026-12-06", 45_000, 4_837, first)];
    expect(now.map((result) => result.dailyCents)).toEqual([967, 967, 967]);
    for (const result of now) {
      expect(result.rollover).toMatchObject({ paceSetOn: "2026-12-01", monthSpendingCents: 30_000, keptCents: 0 });
      // A day's share is 967¢ or 968¢.
      expect([967, 968]).toContain(result.rollover?.paceDailyCents);
    }
    // The plan's own pace is still today's: (600 − 500) ÷ 31 = 322.6 → 322 on Dec 5.
    expect(now[1].paceDailyCents).toBe(322);
  });

  it("an estimate change moves the number by no more than the day's own rollover", () => {
    const first = [job(40_000)];
    // Dec 4: 967. Riley spends $5 less than that (467¢): $5 ÷ 27 days left = 18.5¢,
    // so Dec 5 is (30,000 − 2,903 − 467) ÷ 27 = 986.3 → 986, whatever the estimate.
    const dec4 = riley("2026-12-04", 40_000, 2_903, first);
    for (const estimate of [30_000, 40_000, 45_000, 60_000]) {
      const dec5 = riley("2026-12-05", estimate, 2_903 + 467, first);
      expect(dec5.dailyCents).toBe(986);
      expect(dec5.dailyCents - dec4.dailyCents).toBeLessThanOrEqual(Math.ceil(500 / 27));
    }
  });

  it("no pay found as of the 1st but found now (a new job): its pace from the day it is counted, $0 before (audit, Dec 8)", () => {
    // 900 − 500 = $400 a month from Dec 5, shared over December's 31 days:
    // the 27 days from Dec 5 get floor(27 × 40,000 ÷ 31) = 34,838¢, Dec 5
    // floor(40,000 ÷ 31) = 1,290¢; Dec 1 to 4 had no pay, so $0. (34,838 −
    // 0) ÷ 27 = 1,290.3 → 1,290. Before, the whole month was priced at the
    // new pay and Dec 1 to 4 rolled over as money not spent: pay that never came.
    const result = riley("2026-12-05", 45_000, 0, []);
    expect(result.rollover).toMatchObject({ paceDailyCents: 1_290, paceSetOn: null, paceFrom: "2026-12-05", monthSpendingCents: 34_838, rolledCents: 0 });
    expect(result.dailyCents).toBe(1_290);
  });

  // The audit's student (probe5, Dec 8): Mom's $250 on the 1st was found as
  // of Dec 1, rent $300 on the 2nd, so December's pace was (250 − 300) → $0.
  // A campus job pays $500 every two weeks from Dec 4; the student says Yes
  // on Dec 18. Before, the month's pace stayed the pay found on the 1st, so
  // the number was $0 until February.
  // Audit follow-up, Dec 8 (simC r1146, r1180): a monthly job answered "Every
// two weeks" after its first paycheck. The look-ahead expected pay 14 days
// later, the student spent toward it, the pay never came, and rent took
// them below $0. A frequency the student picked is counted in the pace, but
// the look-ahead expects none of its paydays until a second paycheck shows
// the schedule.
describe("a frequency the student picked, not yet seen", () => {
  const cafe = (unconfirmed: boolean): IncomeStream => ({ key: "c", name: "Campus Cafe", familySupport: false, amountCents: 109_200, cadence: "biweekly", nextDate: "2026-05-28", ...(unconfirmed ? { unconfirmed: true as const } : {}) });
  const may14 = (unconfirmed: boolean) => plan({ today: "2026-05-14", accounts: [cash(68_400)], bills: [due("rent", 50_400, 1)], income: [cafe(unconfirmed)], payments: [] });

  it("the pace counts it; the look-ahead counts only the cash on hand", () => {
    // Pace: 2 × 1,092 − 504 = $1,680 a month ÷ May's 31 days = 5,419.4 → 5,419¢.
    // Cash only: ($684 − $504 rent on Jun 1) ÷ 35 days = 18,000 ÷ 35 = 514.3 → 514¢.
    // Counting May 28's $1,092 it was 4,542¢, spent toward pay that never came.
    const result = may14(true);
    expect(result).toMatchObject({ paceDailyCents: 5_419, dailyCents: 514, limitedBy: "safety", windowDays: 35, lookAhead: { payInCents: 0, billsCents: 50_400, leftCents: 18_000 }, protecting: { kind: "on_hand" } });
    expect(planHeadline(result)).toBe("Counting only money you have now");
    expect(may14(false)).toMatchObject({ dailyCents: 4_542, lookAhead: { payInCents: 109_200 } });
  });
});

describe("pay counted since the 1st (audit, Dec 8)", () => {
    const mom: IncomeStream = { key: "mom", name: "Family support", familySupport: true, amountCents: 25_000, cadence: "monthly", nextDate: "2027-01-01" };
    const cafe = (countedFrom?: string): IncomeStream => ({ key: "cafe", name: "Campus Cafe", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate: "2027-01-01", ...(countedFrom ? { countedFrom } : {}) });
    const student = (today: string, spentThisMonthCents: number, countedFrom?: string) =>
      plan({ today, accounts: [cash(60_000)], bills: [due("rent", 30_000, 2)], income: [mom, cafe(countedFrom)], monthIncome: [mom], spentThisMonthCents });

    it("a Yes on Dec 18 adds the job to this month's pace from Dec 18", () => {
      // 250 + 2 × 500 − 300 = $950 a month from Dec 18, $0 before, shared
      // over December's 31 days: the 14 days from Dec 18 get floor(14 ×
      // 95,000 ÷ 31) = 42,903¢, Dec 18 floor(95,000 ÷ 31) = 3,064¢; (42,903 −
      // 0) ÷ 14 = 3,064.5 → 3,064.
      const result = student("2026-12-18", 0, "2026-12-18");
      expect(result.rollover).toMatchObject({ paceDailyCents: 3_064, paceFrom: "2026-12-18", monthSpendingCents: 42_903, rolledCents: 0 });
      expect(result.dailyCents).toBe(3_064);
    });

    it("a week later, what was spent at that pace is not spending over it", () => {
      // Dec 25, $214.51 spent since Dec 18, what Dec 18 to 24 had: floor(7 ×
      // 95,000 ÷ 31) = 21,451¢. Rolled 21,451 − 21,451 = 0; (42,903 − 21,451)
      // ÷ 7 = 3,064.6 → 3,064. Counted from today instead, those 7 days would
      // be priced at $0, and the $214.51 would lower the days left: (21,451 −
      // 21,451) ÷ 7 = $0.
      expect(student("2026-12-25", 21_451, "2026-12-18")).toMatchObject({ dailyCents: 3_064, rollover: { rolledCents: 0 } });
      expect(student("2026-12-25", 21_451).dailyCents).toBe(0);
    });

    it("said Yes last month: counted from the 1st", () => {
      // January, the job still not found by the detector (two paychecks before
      // the 1st): the whole month's $950, exactly. Jan 1 to 4 had floor(4 ×
      // 95,000 ÷ 31) = 12,258¢, spent; Jan 5's share is 15,322 − 12,258 = 3,064¢.
      const result = student("2027-01-05", 12_258, "2026-12-18");
      expect(result.rollover).toMatchObject({ paceDailyCents: 3_064, paceFrom: null, monthSpendingCents: 95_000, rolledCents: 0 });
    });
  });

  it("spending not read: no rollover, so today's pace, as before", () => {
    expect(plan({ today: "2026-12-05", accounts: [cash(200_000)], bills: [due("rent", 50_000, 1)], income: [job(30_000)], monthIncome: [job(40_000)], spentThisMonthCents: null })).toMatchObject({ rollover: null, dailyCents: 322 });
  });

  it("an answer edited mid-month applies from then on, to the whole month", () => {
    // Rent raised to $550 on Dec 5: December's spending money is 800 − 550 =
    // $250; Dec 5's share is floor(5 × 25,000 ÷ 31) − floor(4 × 25,000 ÷ 31) =
    // 4,032 − 3,225 = 807¢; spent 3,870: (25,000 − 3,870) ÷ 27 = 782.6 → 782.
    // December's rent is $550, so the $50 more comes off the days left.
    const result = plan({ today: "2026-12-05", accounts: [cash(200_000)], bills: [due("rent", 55_000, 1)], income: [job(30_000)], monthIncome: [job(40_000)], spentThisMonthCents: 3_870 });
    expect(result.rollover).toMatchObject({ paceDailyCents: 807, monthSpendingCents: 25_000 });
    expect(result.dailyCents).toBe(782);
  });

  it("a job that ends mid-month never spends cash that is not there", () => {
    // The stream is gone from today's reading: no income, $0, cash never spread.
    expect(plan({ today: "2026-12-20", accounts: [cash(200_000)], bills: [due("rent", 50_000, 1)], income: [], monthIncome: [job(40_000)], spentThisMonthCents: 5_000 })).toMatchObject({ limitedBy: "no_income", dailyCents: 0, rollover: null });
    // Still on today's reading but now paid $300 (Jan 1, 15, 29), with $600:
    // the month's side is (30,000 − 5,000) ÷ 12 days = 2,083.3 → 2,083 (all
    // floor(19 × 30,000 ÷ 31) − 5,000 = 13,387¢ not spent rolls over: the
    // slack at the month's pace, lowest Jan 14 at 40,000 − 26 × 967 =
    // 14,858¢, covers it). The cash: $600 + $300 − $500 rent on Jan 1 = $400
    // must last to Jan 14 (26 days): 40,000 ÷ 26 = 1,538.5 → 1,538, lower, so
    // it is the number.
    const low = plan({ today: "2026-12-20", accounts: [cash(60_000)], bills: [due("rent", 50_000, 1)], income: [{ ...job(30_000), nextDate: "2027-01-01" }], monthIncome: [job(40_000)], spentThisMonthCents: 5_000 });
    expect(low.rollover).toMatchObject({ dailyCents: 2_083, keptCents: 0, rolledCents: 13_387 });
    expect(low).toMatchObject({ limitedBy: "safety", dailyCents: 1_538, lookAhead: { through: "2027-01-14", days: 26 } });
  });
});

// Jordan: gig payouts at no regular interval, rent $600 on the 1st, $900 in checking.
describe("Jordan, gig pay with no schedule", () => {
  const payouts: [string, number][] = [
    ["2026-09-03", 4_200], ["2026-09-12", 8_800], ["2026-09-17", 3_100], ["2026-10-01", 12_500],
    ["2026-10-04", 2_900], ["2026-10-19", 7_400], ["2026-11-02", 5_600], ["2026-11-06", 9_900],
    ["2026-11-21", 3_800], ["2026-12-01", 6_100],
  ];
  const rows: RecurringTransaction[] = payouts.map(([posted_on, cents]) => ({
    transaction_id: `gig:${posted_on}`, account_id: "checking", posted_on, amount_cents: -cents, pending: false,
    category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: "DoorDash",
  }));

  it("the detector finds no paycheck, so no income is assumed", () => {
    expect(incomeStreams(detectRecurringTransactions(rows, "2026-12-04"))).toEqual([]);
  });

  it("with no paycheck found the number is $0: cash is never spread as a budget (Ben, Dec 4)", () => {
    const result = plan({
      today: "2026-12-04",
      accounts: [cash(90_000)],
      bills: [due("rent", 60_000, 1)],
      income: incomeStreams(detectRecurringTransactions(rows, "2026-12-04")),
      spentThisMonthCents: 5_000,
    });
    // No income: pay is $0, so left each month is −$600 and the number $0.
    // The look-ahead still runs (35 days, Dec 4 to Jan 7) to name what cash holds.
    expect(result).toMatchObject({
      incomeFound: false,
      limitedBy: "no_income",
      incomeMonthlyCents: 0,
      leftMonthlyCents: -60_000,
      paceDailyCents: null,
      windowEnd: "2027-01-07",
      windowDays: 35,
      heldInWindowCents: 60_000,
      windowLeftCents: 30_000,
      safetyDailyCents: 857,
      dailyCents: 0,
      protecting: { kind: "bill", bill: "rent", amountCents: 60_000, date: "2027-01-01" },
      beyondCushionCents: null,
      // No pace, so no month's spending money to roll over.
      rollover: null,
    });
  });

  it("is $0 and names the bill when the cash cannot cover it", () => {
    const result = plan({ today: "2026-12-04", accounts: [cash(40_000)], bills: [due("rent", 60_000, 1)] });
    expect(result).toMatchObject({ dailyCents: 0, windowLeftCents: -20_000, protecting: { bill: "rent", date: "2027-01-01" } });
  });
});

// Sam: $1,000 on the 1st and 15th, rent $700 on the 1st, saves $100 a month,
// $15,500 counted (checking and a cash management account), $20,000 in a
// savings account that is not counted.
describe("Sam, a big cushion", () => {
  const sam = (spentThisMonthCents: number | null, today = "2026-12-04") =>
    plan({
      today,
      accounts: [cash(50_000), cash(1_500_000), { kind: "other", counted: false, balanceCents: 2_000_000 }],
      bills: [due("rent", 70_000, 1)],
      savingsMonthlyCents: 10_000,
      income: [{ name: "Payroll", familySupport: false, amountCents: 100_000, cadence: "semimonthly", paydayDays: [1, 15], nextDate: "2026-12-15" }],
      spentThisMonthCents,
    });

  it("lives on income: about $39 a day, and the rest of the cash is named, not counted", () => {
    const result = sam(null);
    // Income 2 × $1,000 = $2,000. Left 2,000 − 700 − 100 = $1,200.
    // Pace 120,000 ÷ 31 = 3,870.97¢ → $38.70.
    expect(result).toMatchObject({ cashCents: 1_550_000, incomeMonthlyCents: 200_000, leftMonthlyCents: 120_000, paceDailyCents: 3_870, dailyCents: 3_870, limitedBy: "pace" });
    // Window Dec 4 to Jan 15 (the first payday on or after Jan 7): 43 days.
    // At the pace in whole cents a day costs 3,870 + 322.58 (savings) =
    // 4,192.58¢. Lowest balance Dec 14 (day 11, before Dec 15's pay):
    // 1,550,000 − 11 × 4,192.58 = 1,503,881.6¢: $15,038 beyond the cushion.
    // (Jan 14 is 30¢ higher: a 31-day month at its own rate costs its money,
    // less the cents the pace rounds off.)
    expect(result.windowEnd).toBe("2027-01-15");
    expect(result.beyondCushionCents).toBe(1_503_881);
  });

  // Ben, Dec 7: the month's spending money rolls over within the month.
  // December: exactly the month's $1,200 (Dec 9). Dec 4 leaves 28 days, today
  // included; Dec 1 to 3 had floor(3 × 120,000 ÷ 31) = 11,612¢.
  it("spending over the pace lowers the days left; never below $0", () => {
    // $300 spent: (120,000 − 30,000) ÷ 28 = 3,214.3¢ → $32.14 a day.
    // 30,000 − 11,612 = 18,388¢ over.
    expect(sam(30_000)).toMatchObject({
      dailyCents: 3_214,
      limitedBy: "pace",
      rollover: { daysInMonth: 31, daysLeft: 28, monthSpendingCents: 120_000, spentCents: 30_000, keptCents: 0, leftCents: 90_000, dailyCents: 3_214, rolledCents: -18_388 },
    });
    expect(planHeadline(sam(30_000))).toBe("From your pay");
    // $3,000 spent is more than the month's money: $0 a day, never below. A
    // big cushion does not make up for it (cash is never a budget, Dec 4).
    expect(sam(300_000)).toMatchObject({ dailyCents: 0, rollover: { leftCents: -180_000, dailyCents: 0 } });
  });

  it("money not spent raises the days left, and is not counted as extra cash", () => {
    // $100 spent: 11,612 − 10,000 = 1,612¢ not spent. (120,000 − 10,000) ÷ 28
    // = 3,928.6¢ → $39.28, above the $38.70 pace. The cash beyond the bills
    // (1,503,881.6¢) covers it, so none is kept.
    const result = sam(10_000);
    expect(result).toMatchObject({ dailyCents: 3_928, limitedBy: "pace", rollover: { keptCents: 0, leftCents: 110_000, rolledCents: 1_612 } });
    // 1,503,881.6 − 1,612 = 1,502,269.6¢: the money rolled over is spent by Dec 31.
    expect(result.beyondCushionCents).toBe(1_502_269);
    // Nothing spent on Dec 1: exactly the pace, 120,000 ÷ 31 = 3,870.97 → 3,870.
    expect(sam(0, "2026-12-01").dailyCents).toBe(3_870);
  });
});

describe("schedules", () => {
  it("twice a month on the 15th and the last day, through February", () => {
    const stream: IncomeStream = { name: "Payroll", familySupport: false, amountCents: 60_000, cadence: "semimonthly", paydayDays: [15, "last"], nextDate: "2027-02-15" };
    expect(paydaysBetween(stream, "2027-02-10", "2027-03-31")).toEqual(["2027-02-15", "2027-02-28", "2027-03-15", "2027-03-31"]);
    const result = plan({
      today: "2027-02-10",
      accounts: [cash(30_000)],
      // Phone on the 31st falls on Feb 28.
      bills: [due("rent", 80_000, 1), due("phone", 4_000, 31)],
      income: [stream],
    });
    // Income 2 × $600 = $1,200. Left 1,200 − 840 = $360. Pace 36,000 ÷ 28 (February) = 1,285.7¢.
    // Day 35 is Mar 16; the first payday on or after it is Mar 31: 50 days.
    // Bounds: Feb 14 (day 5) 30,000 ÷ 5 = 6,000; Mar 1 (day 20) (30,000 + 60,000
    // + 60,000 − 4,000 − 80,000) ÷ 20 = 3,300; Mar 14 (day 33) 66,000 ÷ 33 = 2,000.
    expect(result).toMatchObject({ paceDailyCents: 1_285, windowEnd: "2027-03-31", windowDays: 50, safetyDailyCents: 2_000, dailyCents: 1_285, heldInWindowCents: 88_000 });
  });

  it("weekly pay counts 4 paychecks a month, a rent day that is also payday included", () => {
    const result = plan({
      today: "2026-12-04",
      accounts: [cash(20_000)],
      bills: [due("rent", 50_000, 1)],
      income: [{ name: "Shifts", familySupport: false, amountCents: 15_000, cadence: "weekly", nextDate: "2026-12-11" }],
    });
    // Income 4 × $150 = $600, never 52 ÷ 12. Pace (600 − 500) ÷ 31 = 322.6¢.
    // Window to Fri Jan 8 (36 days). Jan 1 is a Friday: $150 lands as $500 leaves.
    // Jan 7 (day 35): (20,000 + 4 × 15,000 − 50,000) ÷ 35 = 857.1¢ (Jan 1, day 29: 30,000 ÷ 29 = 1,034.5).
    expect(result).toMatchObject({ incomeMonthlyCents: 60_000, paceDailyCents: 322, windowEnd: "2027-01-08", safetyDailyCents: 857, dailyCents: 322 });
  });

  it("monthly pay with rent the same day: the paycheck covers it", () => {
    const stream: IncomeStream = { name: "Payroll", familySupport: false, amountCents: 120_000, cadence: "monthly", nextDate: "2027-01-01" };
    const result = plan({ today: "2026-12-31", accounts: [cash(4_000)], bills: [due("rent", 70_000, 1)], income: [stream] });
    // Pace (1,200 − 700) ÷ 31 = 1,612.9¢. Window Dec 31 to Mar 1 (day 35 is
    // Feb 3). Bounds: Dec 31 4,000 ÷ 1; Jan 1 (4,000 + 120,000 − 70,000) ÷ 2 =
    // 27,000; Jan 31 54,000 ÷ 32 = 1,687.5; Feb 28 104,000 ÷ 60 = 1,733.3.
    expect(result).toMatchObject({ windowEnd: "2027-03-01", safetyDailyCents: 1_687, paceDailyCents: 1_612, dailyCents: 1_612, limitedBy: "pace" });
  });

  it("a paycheck not posted yet today is not counted, so rent due today with an empty account is $0", () => {
    const stream: IncomeStream = { name: "Payroll", familySupport: false, amountCents: 120_000, cadence: "monthly", nextDate: "2027-01-01" };
    const result = plan({ today: "2027-01-01", accounts: [cash(4_000)], bills: [due("rent", 70_000, 1)], income: [stream] });
    // Day 1: 4,000 − 70,000 is below zero.
    expect(result).toMatchObject({ dailyCents: 0, limitedBy: "safety", protecting: { kind: "bill", bill: "rent", date: "2027-01-01" } });
  });

  it("monthly pay on the last day of the month keeps the month's end", () => {
    const stream: IncomeStream = { name: "Payroll", familySupport: false, amountCents: 1_000, cadence: "monthly", nextDate: "2027-01-31" };
    expect(paydaysBetween(stream, "2027-01-01", "2027-04-30")).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });

  it("two incomes: family money counts, and the window follows the bigger one", () => {
    const result = plan({
      today: "2026-12-04",
      accounts: [cash(30_000)],
      bills: [due("rent", 60_000, 1)],
      income: [
        { name: "Family support", familySupport: true, amountCents: 40_000, cadence: "monthly", nextDate: "2027-01-01" },
        { name: "Library", familySupport: false, amountCents: 30_000, cadence: "biweekly", nextDate: "2026-12-11" },
      ],
    });
    // Income 400 + 2 × 300 = $1,000. Main: the library job ($600 a month), so the
    // window ends on its first payday on or after Jan 7: Jan 8.
    expect(result).toMatchObject({ incomeMonthlyCents: 100_000, windowEnd: "2027-01-08" });
    expect(result.streams.map((stream) => stream.familySupport)).toEqual([true, false]);
  });

  it("bills and savings above income: $0 a day, the shortfall shown as a negative month", () => {
    const result = plan({
      today: "2026-12-04",
      accounts: [cash(500_000)],
      bills: [due("rent", 90_000, 1)],
      income: [{ name: "Job", familySupport: false, amountCents: 40_000, cadence: "biweekly", nextDate: "2026-12-11" }],
    });
    expect(result).toMatchObject({ leftMonthlyCents: -10_000, paceDailyCents: 0, dailyCents: 0, limitedBy: "pace" });
  });

  it("subtracts card balances up front and names them when nothing else comes first", () => {
    const result = plan({ today: "2026-12-04", accounts: [cash(10_000), { kind: "card", counted: null, balanceCents: 30_000 }] });
    expect(result).toMatchObject({ cardCents: 30_000, dailyCents: 0, protecting: { kind: "cards", amountCents: 30_000 } });
  });

  it("spreads a bill with no date (tuition) and the savings goal day by day", () => {
    const result = plan({ today: "2026-12-04", accounts: [cash(100_000)], bills: [due("tuition", 30_400, null)], savingsMonthlyCents: 3_040 });
    // 33,440 ÷ 31 = 1,078.71¢ a day for 35 days = 37,754.84 → 37,755 held.
    // (100,000 − 37,754.84) ÷ 35 = 1,778.4¢.
    expect(result).toMatchObject({ heldInWindowCents: 37_755, windowLeftCents: 62_245, safetyDailyCents: 1_778 });
  });
});

// Review of #191 (Dec 4): a paycheck that posted before its payday was
// counted again on the payday. Each case runs the detector on the real
// posting dates, as the server does.
describe("a paycheck that posted early is counted once", () => {
  let id = 0;
  const pay = (posted_on: string, cents: number): RecurringTransaction => ({
    transaction_id: `early:${id++}`, account_id: "checking", posted_on, amount_cents: -cents, pending: false,
    category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: "Acme Payroll",
  });
  const streamsFrom = (dates: string[], cents: number, today: string) => incomeStreams(detectRecurringTransactions(dates.map((date) => pay(date, cents)), today));

  it("every two weeks: Friday Dec 4's $500 posted Thursday Dec 3", () => {
    const income = streamsFrom(["2026-10-23", "2026-11-06", "2026-11-20", "2026-12-03"], 50_000, "2026-12-03");
    // The detector already expects the next one, Dec 18; Dec 4 is never projected again.
    expect(income[0].nextDate).toBe("2026-12-18");
    expect(paydaysBetween(income[0], "2026-12-03", "2027-01-20")).toEqual(["2026-12-18", "2027-01-01", "2027-01-15"]);
    const result = plan({ today: "2026-12-03", accounts: [cash(70_000)], bills: [due("rent", 60_000, 13)], income });
    // $700, rent $600 on Dec 13, nothing in until Dec 18. Tightest day Dec 17
    // (day 15): (70,000 − 60,000) ÷ 15 = 666.7¢. It showed the pace, then
    // (1,000 − 600) ÷ 30.4 = $13.15; ÷ 31 since Dec 9, 1,290¢.
    expect(result).toMatchObject({ paceDailyCents: 1_290, dailyCents: 666, limitedBy: "safety", protecting: { kind: "bill", bill: "rent", date: "2026-12-13" } });
    expect(result.streams[0].nextPayday).toBe("2026-12-18");
  });

  it("twice a month: Sunday Nov 15's $500 posted Friday Nov 13", () => {
    const income = streamsFrom(["2026-09-15", "2026-09-30", "2026-10-15", "2026-10-30", "2026-11-13"], 50_000, "2026-11-14");
    expect(income[0].nextDate).toBe("2026-11-30");
    const result = plan({ today: "2026-11-14", accounts: [cash(70_000)], bills: [due("rent", 60_000, 25)], income });
    // $700, rent $600 on Nov 25, next pay Nov 30. Tightest Nov 29 (day 16):
    // 10,000 ÷ 16 = 625¢. It showed $13.15.
    expect(result).toMatchObject({ dailyCents: 625, limitedBy: "safety" });
    expect(result.streams[0].nextPayday).toBe("2026-11-30");
  });

  it("monthly: Sunday Nov 1's $1,000 posted Friday Oct 30", () => {
    const income = streamsFrom(["2026-09-01", "2026-10-01", "2026-10-30"], 100_000, "2026-10-31");
    expect(income[0].nextDate).toBe("2026-12-01");
    const result = plan({ today: "2026-10-31", accounts: [cash(90_000)], bills: [due("rent", 70_000, 1), due("phone", 4_000, 10)], income });
    // $900, rent $700 Nov 1, phone $40 Nov 10, next pay Dec 1. Tightest Nov 30
    // (day 31): (90,000 − 70,000 − 4,000) ÷ 31 = 516.1¢, the look-ahead. It
    // showed the pace, (1,000 − 740) ÷ 31 = 838¢ since Dec 9, before the pay was read.
    expect(result).toMatchObject({ paceDailyCents: 838, safetyDailyCents: 516 });
    // Since Dec 7, the bill cushion: at the pace (838¢) the cash is lowest
    // Nov 30 (day 31): 90,000 − 70,000 − 4,000 − 31 × 838 = −9,978¢, so
    // $99.78 is the cushion, over the 63 days to Jan 1: 158.4 → 159¢ a day
    // (Dec 8; before, October's one day left made it half the pace). 838 −
    // 159 = 679¢ is above the look-ahead, so the look-ahead is the number,
    // keeping rent on Nov 1.
    expect(result).toMatchObject({ dailyCents: 516, limitedBy: "safety", protecting: { kind: "bill", bill: "rent", date: "2026-11-01" }, cushion: { neededCents: 9_978, dailyCents: 159, readyBy: "2027-01-01" } });
    expect(planHeadline(result)).toBe("Keeping $700 for rent on Nov 1");
  });
});

describe("a pending paycheck already in the balance", () => {
  const stream: IncomeStream = { name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate: "2026-12-04" };
  it("moves the stream past a pending deposit within 2 days of payday, for about its paycheck", () => {
    // Pending $495 on Dec 3 for the Dec 4 payday: the next one counted is Dec 18.
    expect(withPendingPaychecks([stream], [{ posted_on: "2026-12-03", amount_cents: -49_500 }])[0].nextDate).toBe("2026-12-18");
    // Too far from payday (Nov 30, 4 days), or too far from the paycheck ($200): not it.
    expect(withPendingPaychecks([stream], [{ posted_on: "2026-11-30", amount_cents: -50_000 }])[0].nextDate).toBe("2026-12-04");
    expect(withPendingPaychecks([stream], [{ posted_on: "2026-12-04", amount_cents: -20_000 }])[0].nextDate).toBe("2026-12-04");
    // A pending charge (money out) is never a paycheck.
    expect(withPendingPaychecks([stream], [{ posted_on: "2026-12-04", amount_cents: 50_000 }])[0].nextDate).toBe("2026-12-04");
  });

  it("so $700 that already includes it is not topped up by it again", () => {
    const moved = withPendingPaychecks([stream], [{ posted_on: "2026-12-03", amount_cents: -50_000 }]);
    const result = plan({ today: "2026-12-03", accounts: [cash(70_000)], bills: [due("rent", 60_000, 13)], income: moved });
    // As the early case: (70,000 − 60,000) ÷ 15 = 666.7¢, not the $13.15 pace.
    expect(result.dailyCents).toBe(666);
  });
});

describe("income unknown", () => {
  const job: IncomeStream = { name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate: "2026-12-11" };
  it.each([
    ["failed", "read_failed"],
    ["too_new", "reading"],
  ] as const)("a %s read uses no income, so $0, and says so", (incomeRead, incomeStatus) => {
    const found = [{ name: "Spotify", amountCents: 1_200, nextDate: "2026-12-14", categoryDetailed: null }];
    const result = plan({ today: "2026-12-04", accounts: [cash(90_000)], bills: [due("rent", 60_000, 1)], income: [job], foundBills: found, incomeRead });
    // Never today's model's savings-inflated number, and found bills wait for a read too.
    expect(result).toMatchObject({ incomeStatus, incomeFound: false, limitedBy: "no_income", dailyCents: 0, streams: [], foundBills: [] });
  });

  it("a read with no paycheck found is not_found", () => {
    expect(plan({ today: "2026-12-04", accounts: [cash(90_000)] }).incomeStatus).toBe("not_found");
    expect(plan({ today: "2026-12-04", accounts: [cash(90_000)], income: [job] }).incomeStatus).toBe("found");
  });
});

describe("decisions for Ben, one place each", () => {
  it("no paycheck found: $15,500 counted is $0 a day, never $451 (Ben, Dec 4: \"unacceptable\")", () => {
    const result = plan({ today: "2026-12-04", accounts: [{ kind: "other", counted: true, balanceCents: 1_550_000 }, cash(30_000)] });
    expect(result).toMatchObject({ dailyCents: 0, limitedBy: "no_income", incomeStatus: "not_found" });
    // No cliff: $200 a month of family money and no income at all both give $0.
    const family: IncomeStream = { name: "Family support", familySupport: true, amountCents: 20_000, cadence: "monthly", nextDate: "2026-12-20" };
    expect(plan({ today: "2026-12-04", accounts: [cash(1_580_000)], bills: [due("groceries", 27_000, null)], income: [family] }).dailyCents).toBe(0);
  });

  it("a paycheck is the lowest the detector matched (Ben, Dec 4)", () => {
    expect(PAYCHECK_AMOUNT).toBe("lowest");
    expect(
      incomeStreams([{ key: "a", accountId: "chk", name: "Cafe", kind: "income", amountCents: 52_000, lowestCents: 40_000, nextDate: "2026-12-04", occurrences: 3, cadence: "biweekly" }])[0].amountCents,
    ).toBe(40_000);
  });
});

describe("what the number is keeping back", () => {
  const job = (nextDate: string): IncomeStream => ({ name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate });
  it("a balance below $0 comes first", () => {
    const result = plan({ today: "2026-12-04", accounts: [cash(-2_000)], income: [job("2026-12-11")] });
    expect(result).toMatchObject({ dailyCents: 0, limitedBy: "safety", protecting: { kind: "overdrawn", amountCents: 2_000 } });
  });
  it("the savings goal, when cash covers the pace but the goal taken each day does not", () => {
    // $300, a $100 goal (10,000 ÷ 31 = 322.58¢ a day), pay Dec 14. Pace
    // (100,000 − 10,000) ÷ 31 = 2,903.2¢. Dec 13 (day 10): cash alone is
    // 30,000 ÷ 10 = 3,000¢ a day, above the pace; with the goal (30,000 − 10
    // × 322.58) ÷ 10 = 2,677.4¢.
    const result = plan({ today: "2026-12-04", accounts: [cash(30_000)], savingsMonthlyCents: 10_000, income: [job("2026-12-14")] });
    expect(result).toMatchObject({ dailyCents: 2_677, protecting: { kind: "savings", amountCents: 10_000 } });
  });
  it("a bill with no date, by its monthly amount", () => {
    // Tuition $300 a month is 30,000 ÷ 31 = 967.74¢ a day; pace (100,000 −
    // 30,000) ÷ 31 = 2,258.1¢. Cash alone, 25,000 ÷ 10 = 2,500¢, covers it;
    // with tuition (25,000 − 9,677.4) ÷ 10 = 1,532.3¢.
    const result = plan({ today: "2026-12-04", accounts: [cash(25_000)], bills: [due("tuition", 30_000, null)], income: [job("2026-12-14")] });
    expect(result).toMatchObject({ dailyCents: 1_532, protecting: { kind: "undated", bill: "tuition", amountCents: 30_000 } });
  });
  // Audit of #191: $20 to last until Dec 14 is short of the pace with no goal
  // at all, so the gap to payday is what holds the number down, not the goal.
  it("a short gap to payday, when cash alone is short of the pace until money comes in", () => {
    const result = plan({ today: "2026-12-04", accounts: [cash(2_000)], savingsMonthlyCents: 10_000, income: [job("2026-12-14")] });
    expect(result).toMatchObject({ dailyCents: 0, protecting: { kind: "payday", date: "2026-12-14" } });
    // A $10 card is the difference: (33,000 − 1,000) ÷ 10 = 3,200¢ is short of
    // the 3,289.5¢ pace, 33,000 ÷ 10 = 3,300¢ is not. So the cards are named.
    const card = plan({ today: "2026-12-04", accounts: [cash(33_000), { kind: "card", counted: false, balanceCents: 1_000 }], income: [job("2026-12-14")] });
    expect(card.protecting).toEqual({ kind: "cards", amountCents: 1_000 });
  });
});

describe("spentThisMonth", () => {
  const row = (postedOn: string, amountCents: number, category: string | null, categoryDetailed: string | null, inSpending = true): MonthTransaction => ({
    postedOn, amountCents, category, categoryDetailed, inSpending,
  });
  it("counts spending outside the bills the student pays, refunds subtracted", () => {
    const bills = [due("rent", 50_000, 1), due("groceries", 20_000, null), { bill: "phone" as const, coveredBy: "family" as const, monthlyCents: null, dueDay: null }];
    expect(
      spentThisMonth(
        [
          row("2026-12-02", 6_000, "FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT"), // eating out
          row("2026-12-03", -1_000, "FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT"), // $10 refunded: 5,000
          row("2026-12-01", 50_000, "RENT_AND_UTILITIES", "RENT_AND_UTILITIES_RENT"), // rent: budgeted
          row("2026-12-02", 9_000, "FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES"), // groceries: budgeted
          row("2026-12-02", 4_000, "RENT_AND_UTILITIES", "RENT_AND_UTILITIES_TELEPHONE"), // family pays the phone: counts
          row("2026-12-02", 30_000, "LOAN_PAYMENTS", "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"), // a card payment is not spending
          row("2026-12-01", -50_000, "INCOME", "INCOME_WAGES"), // income is not a refund
          row("2026-12-03", 7_000, "TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER", false), // own money moved: not This month's spending
        ],
        bills,
      ),
    ).toBe(9_000);
  });

  it("is never below $0, and a refund never offsets another category", () => {
    expect(spentThisMonth([row("2026-12-02", -4_000, "GENERAL_MERCHANDISE", "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES")], [])).toBe(0);
    // Shopping $50, eating out refunded $20 with nothing spent there: eating out
    // stays at $0, so $50, not $30 (each category kept at or above $0, as This month's lines are).
    expect(
      spentThisMonth(
        [row("2026-12-02", 5_000, "GENERAL_MERCHANDISE", "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES"), row("2026-12-03", -2_000, "FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT")],
        [],
      ),
    ).toBe(5_000);
  });

  it("leaves out rent sent by Zelle: a transfer within 10% of a bill and 5 days of its due day", () => {
    const bills = [due("rent", 90_000, 1)];
    const zelleRent = row("2026-12-01", 90_000, "TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER");
    const dinner = row("2026-12-03", 3_000, "FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT");
    // Rent $900 on Dec 1 matches; the $30 dinner is all that is spent.
    expect(spentThisMonth([zelleRent, dinner], bills)).toBe(3_000);
    // Income $800 every two weeks: $700 a month, so $30 spent by Dec 4 is not
    // over (it was $837 over before rent was matched).
    const result = plan({
      today: "2026-12-04",
      accounts: [cash(200_000)],
      bills,
      income: [{ name: "Job", familySupport: false, amountCents: 80_000, cadence: "biweekly", nextDate: "2026-12-11" }],
      spentThisMonthCents: spentThisMonth([zelleRent, dinner], bills),
    });
    // Dec 1 to 3 had floor(3 × 70,000 ÷ 31) = 6,774¢; $30 spent leaves
    // 3,774¢ not spent, rolled into the days left.
    expect(result.rollover?.rolledCents).toBe(3_774);
    // $990 is more than 10% over $900, and Dec 9 is more than 5 days after the 1st: both count.
    expect(spentThisMonth([row("2026-12-01", 99_100, "TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER")], bills)).toBe(99_100);
    expect(spentThisMonth([row("2026-12-09", 90_000, "TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER")], bills)).toBe(90_000);
    // One bill matches one transfer: a second $900 Zelle the same week counts.
    expect(spentThisMonth([zelleRent, row("2026-12-02", 90_000, "TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER")], bills)).toBe(90_000);
  });
});

// Properties, over six simulated months. The student spends exactly the
// number every day. Paychecks follow their true schedule, written out here
// on its own (never with paydaysBetween, which is what is being tested), and
// post early as banks do: `early` days before the payday, then back to the
// Friday when that is a weekend. The detector's nextDate is the first payday
// not yet posted. Bills leave on their dates and the savings goal a little
// each day (as the walk assumes).
type SimPay = { amountCents: number; early: number; familySupport?: boolean } & (
  | { cadence: "weekly" | "biweekly"; anchor: string }
  | { cadence: "semimonthly"; paydayDays: readonly [Payday, Payday] }
  | { cadence: "monthly"; day: number | "last" }
);
type Sim = { name: string; checking: number; bills: BillAnswer[]; savings: number; pays: SimPay[] };

const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const onDay = (year: number, month: number, day: number | "last") =>
  `${year}-${String(month).padStart(2, "0")}-${String(day === "last" ? lastDay(year, month) : Math.min(day, lastDay(year, month))).padStart(2, "0")}`;

function trueSchedule(pay: SimPay, from: string, to: string): string[] {
  const dates: string[] = [];
  if (pay.cadence === "weekly" || pay.cadence === "biweekly") {
    for (let date = pay.anchor; date <= to; date = addDays(date, pay.cadence === "weekly" ? 7 : 14)) if (date >= from) dates.push(date);
    return dates;
  }
  const days: readonly Payday[] = "paydayDays" in pay ? pay.paydayDays : "day" in pay ? [pay.day] : [];
  let [year, month] = from.split("-").map(Number);
  for (let i = 0; i < 14; i += 1) {
    for (const day of days) {
      const date = onDay(year, month, day);
      if (date >= from && date <= to) dates.push(date);
    }
    month += 1;
    if (month === 13) [year, month] = [year + 1, 1];
  }
  return dates.sort();
}

// When the bank posts a payday: `early` days before, then the Friday before a weekend.
function postedOn(date: string, early: number): string {
  let posted = addDays(date, -early);
  const weekday = new Date(`${posted}T00:00:00Z`).getUTCDay();
  if (weekday === 6) posted = addDays(posted, -1);
  if (weekday === 0) posted = addDays(posted, -2);
  return posted;
}

function simStream(pay: SimPay, nextDate: string): IncomeStream {
  const base = { name: "Job", familySupport: pay.familySupport ?? false, amountCents: pay.amountCents, nextDate };
  return pay.cadence === "semimonthly" ? { ...base, cadence: "semimonthly", paydayDays: pay.paydayDays } : { ...base, cadence: pay.cadence };
}

function simulate({ checking, bills, savings, pays }: Sim, from: string, days: number) {
  let balance = checking;
  const schedules = pays.map((pay) => trueSchedule(pay, addDays(from, -20), addDays(from, days + 100)));
  const out: { date: string; dailyCents: number; balance: number; paid: boolean }[] = [];
  for (let d = 0; d < days; d += 1) {
    const today = addDays(from, d);
    let paid = false;
    const income = pays.map((pay, index) => {
      for (const date of schedules[index]) {
        if (date >= from && postedOn(date, pay.early) === today) {
          balance += pay.amountCents;
          paid = true;
        }
      }
      // The detector expects the first payday not posted yet.
      return simStream(pay, schedules[index].find((date) => postedOn(date, pay.early) > today)!);
    });
    const result = planSafeToSpend({ today, accounts: [cash(Math.floor(balance))], bills, savingsMonthlyCents: savings, income, spentThisMonthCents: null });
    for (const answer of bills) {
      if (answer.dueDay !== null && datesOnDay(answer.dueDay, today, today).length > 0) balance -= answer.monthlyCents ?? 0;
    }
    const undated = bills.filter((answer) => answer.dueDay === null).reduce((sum, answer) => sum + (answer.monthlyCents ?? 0), 0);
    balance -= result.dailyCents + (undated + savings) / daysPerMonthOn(today);
    out.push({ date: today, dailyCents: result.dailyCents, balance, paid });
  }
  return out;
}

const SIMS: Sim[] = [
  // Every other Friday from Dec 11, posted a day early (early direct deposit).
  { name: "Maya, every two weeks, paid a day early", checking: 62_000, bills: [due("rent", 50_000, 1), due("phone", 4_000, 15)], savings: 5_000,
    pays: [{ amountCents: 50_000, cadence: "biweekly", anchor: "2026-12-11", early: 1 }] },
  { name: "twice a month, 1st and 15th, weekends paid Friday", checking: 40_000, bills: [due("rent", 70_000, 1), due("phone", 4_500, 20)], savings: 10_000,
    pays: [{ amountCents: 60_000, cadence: "semimonthly", paydayDays: [1, 15], early: 0 }] },
  { name: "twice a month, 15th and last, two days early", checking: 30_000, bills: [due("rent", 80_000, 1), due("phone", 4_000, 31)], savings: 0,
    pays: [{ amountCents: 60_000, cadence: "semimonthly", paydayDays: [15, "last"], early: 2 }] },
  { name: "weekly", checking: 20_000, bills: [due("rent", 50_000, 1), due("groceries", 12_000, null)], savings: 2_000,
    pays: [{ amountCents: 18_000, cadence: "weekly", anchor: "2026-12-11", early: 0 }] },
  { name: "monthly on the 1st, weekends paid Friday", checking: 90_000, bills: [due("rent", 70_000, 1), due("phone", 4_000, 10)], savings: 5_000,
    pays: [{ amountCents: 100_000, cadence: "monthly", day: 1, early: 0 }] },
  { name: "monthly family money and a biweekly job", checking: 80_000, bills: [due("rent", 65_000, 5), due("tuition", 25_000, null)], savings: 5_000,
    pays: [
      { amountCents: 60_000, cadence: "monthly", day: 28, early: 0, familySupport: true },
      { amountCents: 25_000, cadence: "biweekly", anchor: "2026-12-18", early: 0 },
    ] },
];

describe("properties over six months", () => {
  it.each(SIMS)("$name: spending exactly the number never takes a day below $0", (sim) => {
    for (const day of simulate(sim, "2026-12-04", 182)) expect(day.balance, day.date).toBeGreaterThanOrEqual(-1e-6);
  });

  it.each(SIMS)("$name: with no new money, the number never moves more than $3 overnight", (sim) => {
    const days = simulate(sim, "2026-12-04", 182);
    for (let d = 1; d < days.length; d += 1) {
      if (days[d].paid) continue;
      expect(Math.abs(days[d].dailyCents - days[d - 1].dailyCents), days[d].date).toBeLessThanOrEqual(300);
    }
  });

  it.each(SIMS)("$name: on a payday the number only rises, and by the most measured", (sim) => {
    // Measured, not chosen: a paycheck can lift a number the look-ahead was
    // holding down. The biggest rise in these six months is $4.07, the family
    // money and library student on Dec 18 ($0.86 to $4.93, their pace), after
    // starting with $800 and rent of $650 on Dec 5.
    const days = simulate(sim, "2026-12-04", 182);
    for (let d = 1; d < days.length; d += 1) {
      if (!days[d].paid) continue;
      const change = days[d].dailyCents - days[d - 1].dailyCents;
      expect(change, days[d].date).toBeGreaterThanOrEqual(-300);
      expect(change, days[d].date).toBeLessThanOrEqual(407);
    }
  });

  it("with no income the number is $0 every day, however much cash", () => {
    // No money comes in, so nothing is spread: the cash is a cushion.
    const sim: Sim = { name: "no income", checking: 400_000, bills: [due("rent", 60_000, 1), due("phone", 4_000, 12)], savings: 5_000, pays: [] };
    const days = simulate(sim, "2026-12-04", 182);
    for (const day of days.slice(0, LOOKAHEAD_DAYS)) expect(day.balance, day.date).toBeGreaterThanOrEqual(-1e-6);
    for (const day of days) expect(day.dailyCents, day.date).toBe(0);
  });

  it("random students: never below $0 when the first day can be covered", () => {
    let seed = 7;
    const random = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648);
    const pick = <T,>(values: readonly T[]) => values[Math.floor(random() * values.length)];
    let checked = 0;
    for (let run = 0; run < 80; run += 1) {
      const cadence = pick(["weekly", "biweekly", "semimonthly", "monthly"] as const);
      const amountCents = 10_000 + Math.floor(random() * 90_000);
      const from = addDays("2026-11-01", Math.floor(random() * 120));
      const early = pick([0, 0, 1, 2] as const);
      const pay: SimPay =
        cadence === "semimonthly"
          ? { amountCents, cadence, paydayDays: pick([[1, 15], [15, "last"], [5, 20]] as const), early }
          : cadence === "monthly"
            ? { amountCents, cadence, day: 1 + Math.floor(random() * 28), early }
            : { amountCents, cadence, anchor: addDays(from, -Math.floor(random() * (cadence === "weekly" ? 7 : 14))), early };
      const monthly = amountCents * PAYCHECKS_PER_MONTH[cadence];
      const sim: Sim = {
        name: `run ${run} (${cadence}, ${early} early)`,
        checking: Math.floor(random() * 150_000),
        bills: [due("rent", Math.floor(monthly * (0.3 + random() * 0.4)), 1 + Math.floor(random() * 31)), due("phone", 4_000, 1 + Math.floor(random() * 28))],
        savings: Math.floor(random() * 0.1 * monthly),
        pays: [pay],
      };
      const first = simulate(sim, from, 1)[0];
      if (first.dailyCents === 0) continue;
      checked += 1;
      for (const day of simulate(sim, from, 150)) expect(day.balance, `${sim.name} ${day.date}`).toBeGreaterThanOrEqual(-1e-6);
    }
    expect(checked).toBeGreaterThan(30);
  });
});

describe("incomeStreams", () => {
  it("keeps income suggestions and their schedule, never bills", () => {
    expect(
      incomeStreams([
        { key: "a", accountId: "chk", name: "Payroll", kind: "income", amountCents: 60_000, lowestCents: 58_000, nextDate: "2026-12-15", occurrences: 6, cadence: "semimonthly", paydayDays: [1, 15] },
        { key: "b", accountId: "chk", name: "Family support", kind: "income", familySupport: true, amountCents: 30_000, lowestCents: 30_000, nextDate: "2027-01-01", occurrences: 3, cadence: "monthly" },
        { key: "c", accountId: "chk", name: "Netflix", kind: "bill", amountCents: 1_500, lowestCents: 1_500, nextDate: "2026-12-20", occurrences: 3, cadence: "monthly" },
      ]),
    ).toEqual([
      // Counted at the lowest; the typical (median) paycheck rides along for
      // matching a pending deposit, and the key for the student's answers (Dec 7).
      { key: "a", name: "Payroll", familySupport: false, amountCents: 58_000, typicalCents: 60_000, nextDate: "2026-12-15", cadence: "semimonthly", paydayDays: [1, 15] },
      { key: "b", name: "Family support", familySupport: true, amountCents: 30_000, typicalCents: 30_000, nextDate: "2027-01-01", cadence: "monthly" },
    ]);
  });
});

// Walk, Dec 4: rent sent by Zelle is not one of the reading's five bills, so
// "Looks right" left it out and the number was $30.59 a day instead of
// $9.21. The detector found it as a monthly bill; the planner now counts
// every monthly bill found that no answer covers.
describe("bills found in the bank", () => {
  const zelleRent: FoundBill = { name: "Recurring payment", amountCents: 65_000, nextDate: "2027-01-01", categoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" };
  const spotify: FoundBill = { name: "Spotify", amountCents: 1_200, nextDate: "2026-12-14", categoryDetailed: "ENTERTAINMENT_MUSIC_AND_AUDIO" };
  const job: IncomeStream = { name: "Campus Dining", familySupport: false, amountCents: 60_000, cadence: "biweekly", nextDate: "2026-12-11" };
  const groceries: BillAnswer = { bill: "groceries", coveredBy: "me", monthlyCents: 27_000, dueDay: null };

  it("only monthly bills: weekly and every-two-weeks habits are left to the number", () => {
    expect(
      foundBillsFrom([
        { key: "a", accountId: "chk", name: "Recurring payment", kind: "bill", amountCents: 65_000, lowestCents: 65_000, nextDate: "2027-01-01", occurrences: 5, cadence: "monthly", categoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" },
        { key: "b", accountId: "chk", name: "Trader Joe's", kind: "bill", amountCents: 5_500, lowestCents: 5_000, nextDate: "2026-12-08", occurrences: 16, cadence: "weekly" },
        { key: "c", accountId: "chk", name: "Campus Dining", kind: "income", amountCents: 60_000, lowestCents: 60_000, nextDate: "2026-12-11", occurrences: 9, cadence: "biweekly" },
      ]),
    ).toEqual([zelleRent]);
  });

  it("the walk's student: $1,200 pay − $270 groceries − $650 Zelle rent − $12 Spotify = $268 a month, $8.64 a day", () => {
    const result = plan({ today: "2026-12-04", accounts: [cash(64_000), { kind: "card", counted: false, balanceCents: 31_000 }], bills: [groceries], income: [job], foundBills: [zelleRent, spotify] });
    // 26,800 ÷ 31 = 864.5¢.
    expect(result).toMatchObject({ foundBillsMonthlyCents: 66_200, leftMonthlyCents: 26_800, paceDailyCents: 864 });
    expect(result.foundBills).toEqual([
      { name: "Recurring payment", amountCents: 65_000, nextDate: "2027-01-01" },
      { name: "Spotify", amountCents: 1_200, nextDate: "2026-12-14" },
    ]);
    // The look-ahead takes Spotify on Dec 14 and Jan 14 and rent on Jan 1.
    expect(result.heldInWindowCents).toBeGreaterThanOrEqual(65_000 + 2 * 1_200);
    expect(result.dailyCents).toBeLessThanOrEqual(864);
  });

  it("is the answered bill when the student answered for it: by category, or within 10% and 5 days", () => {
    const rent = due("rent", 65_000, 1);
    expect(uncoveredFoundBills([zelleRent], [rent])).toEqual([]);
    // $680 on the 3rd is still the $650 rent due the 1st. $800 on the 1st is
    // rent too, counted once at $800 (coverFoundBills, audit of Dec 6); $800
    // on the 15th is not rent.
    expect(uncoveredFoundBills([{ ...zelleRent, amountCents: 68_000, nextDate: "2027-01-03" }], [rent])).toEqual([]);
    expect(uncoveredFoundBills([{ ...zelleRent, amountCents: 80_000 }], [rent])).toEqual([]);
    expect(uncoveredFoundBills([{ ...zelleRent, amountCents: 80_000, nextDate: "2027-01-15" }], [rent])).toHaveLength(1);
    // Day 30 and day 2 are 3 days apart around the month's end.
    expect(uncoveredFoundBills([{ ...zelleRent, nextDate: "2026-12-30" }], [due("rent", 65_000, 2)])).toEqual([]);
    // The phone bill on its own category, even at another amount (the student pays $80 and is paid back half).
    const verizon: FoundBill = { name: "Verizon", amountCents: 8_000, nextDate: "2026-12-20", categoryDetailed: "RENT_AND_UTILITIES_TELEPHONE" };
    expect(uncoveredFoundBills([verizon], [{ bill: "phone", coveredBy: "split", monthlyCents: 4_000, dueDay: 20 }])).toEqual([]);
    // Family covering the phone is still an answer for it.
    expect(uncoveredFoundBills([verizon], [{ bill: "phone", coveredBy: "family", monthlyCents: null, dueDay: null }])).toEqual([]);
    // One answer covers one found bill: two $650 payments are one rent and one more bill.
    expect(uncoveredFoundBills([zelleRent, { ...zelleRent, name: "Other" }], [rent])).toHaveLength(1);
  });

  it("a found bill already late is kept back today, and names itself when it holds the number down", () => {
    const result = plan({ today: "2026-12-04", accounts: [cash(70_000)], income: [job], foundBills: [{ ...zelleRent, nextDate: "2026-12-02" }] });
    // Held today, named by the day it was due: "Keeping $650 for a payment due Dec 2".
    expect(result.protecting).toEqual({ kind: "found", name: "Recurring payment", amountCents: 65_000, date: "2026-12-02" });
    expect(result.limitedBy).toBe("safety");
    expect(planHeadline(result)).toBe("Keeping $650 for a payment due Dec 2");
  });

  it("spending this month leaves out payments of found bills, which the pace already budgets", () => {
    const rows: MonthTransaction[] = [
      { postedOn: "2026-12-01", amountCents: 65_000, category: "TRANSFER_OUT", categoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", inSpending: true },
      { postedOn: "2026-12-02", amountCents: 1_800, category: "FOOD_AND_DRINK", categoryDetailed: "FOOD_AND_DRINK_RESTAURANT", inSpending: true },
    ];
    expect(spentThisMonth(rows, [], [zelleRent])).toBe(1_800);
    expect(spentThisMonth(rows, [], [])).toBe(66_800);
  });

  it("adding a found bill never raises the number", () => {
    for (const balance of [0, 20_000, 64_000, 300_000, 1_550_000]) {
      const base = plan({ today: "2026-12-04", accounts: [cash(balance)], bills: [groceries], income: [job] });
      const more = plan({ today: "2026-12-04", accounts: [cash(balance)], bills: [groceries], income: [job], foundBills: [zelleRent, spotify] });
      expect(more.dailyCents, String(balance)).toBeLessThanOrEqual(base.dailyCents);
    }
  });
});

// Audit of #191 (Dec 4): one test per finding fixed in the planner.
describe("audit of #191", () => {
  // Maya: $500 every other Friday (next Jan 8), rent $500 on the 1st, phone
  // $40 on the 15th, $50 a month saved. Dec 31 with $560 the number is $5.88,
  // keeping rent. Rent posts on Jan 1, leaving $54.12.
  const maya = (today: string, checking: number, payments: Payment[] = []) =>
    plan({
      today,
      accounts: [cash(checking)],
      bills: [due("rent", 50_000, 1), due("phone", 4_000, 15)],
      savingsMonthlyCents: 5_000,
      income: [{ name: "Campus cafe", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate: "2027-01-08" }],
      payments,
    });
  const zelle = (postedOn: string, amountCents: number): Payment => ({ postedOn, amountCents, category: "TRANSFER_OUT", categoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" });

  it("rent day after rent posted: not kept back a second time, so the days run smooth", () => {
    const rentPaid = [{ postedOn: "2027-01-01", amountCents: 50_000, category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_RENT" }];
    const before = maya("2026-12-31", 56_000);
    const rentDay = maya("2027-01-01", 5_412, rentPaid);
    const after = maya("2027-01-02", 5_412, rentPaid);
    expect(before.dailyCents).toBe(588);
    // Jan 1 to Jan 7, 7 days, the goal 5,000 ÷ 31 = 161.29¢ a day: 5,412 ÷ 7
    // − 161.29 = 611.9¢. Jan 2, 6 days: 5,412 ÷ 6 − 161.29 = 740.7¢.
    expect(rentDay).toMatchObject({ dailyCents: 611, protecting: { kind: "payday", date: "2027-01-08" } });
    expect(after.dailyCents).toBe(740);
    // Without the posted payment it cannot know, and keeps rent back.
    expect(maya("2027-01-01", 5_412).dailyCents).toBe(0);
  });

  it("rent paid three days early by Zelle is not kept back again until its due day", () => {
    // Dec 29: $500 sent, $60 left. Dec 29 to Jan 7 is 10 days: 6,000 ÷ 10 − 161.29 = 438.7¢.
    expect(maya("2026-12-29", 6_000, [zelle("2026-12-29", 50_000)]).dailyCents).toBe(438);
    // Two halves (Zelle's daily limit) are the rent too.
    expect(maya("2026-12-29", 6_000, [zelle("2026-12-28", 25_000), zelle("2026-12-29", 25_000)]).dailyCents).toBe(438);
    // A transfer more than 10% off, or more than 10 days before the 1st (rent's
    // early window, audit of Dec 6), is not rent.
    expect(maya("2026-12-29", 6_000, [zelle("2026-12-29", 30_000)]).dailyCents).toBe(0);
    expect(maya("2026-12-29", 6_000, [zelle("2026-12-21", 50_000)]).dailyCents).toBe(0);
    // $500 moved to the student's own savings is not rent.
    expect(maya("2026-12-29", 6_000, [{ ...zelle("2026-12-29", 50_000), categoryDetailed: "TRANSFER_OUT_SAVINGS" }]).dailyCents).toBe(0);
    // A $30 parking charge (the car's own category) never pays a $300 car payment.
    const car = plan({
      today: "2026-12-04", accounts: [cash(32_000)], bills: [due("car", 30_000, 5)],
      income: [{ name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate: "2026-12-11" }],
      payments: [{ postedOn: "2026-12-03", amountCents: 3_000, category: "TRANSPORTATION", categoryDetailed: "TRANSPORTATION_PARKING" }],
    });
    expect(car.protecting).toMatchObject({ kind: "bill", bill: "car", date: "2026-12-05" });
  });

  it("a found bill paid on its date is not kept back again", () => {
    const spotify: FoundBill = { name: "Spotify", amountCents: 1_200, nextDate: "2026-12-14", categoryDetailed: "ENTERTAINMENT_MUSIC_AND_AUDIO" };
    const input = { today: "2026-12-14", accounts: [cash(1_000)], income: [{ name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly" as const, nextDate: "2026-12-18" }], foundBills: [spotify] };
    expect(plan(input).heldInWindowCents).toBeGreaterThanOrEqual(2 * 1_200);
    const paid = plan({ ...input, payments: [{ postedOn: "2026-12-14", amountCents: 1_200, category: "ENTERTAINMENT", categoryDetailed: "ENTERTAINMENT_MUSIC_AND_AUDIO" }] });
    expect(paid.heldInWindowCents).toBe(plan(input).heldInWindowCents - 1_200);
  });

  it("a payday on the 28th, seen in February, stays on the 28th in March", () => {
    const job: IncomeStream = { name: "Office", familySupport: false, amountCents: 150_000, cadence: "monthly", nextDate: "2027-02-28" };
    expect(paydaysBetween(job, "2027-02-10", "2027-04-30")).toEqual(["2027-02-28", "2027-03-28", "2027-04-28"]);
    // The detector decides "last" from every paycheck seen: the 28th stays the 28th...
    const pay = (dates: string[]) =>
      dates.map((posted_on): RecurringTransaction => ({ transaction_id: posted_on, account_id: "chk", posted_on, amount_cents: -150_000, pending: false, category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: "Office" }));
    const on28 = incomeStreams(detectRecurringTransactions(pay(["2026-11-28", "2026-12-28", "2027-01-28"]), "2027-02-10"));
    expect(on28).toMatchObject([{ cadence: "monthly", paydayDay: 28, nextDate: "2027-02-28" }]);
    expect(paydaysBetween(on28[0], "2027-02-10", "2027-04-30")).toEqual(["2027-02-28", "2027-03-28", "2027-04-28"]);
    // ...and a payer on the last day stays on the last day.
    const last = incomeStreams(detectRecurringTransactions(pay(["2026-09-30", "2026-10-31", "2026-11-30"]), "2026-12-10"));
    expect(last).toMatchObject([{ cadence: "monthly", paydayDay: "last" }]);
    expect(paydaysBetween(last[0], "2026-12-10", "2027-02-28")).toEqual(["2026-12-31", "2027-01-31", "2027-02-28"]);
  });

  it("a pending deposit goes to the stream it is closest to, whatever the order", () => {
    // Job $500 and Mom $400, both due Dec 11; Mom's $400 is pending.
    const job: IncomeStream = { name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate: "2026-12-11" };
    const mom: IncomeStream = { name: "Mom", familySupport: true, amountCents: 40_000, cadence: "biweekly", nextDate: "2026-12-11" };
    const pending = [{ posted_on: "2026-12-10", amount_cents: -40_000 }];
    for (const streams of [[job, mom], [mom, job]]) {
      const moved = withPendingPaychecks(streams, pending);
      expect(moved.find((s) => s.name === "Mom")!.nextDate).toBe("2026-12-25");
      expect(moved.find((s) => s.name === "Job")!.nextDate).toBe("2026-12-11");
    }
    // One deposit moves one stream, even when two match it equally.
    expect(withPendingPaychecks([job, { ...job, name: "Job 2" }], [{ posted_on: "2026-12-11", amount_cents: -50_000 }]).filter((s) => s.nextDate !== "2026-12-11")).toHaveLength(1);
  });

  it("groceries saved with day 31 (older readings) are spread through the month, as Today shows them", () => {
    const income = [{ name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly" as const, nextDate: "2026-12-11" }];
    const legacy = plan({ today: "2026-12-04", accounts: [cash(20_000)], bills: [{ bill: "groceries", coveredBy: "me", monthlyCents: 40_000, dueDay: 31 }], income });
    const spread = plan({ today: "2026-12-04", accounts: [cash(20_000)], bills: [{ bill: "groceries", coveredBy: "me", monthlyCents: 40_000, dueDay: null }], income });
    expect(legacy).toEqual(spread);
  });

  it("unticking an overdrawn account never raises the number: a bank balance below $0 always counts", () => {
    const income = [{ name: "Job", familySupport: false, amountCents: 100_000, cadence: "biweekly" as const, nextDate: "2026-12-11" }];
    const counted = plan({ today: "2026-12-04", accounts: [{ kind: "cash", counted: true, balanceCents: -17_129 }, cash(50_000)], income });
    const unticked = plan({ today: "2026-12-04", accounts: [{ kind: "cash", counted: false, balanceCents: -17_129 }, cash(50_000)], income });
    expect(unticked).toEqual(counted);
    expect(counted.cashCents).toBe(32_871);
    // An unticked savings account above $0 still does not count.
    expect(plan({ today: "2026-12-04", accounts: [{ kind: "other", counted: false, balanceCents: 90_000 }], income }).cashCents).toBe(0);
  });

  it("never gives the same payday twice (semimonthly days that collide)", () => {
    const semi = (paydayDays: readonly [Payday, Payday], nextDate: string): IncomeStream => ({ name: "x", familySupport: false, amountCents: 1_000, cadence: "semimonthly", paydayDays, nextDate });
    for (const [days, next] of [[[15, 15], "2026-12-15"], [[30, "last"], "2027-01-30"], [[29, "last"], "2027-01-29"]] as const) {
      const dates = paydaysBetween(semi(days, next), "2027-01-01", "2027-03-31");
      expect(new Set(dates).size, JSON.stringify(days)).toBe(dates.length);
    }
  });

  it("a non-finite input never gives a non-finite number", () => {
    const base: PlanInput = { today: "2026-12-04", accounts: [cash(100_000)], bills: [], savingsMonthlyCents: 0, income: [], spentThisMonthCents: null };
    for (const variant of [{ savingsMonthlyCents: NaN }, { accounts: [cash(NaN)] }, { bills: [due("rent", Infinity, 1)] }, { spentThisMonthCents: NaN }] as Partial<PlanInput>[]) {
      const result = planSafeToSpend({ ...base, ...variant });
      for (const [key, value] of Object.entries(result)) if (typeof value === "number") expect(Number.isFinite(value), `${JSON.stringify(variant)} ${key}`).toBe(true);
    }
  });

  it("over pace: rent sent as two Zelle halves, or next month's rent sent early, is not spending", () => {
    const tx = (postedOn: string, amountCents: number): MonthTransaction => ({ postedOn, amountCents, category: "TRANSFER_OUT", categoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", inSpending: true });
    expect(spentThisMonth([tx("2026-12-01", 60_000), tx("2026-12-02", 60_000)], [due("rent", 120_000, 1)])).toBe(0);
    expect(spentThisMonth([tx("2026-12-01", 65_000), tx("2026-12-29", 65_000)], [due("rent", 65_000, 1)])).toBe(0);
    // A third payment in the month is still spending, and so are two small transfers.
    expect(spentThisMonth([tx("2026-12-01", 65_000), tx("2026-12-15", 65_000), tx("2026-12-29", 65_000)], [due("rent", 65_000, 1)])).toBe(65_000);
    expect(spentThisMonth([tx("2026-12-01", 20_000), tx("2026-12-02", 20_000)], [due("rent", 120_000, 1)])).toBe(40_000);
  });
});

// Ben, Dec 6: the line under the number named rent even when rent was not what
// held it down, and the step from pace to the number was not shown.
describe("what the look-ahead shows and names", () => {
  // $2,000 every two weeks (next Dec 14) = $4,000 a month; rent $50 on the 7th;
  // saves $1,500. Left = 4,000 − 50 − 1,500 = $2,450; pace = 245,000 ÷ 31 =
  // 7,903.2¢. Cash $1,000. Through Dec 13 (10 days): 100,000 − 5,000 −
  // 10 × 4,838.71 (the goal a day, 150,000 ÷ 31) = 46,612.9¢ → $46.61 a day,
  // under the pace.
  const input = {
    today: "2026-12-04",
    accounts: [cash(100_000)],
    bills: [due("rent", 5_000, 7)],
    savingsMonthlyCents: 150_000,
    income: [{ name: "Job", familySupport: false, amountCents: 200_000, cadence: "biweekly" as const, nextDate: "2026-12-14" }],
  };

  it("names the savings goal, not a small bill the cash covers easily", () => {
    const result = plan(input);
    expect(result.limitedBy).toBe("safety");
    expect(result.dailyCents).toBe(4_661);
    // Without the goal, (100,000 − 5,000) ÷ 10 = $95 a day, over the pace: rent is not the reason.
    expect(result.protecting).toEqual({ kind: "savings", amountCents: 150_000 });
  });

  it("shows the cash side to the tightest day, and its rows add up to the number", () => {
    const { lookAhead, dailyCents, cashCents, cardCents } = plan(input);
    expect(lookAhead).toEqual({ through: "2026-12-13", days: 10, payInCents: 0, billsCents: 5_000, setAsideCents: 48_388, leftCents: 46_612 });
    expect(cashCents - cardCents + lookAhead!.payInCents - lookAhead!.billsCents - lookAhead!.setAsideCents).toBe(lookAhead!.leftCents);
    expect(Math.floor(lookAhead!.leftCents / lookAhead!.days)).toBe(dailyCents);
  });

  it("still names the bill when the bill is what holds the number down", () => {
    // Rent $900 on the 7th: (100,000 − 90,000) ÷ 10 = $10 a day, under the pace even with nothing set aside.
    const result = plan({ ...input, bills: [due("rent", 90_000, 7)] });
    expect(result.protecting).toEqual({ kind: "bill", bill: "rent", amountCents: 90_000, date: "2026-12-07" });
  });

  it("has no look-ahead working when the pace is the number", () => {
    const result = plan({ ...input, accounts: [cash(5_000_000)] });
    expect(result.limitedBy).toBe("pace");
    expect(result.lookAhead).toBeNull();
  });
});

// Audit of Dec 6, findings 2 and 3: rent sent early by transfer, or for more
// than the student answered, was counted twice.
describe("rent sent early or for more than answered is counted once", () => {
  const job: IncomeStream = { name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate: "2026-12-11" };
  const rentZelle = (amountCents: number, nextDate: string): FoundBill => ({ name: "Recurring payment", amountCents, nextDate, categoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" });
  const zelle = (postedOn: string, amountCents: number): Payment => ({ postedOn, amountCents, category: "TRANSFER_OUT", categoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" });

  it("is measured on the real calendar: Feb 26 is 3 days before Mar 1, not 6", () => {
    // Before, |26 − 1| = 25 and 31 − 25 = 6 days apart, over 5: counted again.
    expect(uncoveredFoundBills([rentZelle(50_000, "2027-02-26")], [due("phone", 50_000, 1)])).toEqual([]);
  });

  it("rent sent by Zelle 8 days before the 1st is the rent; a phone bill 8 days early is not", () => {
    // Dec 24 is 8 days before Jan 1: inside rent's 10 days, outside other bills' 5.
    expect(uncoveredFoundBills([rentZelle(50_000, "2026-12-24")], [due("rent", 50_000, 1)])).toEqual([]);
    expect(uncoveredFoundBills([rentZelle(50_000, "2026-12-24")], [due("phone", 50_000, 1)])).toHaveLength(1);
    // The audit's student: $1,000 pay − $500 rent − $50 saved = $450, 45,000 ÷ 31 = 1,451.6¢ a day.
    // Before, the Zelle was a second $500 bill: −$50 a month and $0 a day.
    const result = plan({ today: "2026-12-05", accounts: [cash(80_000)], bills: [due("rent", 50_000, 1)], savingsMonthlyCents: 5_000, income: [job], foundBills: [rentZelle(50_000, "2026-12-24")] });
    expect(result).toMatchObject({ foundBillsMonthlyCents: 0, leftMonthlyCents: 45_000, paceDailyCents: 1_451 });
  });

  it("rent sent 7 days early is not kept back again on the 1st, nor spending this month", () => {
    // $500 rent on the 1st sent Dec 25, $560 left, next pay Jan 8. Pace
    // (100,000 − 50,000) ÷ 31 = 1,612.9¢. Dec 25 to Jan 7 (14 days):
    // 56,000 ÷ 14 = 4,000¢, over the pace, so the pace.
    const input = { today: "2026-12-25", accounts: [cash(56_000)], bills: [due("rent", 50_000, 1)], income: [{ ...job, nextDate: "2027-01-08" }] };
    expect(plan({ ...input, payments: [zelle("2026-12-25", 50_000)] }).dailyCents).toBe(1_612);
    // Without the payment it keeps rent back: (56,000 − 50,000) ÷ 14 = 428.5¢.
    expect(plan(input).dailyCents).toBe(428);
    const tx: MonthTransaction = { postedOn: "2026-11-23", amountCents: 50_000, category: "TRANSFER_OUT", categoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", inSpending: true };
    // Nov 23 is 8 days before Dec 1: December's rent, not November spending.
    expect(spentThisMonth([tx], [due("rent", 50_000, 1)])).toBe(0);
  });

  it("rent answered as $500 with a $650 Zelle each 1st (rent and utilities) is $650 once, not $1,150", () => {
    const bills = [due("rent", 50_000, 1)];
    const found = [rentZelle(65_000, "2027-01-01")];
    // $1,000 pay − $650 = $350 a month, 35,000 ÷ 31 = 1,129.0¢ a day. Before: $500 answered
    // plus a $650 found bill, −$150 a month and $0 a day.
    const result = plan({ today: "2026-12-05", accounts: [cash(200_000)], bills, income: [job], foundBills: found });
    expect(result).toMatchObject({ billsMonthlyCents: 65_000, foundBillsMonthlyCents: 0, foundBills: [], leftMonthlyCents: 35_000, paceDailyCents: 1_129 });
    // The $650 payment on Jan 1 pays it: Jan 1 with $100 left and pay Jan 8 is
    // not held for rent again. 10,000 ÷ 7 = 1,428.5¢, over the pace: the pace.
    expect(plan({ today: "2027-01-01", accounts: [cash(10_000)], bills, income: [{ ...job, nextDate: "2027-01-08" }], foundBills: found, payments: [zelle("2027-01-01", 65_000)] }).dailyCents).toBe(1_129);
    // Over pace this month: the $650 is the rent, not spending.
    expect(spentThisMonth([{ postedOn: "2026-12-01", amountCents: 65_000, category: "TRANSFER_OUT", categoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", inSpending: true }], bills, found)).toBe(0);
    // A $300 transfer on the 1st is less than the rent: its own bill, as before.
    expect(uncoveredFoundBills([rentZelle(30_000, "2027-01-01")], bills)).toHaveLength(1);
  });
});
