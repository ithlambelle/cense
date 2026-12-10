// Created with Claude Code (2026-12-08). Penny explains safe to spend (audit
// M3): which typed questions she answers that way, and what she says.
import { describe, expect, it } from "vitest";

import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import { pennyReplySchema } from "@/lib/api/penny";
import { PLAN_COPY, planHeadline } from "@/lib/safe-to-spend/copy";
import { planSafeToSpend, type IncomeStream, type PlanInput } from "@/lib/safe-to-spend/plan";

import { isCrisis } from "./crisis";
import { asksAboutSafeToSpend, generalSafeToSpend, planPoints, SAFE_TO_SPEND_PENNY_COPY, yourSafeToSpend } from "./safe-to-spend";
import { PENNY_TEST_SET } from "./test-set";

const job = (nextDate: string): IncomeStream => ({ name: "Job", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate });
const plan = (input: Partial<PlanInput>) =>
  planSafeToSpend({ today: "2026-12-04", accounts: [], bills: [], savingsMonthlyCents: 0, income: [], spentThisMonthCents: null, ...input });
const cash = (balanceCents: number) => ({ kind: "cash" as const, counted: true, balanceCents });

// GET /safe-to-spend's shape, with only what Penny reads filled in.
function safeToSpend(fields: Partial<SafeToSpend>): SafeToSpend {
  return {
    institutionName: "Bank",
    status: "active",
    linkedAt: "2026-11-01T00:00:00Z",
    refreshedAt: null,
    answered: true,
    banks: [],
    accounts: [],
    bills: [],
    setAsideCents: 0,
    cashCents: 0,
    cardCents: 0,
    billsCents: 0,
    leftCents: 0,
    days: 30,
    dailyCents: 0,
    ...fields,
  } as SafeToSpend;
}

describe("asksAboutSafeToSpend", () => {
  it.each([
    "Why is my safe to spend $0?",
    "why is my safe to spend 0",
    "Why is my safe-to-spend zero",
    "why did my number go down",
    "why is it so low",
    "Why is it $0?",
    "what is safe to spend",
    "What’s safe to spend?",
    "How is safe to spend calculated?",
    "how does safe to spend work",
    "what does safe to spend mean",
    "my safe to spend is $0??",
    "why is my daily amount lower today",
  ])("answers %j", (question) => {
    expect(asksAboutSafeToSpend(question)).toBe(true);
  });

  it.each([
    // Whether spending is wise, or what to do: the model's to answer or decline.
    "Is it safe to spend money on a credit card?",
    "How much is safe to spend on rent?",
    "is $10 safe to spend on food",
    "what should I spend my safe to spend on",
    "Can I afford concert tickets with my safe to spend?",
    "how can I raise my safe to spend",
    // Another number.
    "why is my credit score so low",
    "why is my interest rate so low",
    "why is my balance $0",
    "what is the number for the crisis line",
    "what is it",
    "why is it so expensive",
  ])("leaves %j to the model", (question) => {
    expect(asksAboutSafeToSpend(question)).toBe(false);
  });

  it("matches none of Penny's test set, so no checked answer or decline changes", () => {
    expect(PENNY_TEST_SET.filter((test) => asksAboutSafeToSpend(test.question)).map((test) => test.question)).toEqual([]);
  });

  it("never comes before the crisis check: a crisis question about the number is still a crisis", () => {
    // The route checks isCrisis first; both match, and the 988 line wins.
    expect(isCrisis("why is my safe to spend $0, I want to die")).toBe(true);
  });
});

describe("planPoints", () => {
  it("with no paycheck found, says so and that it stays at $0", () => {
    const result = plan({ accounts: [cash(90_000)] });
    expect(result.dailyCents).toBe(0);
    expect(planPoints(result)).toEqual(["We couldn’t find your paycheck", SAFE_TO_SPEND_PENNY_COPY.noIncome]);
  });

  it("names the bill held before payday, its amount and the next pay", () => {
    const result = plan({ accounts: [cash(70_000)], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 65_000, dueDay: 10 }], income: [job("2026-12-18")] });
    expect(result.limitedBy).toBe("safety");
    expect(planPoints(result)).toEqual(["Keeping $650 for rent on Dec 10", "Kept back through Dec 17: $650 in bills due", "Next pay: Dec 18"]);
  });

  it("says bills and savings are more than pay, as Home does", () => {
    const result = plan({ accounts: [cash(500_000)], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 120_000, dueDay: 1 }], income: [job("2026-12-11")] });
    expect(result.dailyCents).toBe(0);
    expect(planPoints(result)).toEqual(["Bills and savings are more than your pay", "Next pay: Dec 11"]);
  });

  it("on the pace, gives what is still to spend this month and what has been spent", () => {
    const result = plan({ accounts: [cash(500_000)], income: [job("2026-12-11")], spentThisMonthCents: 60_000 });
    expect(planHeadline(result)).toBe(PLAN_COPY.fromPay);
    // $1,000 a month is December's spending money (no 30.4): $1,000 − $600 = $400 for the 28 days left.
    expect(planPoints(result)).toEqual(["Still to spend in December: $400 for 28 days", "Spent so far this month: $600 of $1,000", "Next pay: Dec 11"]);
  });

  it("does not name a payday twice, and keeps to three points", () => {
    const result = plan({ accounts: [cash(2_000)], savingsMonthlyCents: 5_000, income: [job("2026-12-14")] });
    const points = planPoints(result);
    expect(points[0]).toBe("Making your cash last until money comes in on Dec 14");
    expect(points.some((point) => point.startsWith("Next pay"))).toBe(false);
    expect(points).toHaveLength(3);
  });
});

describe("Penny's safe to spend replies", () => {
  it("answers from the student's own plan, with the way to How it adds up", () => {
    const result = plan({ accounts: [cash(90_000)] });
    const reply = yourSafeToSpend(safeToSpend({ plan: result, dailyCents: result.dailyCents }));
    expect(reply).toEqual({
      kind: "explained",
      id: "safe-to-spend",
      text: "Safe to spend is what’s left for each day after bills and savings. Yours today is $0.",
      points: ["We couldn’t find your paycheck", "Until pay is counted, it stays at $0."],
      link: { href: "/safe-to-spend", label: "See how it adds up" },
    });
    expect(pennyReplySchema.safeParse(reply).success).toBe(true);
  });

  it("explains today's model (no plan) by its parts", () => {
    const reply = yourSafeToSpend(safeToSpend({ cashCents: 40_000, cardCents: 5_000, billsCents: 65_000, setAsideCents: 2_000, dailyCents: 0 }));
    expect(reply.points).toEqual(["Everyday cash: $400", "Bills due in 30 days: $650", "Also kept back: $50 on cards and $20 savings goal"]);
  });

  it("explains how it works when the student's numbers cannot be read", () => {
    const reply = generalSafeToSpend(true);
    expect(reply.id).toBe("safe-to-spend-general");
    expect(reply.points).toHaveLength(3);
    expect(reply.link).toEqual({ href: "/safe-to-spend", label: "Open Your money" });
    expect(generalSafeToSpend(false).link).toBeNull();
    expect(pennyReplySchema.safeParse(reply).success).toBe(true);
  });

  it("keeps the general copy short, plain and free of advice", () => {
    for (const line of [SAFE_TO_SPEND_PENNY_COPY.what, ...SAFE_TO_SPEND_PENNY_COPY.general, SAFE_TO_SPEND_PENNY_COPY.noIncome]) {
      expect(line.split(" ").length, line).toBeLessThanOrEqual(16);
      expect(line, line).not.toMatch(/[—–;~]|\bshould\b/i);
    }
  });
});
