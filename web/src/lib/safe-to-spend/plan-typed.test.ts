// Created with Claude Code (2026-12-08). Numbers typed on Your money's This
// month count in safe to spend (Ben, Dec 8, option 2: "what you type is what
// it uses"): typed income replaces the income counted, from the day it was
// typed; a typed need line replaces what the pace counts on that line; typed
// wants change nothing; bills with a due date are still kept back on their
// dates.
import { describe, expect, it } from "vitest";

import type { BillAnswer } from "./compute";
import { typedNeedsLine } from "./copy";
import { planSafeToSpend, typedNeedsAdjust, type IncomeStream, type PlanInput } from "./plan";

const cash = (balanceCents: number) => ({ kind: "cash" as const, counted: true, balanceCents });
const due = (bill: BillAnswer["bill"], monthlyCents: number, dueDay: number | null): BillAnswer => ({ bill, coveredBy: "me", monthlyCents, dueDay });
const plan = (input: Partial<PlanInput> & Pick<PlanInput, "today">) =>
  planSafeToSpend({ accounts: [], bills: [], savingsMonthlyCents: 0, income: [], spentThisMonthCents: null, ...input });
const job: IncomeStream = { name: "Campus cafe", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate: "2026-12-11" };
const MAYA_BILLS = [due("rent", 50_000, 1), due("phone", 4_000, 15)];

describe("income typed on This month", () => {
  // Sam (Dec 8 phone test): the least he's sure of is $200, bills $488.03 a
  // month, and he typed $500 of income on This month. Before: $0 a day.
  const sam = (typedMonthly: number | null) =>
    plan({
      today: "2026-12-08",
      accounts: [cash(93_525)],
      bills: [due("rent", 40_000, 1), due("phone", 3_000, 18), due("groceries", 5_803, null)],
      leastMonthlyCents: 20_000,
      typed: { income: typedMonthly === null ? null : { monthlyCents: typedMonthly, typedOn: "2026-12-08" }, needs: {} },
    });

  it("is the income the pace counts", () => {
    expect(sam(null)).toMatchObject({ incomeMonthlyCents: 20_000, typedIncomeMonthlyCents: null, leftMonthlyCents: -28_803 });
    // 50,000 − 48,803 = 1,197¢ a month; ÷ 30.4 = 39.4 → 39¢ a day.
    expect(sam(50_000)).toMatchObject({ incomeMonthlyCents: 50_000, typedIncomeMonthlyCents: 50_000, leftMonthlyCents: 1_197, paceDailyCents: 39, incomeStatus: "found" });
  });

  it("counts from the day it was typed, so the number never jumps", () => {
    // Family money of $250 found on the 1st, rent $300: December's pace was $0.
    // $1,250 typed on Dec 18: (125,000 − 30,000) ÷ 30.4 = 3,125¢ from Dec 18.
    const mom: IncomeStream = { key: "mom", name: "Family support", familySupport: true, amountCents: 25_000, cadence: "monthly", nextDate: "2027-01-01" };
    const result = plan({
      today: "2026-12-18",
      accounts: [cash(200_000)],
      bills: [due("rent", 30_000, 2)],
      income: [mom],
      monthIncome: [mom],
      spentThisMonthCents: 0,
      typed: { income: { monthlyCents: 125_000, typedOn: "2026-12-18" }, needs: {} },
    });
    expect(result.rollover).toMatchObject({ paceDailyCents: 3_125, paceFrom: "2026-12-18", rolledCents: 0 });
    expect(result.dailyCents).toBe(3_125);
  });

  it("typed before the 1st counts all month", () => {
    const result = plan({
      today: "2026-12-10",
      accounts: [cash(500_000)],
      income: [job],
      monthIncome: [job],
      spentThisMonthCents: 0,
      typed: { income: { monthlyCents: 60_800, typedOn: "2026-11-20" }, needs: {} },
    });
    // 60,800 ÷ 30.4 = 2,000¢ a day all of December.
    expect(result.rollover).toMatchObject({ paceDailyCents: 2_000, paceFrom: null });
  });
});

describe("need lines typed on This month", () => {
  const maya = (needs: NonNullable<PlanInput["typed"]>["needs"], cents = 500_000) =>
    plan({ today: "2026-12-04", accounts: [cash(cents)], bills: MAYA_BILLS, income: [job], typed: { income: null, needs } });

  it("a higher typed Rent and bills adds the difference to the bills a month", () => {
    // Counted on Rent and bills: rent $500 + phone $40 = $540. Typed $600: +$60.
    const result = maya({ rent_and_bills: 60_000 });
    expect(result.typedNeeds).toEqual({ lines: ["Rent and bills"], adjustCents: 6_000 });
    // 100,000 − 54,000 − 6,000 = 40,000; ÷ 30.4 = 1,315.8 → $13.15 a day.
    expect(result).toMatchObject({ leftMonthlyCents: 40_000, paceDailyCents: 1_315 });
  });

  it("a lower typed line raises the pace, but dated bills are still kept back", () => {
    const result = maya({ rent_and_bills: 30_000 });
    expect(result.typedNeeds?.adjustCents).toBe(-24_000);
    expect(result.leftMonthlyCents).toBe(70_000);
    // With $0 in checking, rent on Jan 1 is still kept back: the look-ahead holds the number down.
    const broke = maya({ rent_and_bills: 30_000 }, 0);
    expect(broke.limitedBy).toBe("safety");
    expect(broke.dailyCents).toBeLessThan(broke.paceDailyCents ?? 0);
  });

  it("a typed line the plan counts nothing for is added whole", () => {
    expect(maya({ groceries: 20_000 }).typedNeeds).toEqual({ lines: ["Groceries"], adjustCents: 20_000 });
  });

  it("typed wants change nothing", () => {
    const before = maya({});
    const after = maya({ eating_out: 30_000, entertainment: 10_000 });
    expect(after.typedNeeds).toBeNull();
    expect(after.dailyCents).toBe(before.dailyCents);
    expect(after.leftMonthlyCents).toBe(before.leftMonthlyCents);
  });

  it("found bills count on the line the bank puts them on", () => {
    const adjust = typedNeedsAdjust({ rent_and_bills: 10_000 }, [], [{ amountCents: 6_000, categoryDetailed: "RENT_AND_UTILITIES_GAS_AND_ELECTRICITY" }, { amountCents: 1_199, categoryDetailed: "ENTERTAINMENT_TV_AND_MOVIES" }], []);
    expect(adjust).toEqual({ lines: ["Rent and bills"], adjustCents: 4_000 });
  });

  it("names the typed lines in plain words", () => {
    expect(typedNeedsLine(["Rent and bills"])).toBe("Rent and bills");
    expect(typedNeedsLine(["Rent and bills", "Groceries"])).toBe("Rent and bills and groceries");
  });
});
