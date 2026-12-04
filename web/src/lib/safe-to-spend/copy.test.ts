// Created with Claude Code (2026-12-04). The line under the number never
// contradicts it (review of #191: "$0 a day" over "From your pay").
import { describe, expect, it } from "vitest";

import { planHeadline, planNotes } from "./copy";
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
