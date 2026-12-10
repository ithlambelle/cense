// Created with Claude Code (2026-12-08). loadFromBank: the bank's pay and card
// for the quiz, read only, and never a reason for the quiz to fail.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  plaidConfig: vi.fn(),
  loadSafeToSpend: vi.fn(),
  recentTransactions: vi.fn(),
  readIncomeAnswers: vi.fn(),
}));
vi.mock("@/lib/plaid/config", () => ({ plaidConfig: mocks.plaidConfig }));
vi.mock("@/lib/plaid/store", () => ({ loadSafeToSpend: mocks.loadSafeToSpend }));
vi.mock("@/lib/plaid/pages", () => ({ recentTransactions: mocks.recentTransactions }));
vi.mock("@/lib/plaid/income-answers", () => ({ readIncomeAnswers: mocks.readIncomeAnswers }));

import type { Student } from "@/lib/api/auth";
import { todayDate } from "@/lib/api/safe-to-spend";
import { addDays } from "@/lib/reminders/schedule";

import { loadFromBank } from "./load-from-bank";

const student = {} as Student;
const account = (kind: "cash" | "card", accountId: string) => ({ bankId: "b", accountId, name: kind, mask: null, kind, subtype: null, balanceCents: 0, counted: kind === "cash" ? true : null });
const bank = (accounts: ReturnType<typeof account>[], extra: Record<string, unknown> = {}) => ({ ok: true, value: { status: "active", answered: true, accounts, ...extra } });

// $612.50 every two weeks into checking, the last one 3 days ago.
const today = todayDate();
const paychecks = [3, 17, 31, 45, 59].map((back, index) => ({
  transaction_id: `p${index}`, account_id: "chk", posted_on: addDays(today, -back), amount_cents: -61_250, pending: false,
  category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: "Campus Cafe",
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.plaidConfig.mockReturnValue({ environment: "sandbox" });
  mocks.readIncomeAnswers.mockResolvedValue({ ok: false, missing: true, error: { message: "missing" } });
  mocks.recentTransactions.mockResolvedValue({ ok: true, value: paychecks, partial: false });
});

describe("loadFromBank", () => {
  it("finds the pay a year and the credit card from the stored transactions", async () => {
    mocks.loadSafeToSpend.mockResolvedValue(bank([account("cash", "chk"), account("card", "crd")]));
    expect(await loadFromBank(student)).toEqual({ annualIncomeCents: 1_592_500, hasCard: true });
  });

  it("uses safe to spend v2's own pay when it has read it, with no second read", async () => {
    mocks.loadSafeToSpend.mockResolvedValue(bank([account("cash", "chk")], { plan: { streams: [{ cadence: "monthly", amountCents: 100_000 }] } }));
    expect(await loadFromBank(student)).toEqual({ annualIncomeCents: 1_200_000, hasCard: false });
    expect(mocks.recentTransactions).not.toHaveBeenCalled();
  });

  it("leaves out a payer the student said is not their paycheck", async () => {
    mocks.loadSafeToSpend.mockResolvedValue(bank([account("cash", "chk")]));
    const first = await loadFromBank(student);
    expect(first?.annualIncomeCents).toBe(1_592_500);
    // The payer's key, as the detector names it, answered No.
    const { incomeFromTransactions } = await import("@/lib/safe-to-spend/plan-inputs");
    const key = incomeFromTransactions(paychecks, today).income[0].key!;
    mocks.readIncomeAnswers.mockResolvedValue({ ok: true, value: { leastMonthlyCents: null, paychecks: new Map([[key, "no"]]), answeredOn: new Map() } });
    expect(await loadFromBank(student)).toEqual({ annualIncomeCents: null, hasCard: false });
  });

  it("is no pay, not a failure, when the transactions cannot be read", async () => {
    mocks.loadSafeToSpend.mockResolvedValue(bank([account("card", "crd")]));
    mocks.recentTransactions.mockResolvedValue({ ok: false, error: { message: "down" } });
    expect(await loadFromBank(student)).toEqual({ annualIncomeCents: null, hasCard: true });
  });

  it("is null with no bank, with safe to spend off, or when a read fails or throws", async () => {
    mocks.loadSafeToSpend.mockResolvedValue({ ok: true, value: null });
    expect(await loadFromBank(student)).toBeNull();
    mocks.loadSafeToSpend.mockResolvedValue({ ok: false, error: { message: "down" } });
    expect(await loadFromBank(student)).toBeNull();
    mocks.loadSafeToSpend.mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await loadFromBank(student)).toBeNull();
    mocks.plaidConfig.mockReturnValue(null);
    expect(await loadFromBank(student)).toBeNull();
  });
});
