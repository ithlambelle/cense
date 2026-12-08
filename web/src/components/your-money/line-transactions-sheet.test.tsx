// @vitest-environment jsdom
// Created with Claude Code (2026-12-04). The payments behind a line of This
// month (D44: only behind a tap): open on tap, loading, the rows and their
// total, empty and failed.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh: vi.fn() }) }));
const loadLineTransactions = vi.fn();
vi.mock("@/lib/api-client/budget", () => ({
  saveBudgetLine: vi.fn(),
  deleteBudgetLine: vi.fn(),
  loadLineTransactions: (...args: unknown[]) => loadLineTransactions(...args),
}));

import type { Budget } from "@/lib/api/budget";
import type { SafeToSpendData } from "@/lib/api-client/safe-to-spend";
import { buildBudgetLines, summarize } from "@/lib/budget/lines";

import { YourMoneyView } from "./your-money-view";

const DATA = {
  institutionName: "Bank",
  status: "active",
  linkedAt: "2026-11-01T12:00:00.000Z",
  refreshedAt: "2026-12-03T20:10:00.000Z",
  answered: true,
  accounts: [{ name: "Checking", mask: "0000", kind: "cash", balanceCents: 90000 }],
  bills: [
    { bill: "rent", coveredBy: "me", monthlyCents: 65000, dueDay: 1 },
    { bill: "phone", coveredBy: "me", monthlyCents: 4000, dueDay: 12 },
    { bill: "tuition", coveredBy: "family", monthlyCents: null, dueDay: null },
    { bill: "groceries", coveredBy: "none", monthlyCents: null, dueDay: null },
    { bill: "car", coveredBy: "none", monthlyCents: null, dueDay: null },
  ],
  setAsideCents: 0,
  cashCents: 90000,
  cardCents: 0,
  billsCents: 69000,
  leftCents: 21000,
  days: 30,
  dailyCents: 700,
} as SafeToSpendData;

function budget(over: Partial<Parameters<typeof buildBudgetLines>[0]> = {}): Budget {
  const lines = buildBudgetLines({
    month: "2026-11-01",
    incomeCents: 174000,
    totals: [{ category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_RENT", outCents: 65000, inCents: 0 }],
    typed: {},
    setAsideCents: 0,
    bills: DATA.bills,
    hasBankData: true,
    ...over,
  });
  return { ...lines, ...summarize(lines) } as unknown as Budget;
}

const INCOME = {
  line: "income",
  month: "2026-11-01",
  totalCents: 174000,
  transactions: [
    { postedOn: "2026-11-28", name: "ZELLE PAYMENT FROM DAVID ROSS", amountCents: 115000 },
    { postedOn: "2026-11-03", name: "Campus Cafe", amountCents: 59000 },
  ],
};

beforeEach(() => {
  loadLineTransactions.mockResolvedValue({ kind: "ok", data: INCOME });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const open = async (name: RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
  return screen.getByRole("dialog");
};

describe("the payments behind a line of This month", () => {
  it("shows nothing until the student taps a line (D44)", () => {
    render(<YourMoneyView tab="month" data={DATA} budget={budget()} today="2026-12-04" />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("Campus Cafe")).toBeNull();
    expect(loadLineTransactions).not.toHaveBeenCalled();
    // Income and the spending line open; saving, the student's own number, does not.
    expect(screen.getByRole("button", { name: /^Income/ }).getAttribute("aria-haspopup")).toBe("dialog");
    expect(screen.getByRole("button", { name: /^Rent and bills/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Savings goal/ })).toBeNull();
  });

  it("opens on tap with the month's rows, newest first, and their total", async () => {
    render(<YourMoneyView tab="month" data={DATA} budget={budget()} today="2026-12-04" />);
    const dialog = await open(/^Income/);
    expect(loadLineTransactions).toHaveBeenCalledWith("income", "2026-11-01");
    expect(within(dialog).getByRole("heading", { name: "Income in November" })).toBeTruthy();
    const rows = within(dialog).getAllByRole("listitem").map((item) => item.textContent);
    expect(rows).toEqual(["Nov 28ZELLE PAYMENT FROM DAVID ROSS$1,150", "Nov 3Campus Cafe$590", "From your bank$1,740"]);
  });

  it("shows a refund below zero and says what the line adds on top of the bank", async () => {
    loadLineTransactions.mockResolvedValue({
      kind: "ok",
      data: { line: "rent_and_bills", month: "2026-11-01", totalCents: 64000, transactions: [{ postedOn: "2026-11-01", name: "Avalon", amountCents: 65000 }, { postedOn: "2026-11-02", name: "Avalon", amountCents: -1000 }] },
    });
    render(<YourMoneyView tab="month" data={DATA} budget={budget()} today="2026-12-04" />);
    const dialog = await open(/^Rent and bills/);
    expect(loadLineTransactions).toHaveBeenCalledWith("rent_and_bills", "2026-11-01");
    expect(within(dialog).getByText("−$10")).toBeTruthy();
    // The phone bill from the answers is on the line but not in the bank's
    // list: the note says how much, so the list and the line reconcile.
    expect(within(dialog).getByText("Plus $40 for phone from your answers.")).toBeTruthy();
  });

  it("says when the student typed the line's number", async () => {
    render(<YourMoneyView tab="month" data={DATA} budget={budget({ typed: { income: 200000 } })} today="2026-12-04" />);
    const dialog = await open(/^Income/);
    expect(within(dialog).getByText("You typed $2,000 for this line.")).toBeTruthy();
  });

  it("shows loading until the rows arrive", async () => {
    let answer: (value: unknown) => void = () => {};
    loadLineTransactions.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<YourMoneyView tab="month" data={DATA} budget={budget()} today="2026-12-04" />);
    const dialog = await open(/^Income/);
    expect(dialog.querySelector("[aria-busy='true']")).toBeTruthy();
    await act(async () => answer({ kind: "ok", data: INCOME }));
    expect(dialog.querySelector("[aria-busy='true']")).toBeNull();
    expect(within(dialog).getByText("Campus Cafe")).toBeTruthy();
  });

  it("says so when the month has none", async () => {
    loadLineTransactions.mockResolvedValue({ kind: "ok", data: { ...INCOME, totalCents: 0, transactions: [] } });
    render(<YourMoneyView tab="month" data={DATA} budget={budget()} today="2026-12-04" />);
    const dialog = await open(/^Income/);
    expect(within(dialog).getByText("No transactions this month")).toBeTruthy();
  });

  it("shows the error and loads again on Try again", async () => {
    loadLineTransactions.mockResolvedValueOnce({ kind: "failed", code: "data_unavailable", message: "Your data is temporarily unavailable. Please try again." });
    render(<YourMoneyView tab="month" data={DATA} budget={budget()} today="2026-12-04" />);
    const dialog = await open(/^Income/);
    expect(within(dialog).getByText("Your data is temporarily unavailable. Please try again.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
    });
    expect(loadLineTransactions).toHaveBeenCalledTimes(2);
    expect(within(dialog).getByText("Campus Cafe")).toBeTruthy();
  });

  it("sends a signed-out student to sign in", async () => {
    loadLineTransactions.mockResolvedValue({ kind: "signed-out" });
    render(<YourMoneyView tab="month" data={DATA} budget={budget()} today="2026-12-04" />);
    await open(/^Income/);
    expect(replace).toHaveBeenCalledWith("/sign-in?next=%2Fsafe-to-spend");
  });

  it("opens nothing before the bank has sent anything", () => {
    render(<YourMoneyView tab="month" data={DATA} budget={budget({ hasBankData: false, incomeCents: null, totals: [], typed: { income: 100000 } })} today="2026-12-04" />);
    expect(screen.queryByRole("button", { name: /^Income/ })).toBeNull();
  });
});
