// Created with Claude Code (2026-12-07). Your money starts every read at once
// (load speed audit, Dec 7): the bank and answers, the budget's rows and the
// goal, one wait instead of three. What the page does with the answers is
// unchanged: the redirects come first, then Today opens even when the budget
// cannot be read, and This month fails on its own.
import { isValidElement, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
  redirect: (path: string) => {
    throw new Error(`redirect ${path}`);
  },
}));
vi.mock("@/lib/session", () => ({ requireStudent: async () => ({ studentId: "student-1", email: null, supabase: {} }) }));
vi.mock("@/lib/plaid/config", () => ({ plaidConfig: () => ({ environment: "sandbox" }) }));

const reads = vi.hoisted(() => ({
  started: [] as string[],
  bank: vi.fn(),
  rows: vi.fn(),
  goal: vi.fn(),
  build: vi.fn(() => ({ lines: ["built"] })),
}));
vi.mock("@/lib/plaid/store", () => ({ loadSafeToSpend: () => (reads.started.push("bank"), reads.bank()) }));
vi.mock("@/lib/budget/store", () => ({
  readBudgetRows: () => (reads.started.push("budget"), reads.rows()),
  budgetFromRows: reads.build,
}));
vi.mock("@/lib/goals/store", () => ({ loadGoal: () => (reads.started.push("goal"), reads.goal()) }));

import { ROUTES, safeToSpendSetupPath } from "@/lib/routes";

import YourMoneyPage from "./page";

const ANSWERED = { answered: true, setAsideCents: 5000, bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 90000, dueDay: 1 }] };
const ROWS = { month: "2026-11", incomeRows: [], detailedRows: [], typedRows: [], recentCount: 0 };

function open(tab?: "month") {
  return YourMoneyPage({ searchParams: Promise.resolve(tab ? { tab } : {}) } as Parameters<typeof YourMoneyPage>[0]);
}

beforeEach(() => {
  reads.started.length = 0;
  vi.clearAllMocks();
  reads.bank.mockResolvedValue({ ok: true, value: ANSWERED });
  reads.rows.mockResolvedValue({ ok: true, value: ROWS });
  reads.goal.mockResolvedValue({ ok: true, value: null });
});

describe("Your money", () => {
  it("starts the bank, budget and goal reads together, before any of them has answered", async () => {
    let answer: () => void = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    reads.bank.mockReturnValue(held.then(() => ({ ok: true, value: ANSWERED })));
    reads.rows.mockReturnValue(held.then(() => ({ ok: true, value: ROWS })));
    reads.goal.mockReturnValue(held.then(() => ({ ok: true, value: null })));
    const page = open();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(reads.started.sort()).toEqual(["bank", "budget", "goal"]);
    answer();
    expect(isValidElement(await page)).toBe(true);
  });

  it("builds the budget from its rows with the student's set-aside and bills", async () => {
    const view = (await open()) as ReactElement<{ budget: unknown; hasGoal: boolean }>;
    expect(reads.build).toHaveBeenCalledWith(ROWS, 5000, ANSWERED.bills);
    expect(view.props.budget).toEqual({ lines: ["built"] });
    expect(view.props.hasGoal).toBe(false);
  });

  it("opens Today without the budget when it cannot be read, and fails This month on its own", async () => {
    reads.rows.mockResolvedValue({ ok: false, error: { message: "down" } });
    const view = (await open()) as ReactElement<{ budget: unknown }>;
    expect(view.props.budget).toBeNull();
    expect(reads.build).not.toHaveBeenCalled();
    await expect(open("month")).rejects.toThrow("Could not read the student's budget.");
  });

  it("still sends a student with no bank, or unanswered questions, on first, whatever the other reads say", async () => {
    reads.rows.mockResolvedValue({ ok: false, error: { message: "down" } });
    reads.bank.mockResolvedValue({ ok: true, value: null });
    await expect(open("month")).rejects.toThrow(`redirect ${ROUTES.safeToSpendConnect}`);
    reads.bank.mockResolvedValue({ ok: true, value: { ...ANSWERED, answered: false } });
    await expect(open("month")).rejects.toThrow(`redirect ${safeToSpendSetupPath()}`);
  });

  it("fails when the bank link cannot be read", async () => {
    reads.bank.mockResolvedValue({ ok: false, error: { message: "down" } });
    await expect(open()).rejects.toThrow("Could not read the student's bank link.");
  });
});
