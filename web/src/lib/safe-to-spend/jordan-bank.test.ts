// Created with Claude Code (2026-12-08).
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { RecurringTransaction } from "@/lib/budget/recurring";
import { addDays } from "@/lib/reminders/schedule";

import { inferSetup } from "./infer";
import { planSafeToSpend } from "./plan";
import { answeredIncome, incomeFromTransactions, monthIncomeFromTransactions, withCountedFrom } from "./plan-inputs";

// Jordan, the Plaid sandbox student for safe to spend v2.1 (custom_jordan:
// a paycheck every two weeks, rent, phone, groceries and a credit card),
// exactly as the preview test banks note of Dec 8 configures him, with
// Plaid's categories for each line. Amounts are Plaid-signed: below 0 is
// money in.
const CHECKING = "jordan-checking";
const CARD = "jordan-card";
type Line = [date: string, cents: number, description: string];
const CATEGORIES: Record<string, { category: string; detailed: string; merchant: string | null }> = {
  "BRIGHTWAY CAFE PAYROLL": { category: "INCOME", detailed: "INCOME_WAGES", merchant: null },
  "AVALON COMMONS RENT": { category: "RENT_AND_UTILITIES", detailed: "RENT_AND_UTILITIES_RENT", merchant: "Avalon Commons" },
  "VERIZON WIRELESS": { category: "RENT_AND_UTILITIES", detailed: "RENT_AND_UTILITIES_TELEPHONE", merchant: "Verizon" },
  "TRADER JOE'S": { category: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_GROCERIES", merchant: "Trader Joe's" },
  "CREDIT CARD PAYMENT": { category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", merchant: null },
  SPOTIFY: { category: "ENTERTAINMENT", detailed: "ENTERTAINMENT_MUSIC_AND_AUDIO", merchant: "Spotify" },
  CHIPOTLE: { category: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_FAST_FOOD", merchant: "Chipotle Mexican Grill" },
  "UBER TRIP": { category: "TRANSPORTATION", detailed: "TRANSPORTATION_TAXIS_AND_RIDE_SHARES", merchant: "Uber" },
  "AMAZON.COM": { category: "GENERAL_MERCHANDISE", detailed: "GENERAL_MERCHANDISE_ONLINE_MARKETPLACES", merchant: "Amazon" },
  "PAYMENT THANK YOU": { category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", merchant: null },
};
const checking: Line[] = [
  ["2026-08-27", 85_000, "AVALON COMMONS RENT"], ["2026-08-31", -61_250, "BRIGHTWAY CAFE PAYROLL"], ["2026-09-05", 4_500, "VERIZON WIRELESS"],
  ["2026-09-08", 5_210, "TRADER JOE'S"], ["2026-09-14", -61_250, "BRIGHTWAY CAFE PAYROLL"], ["2026-09-27", 85_000, "AVALON COMMONS RENT"],
  ["2026-09-28", -61_250, "BRIGHTWAY CAFE PAYROLL"], ["2026-09-30", 5_420, "TRADER JOE'S"], ["2026-10-06", 4_500, "VERIZON WIRELESS"],
  ["2026-10-12", -61_250, "BRIGHTWAY CAFE PAYROLL"], ["2026-10-16", 30_000, "CREDIT CARD PAYMENT"], ["2026-10-21", 6_185, "TRADER JOE'S"],
  ["2026-10-26", -61_250, "BRIGHTWAY CAFE PAYROLL"], ["2026-10-27", 85_000, "AVALON COMMONS RENT"], ["2026-11-04", 4_890, "TRADER JOE'S"],
  ["2026-11-05", 4_500, "VERIZON WIRELESS"], ["2026-11-09", -61_250, "BRIGHTWAY CAFE PAYROLL"], ["2026-11-15", 30_000, "CREDIT CARD PAYMENT"],
  ["2026-11-23", -64_000, "BRIGHTWAY CAFE PAYROLL"], ["2026-11-27", 85_000, "AVALON COMMONS RENT"], ["2026-12-01", 5_730, "TRADER JOE'S"],
  ["2026-12-06", 4_500, "VERIZON WIRELESS"], ["2026-12-07", -61_250, "BRIGHTWAY CAFE PAYROLL"],
];
const card: Line[] = [
  ["2026-09-01", 1_199, "SPOTIFY"], ["2026-10-02", 1_199, "SPOTIFY"], ["2026-10-04", 1_345, "CHIPOTLE"], ["2026-10-13", 1_860, "UBER TRIP"],
  ["2026-10-16", -30_000, "PAYMENT THANK YOU"], ["2026-10-27", 1_280, "CHIPOTLE"], ["2026-11-01", 1_199, "SPOTIFY"], ["2026-11-07", 3_499, "AMAZON.COM"],
  ["2026-11-15", -30_000, "PAYMENT THANK YOU"], ["2026-11-18", 2_240, "UBER TRIP"], ["2026-11-29", 1_410, "CHIPOTLE"], ["2026-12-02", 1_199, "SPOTIFY"],
];

function rows(shiftDays = 0): RecurringTransaction[] {
  const make = (account: string) => ([date, cents, description]: Line, index: number): RecurringTransaction => {
    const { category, detailed, merchant } = CATEGORIES[description];
    return {
      transaction_id: `${account}-${index}`, account_id: account, posted_on: addDays(date, shiftDays), amount_cents: cents, pending: false,
      category, category_detailed: detailed, merchant_name: merchant, description,
    };
  };
  return [...checking.map(make(CHECKING)), ...card.map(make(CARD))];
}

// The server's reading, as loadBankFindings and readSafeToSpend run it
// (findings.ts, plaid/store.ts planInputs), with no income answers saved.
function read(all: RecurringTransaction[], today: string) {
  const setup = inferSetup(all, today);
  const recent = all.filter((row) => row.posted_on >= addDays(today, -124));
  const income = incomeFromTransactions(recent, today);
  const answered = answeredIncome(recent, today, income, null);
  const monthIncome = monthIncomeFromTransactions(all, today, 124);
  const plan = planSafeToSpend({
    today,
    accounts: [{ kind: "cash", counted: true, balanceCents: 164_000 }, { kind: "card", counted: null, balanceCents: 38_640 }],
    bills: setup.bills,
    savingsMonthlyCents: 0,
    ...income,
    income: withCountedFrom(answered.income, monthIncome, recent, today, undefined, null),
    spentThisMonthCents: 0,
    monthIncome,
  });
  return { setup, income, plan };
}

const TODAY = "2026-12-08";

describe("Jordan as configured (preview test banks, Dec 8): newest activity Dec 7", () => {
  const { setup, income, plan } = read(rows(), TODAY);
  const bill = (name: string) => setup.bills.find((answer) => answer.bill === name);

  it("reads his pay as a paycheck every two weeks, the $640 one included", () => {
    expect(setup.findings.filter((finding) => finding.kind === "income").map((finding) => finding.detail)).toEqual(["Brightway Cafe, about $613 every other Monday"]);
    expect(income.income).toMatchObject([{ cadence: "biweekly", nextDate: "2026-12-21", amountCents: 61_250 }]);
  });

  it("dates rent on the 27th and the phone on the 6th, the days they post", () => {
    expect(bill("rent")).toEqual({ bill: "rent", coveredBy: "me", monthlyCents: 85_000, dueDay: 27 });
    expect(bill("phone")).toEqual({ bill: "phone", coveredBy: "me", monthlyCents: 4_500, dueDay: 6 });
  });

  it("gives him a number above $0, with rent held once", () => {
    expect(plan.incomeStatus).toBe("found");
    expect(plan.dailyCents).toBeGreaterThan(0);
    expect(plan.protecting).not.toMatchObject({ kind: "bill", bill: "rent", date: "2027-01-03" });
  });
});

// What Plaid's sandbox actually sent for custom_jordan on Dec 8 (read back
// from a fresh link on staging): the same bank 24 days earlier, newest
// activity Nov 13. Sandbox Studio still held the config from before the
// dates were moved forward. The reading of that bank is right: his Nov 27
// paycheck never came, so no paycheck is on a schedule; rent posts on the
// 3rd and was not paid for December, so it is still owed; Verizon posts on
// the 12th.
describe("Jordan as Plaid's sandbox sent him on Dec 8: newest activity Nov 13", () => {
  const { setup, plan } = read(rows(-24), TODAY);
  const bill = (name: string) => setup.bills.find((answer) => answer.bill === name);

  it("finds no paycheck on a schedule: the one due Nov 27 never came", () => {
    expect(setup.findings.filter((finding) => finding.kind === "income").map((finding) => finding.detail)).toEqual(["No set payday, about $1,234 a month"]);
    expect(plan.incomeStatus).toBe("not_found");
    expect(plan.dailyCents).toBe(0);
  });

  it("dates rent on the 3rd and the phone on the 12th, and holds December's unpaid rent with January's", () => {
    expect(bill("rent")?.dueDay).toBe(3);
    expect(bill("phone")?.dueDay).toBe(12);
    expect(plan.protecting).toMatchObject({ kind: "bill", bill: "rent", date: "2027-01-03" });
  });
});
