// @vitest-environment jsdom
// Created with Claude Code (2026-12-07). "What's the least you're sure you'll
// make in a month?" (Ben's method, safe to spend v2.1 phase 3): the average
// and lowest month shown, prefilled with the lowest, lowered freely, never
// above the average.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, replace }) }));
const saveLeastIncome = vi.fn();
vi.mock("@/lib/api-client/safe-to-spend", async (original) => ({
  ...(await original<typeof import("@/lib/api-client/safe-to-spend")>()),
  saveLeastIncome: (...args: unknown[]) => saveLeastIncome(...args),
}));
const track = vi.fn();
vi.mock("@/lib/analytics", () => ({ SENSITIVE: "ph-sensitive", track: (...args: unknown[]) => track(...args) }));

import { LeastIncomeForm } from "./least-income-form";

// Dana: $1,240, $980 and $1,410 from DoorDash in the last 3 months.
const dana = (props: Partial<Parameters<typeof LeastIncomeForm>[0]> = {}) =>
  render(<LeastIncomeForm averageCents={121_000} lowestCents={98_000} suggestedCents={98_000} months={3} savedCents={null} from="home" {...props} />);
const field = () => screen.getByLabelText("Least a month") as HTMLInputElement;
const save = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;

beforeEach(() => saveLeastIncome.mockResolvedValue({ kind: "ok", data: {} }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("LeastIncomeForm", () => {
  it("asks Ben's question with the average and lowest month, prefilled with the lowest", () => {
    dana();
    expect(screen.getByRole("heading", { level: 1, name: "What’s the least you’re sure you’ll make in a month?" })).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["Average a monthLast 3 months$1,210", "Lowest month$980"]);
    expect(field().value).toBe("980");
    // The helper is the field's description, read with it.
    const hint = screen.getByText("If you make more, it’s extra.");
    expect(field().getAttribute("aria-describedby")).toContain(hint.id);
    expect(screen.getByRole("link", { name: /Back to Home/ }).getAttribute("href")).toBe("/home");
  });

  it("saves the lowest month as it is, then Home", async () => {
    dana();
    await act(async () => fireEvent.click(save()));
    expect(saveLeastIncome).toHaveBeenCalledWith(98_000);
    expect(track).toHaveBeenCalledWith("least_income_saved", { source: "home", amount: "lowest_month" });
    expect(replace).toHaveBeenCalledWith("/home");
  });

  // Audit, Dec 8: a month with no money in prefilled $0, and Save made $0 the
  // student's income.
  it("a $0 month: the lowest month above $0 when 2 months had money in, else empty", () => {
    // $0, $450 and $700: starts at $450.
    dana({ averageCents: 38_333, lowestCents: 0, suggestedCents: 45_000 });
    expect(field().value).toBe("450");
    cleanup();
    // $0, $0 and $1,200: empty, with the same helper; Save asks for an amount.
    dana({ averageCents: 40_000, lowestCents: 0, suggestedCents: null });
    expect(field().value).toBe("");
    expect(screen.getByText("If you make more, it’s extra.")).toBeTruthy();
  });

  it("lowered freely: $500 is saved; after the reading, Pick a goal follows", async () => {
    dana({ from: "reading" });
    fireEvent.change(field(), { target: { value: "500" } });
    await act(async () => fireEvent.click(save()));
    expect(saveLeastIncome).toHaveBeenCalledWith(50_000);
    expect(track).toHaveBeenCalledWith("least_income_saved", { source: "reading", amount: "below_lowest" });
    expect(replace).toHaveBeenCalledWith("/start/goal");
  });

  it("never above the average: the helper says so as they type, and nothing is saved", async () => {
    dana();
    fireEvent.change(field(), { target: { value: "1,300" } });
    const helper = screen.getByText("That’s more than your average. Enter $1,210 or less.");
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(field().getAttribute("aria-describedby")).toContain(helper.closest("[id]")!.id);
    expect(save().disabled).toBe(true);
    await act(async () => fireEvent.submit(field().form!));
    expect(saveLeastIncome).not.toHaveBeenCalled();
    // At the average it is fine.
    fireEvent.change(field(), { target: { value: "1210" } });
    expect(screen.queryByText(/more than your average/)).toBeNull();
    await act(async () => fireEvent.click(save()));
    expect(saveLeastIncome).toHaveBeenCalledWith(121_000);
  });

  it("from Budget answers: starts at the saved answer, and returns to Profile", async () => {
    dana({ from: "account", savedCents: 75_000 });
    expect(field().value).toBe("750");
    expect(screen.getByRole("link", { name: /Back to Your account/ }).getAttribute("href")).toBe("/settings");
    await act(async () => fireEvent.click(save()));
    expect(track).toHaveBeenCalledWith("least_income_saved", { source: "budget_answers", amount: "below_lowest" });
    expect(replace).toHaveBeenCalledWith("/settings");
  });

  it("not an amount: says how to write one; a failed save shows the server's reason", async () => {
    dana();
    fireEvent.change(field(), { target: { value: "lots" } });
    await act(async () => fireEvent.click(save()));
    expect(screen.getByText("Enter an amount, like 650.")).toBeTruthy();
    saveLeastIncome.mockResolvedValueOnce({ kind: "failed", code: "above_average", message: "That’s more than your average. Enter $1,210 or less." });
    fireEvent.change(field(), { target: { value: "900" } });
    await act(async () => fireEvent.click(save()));
    expect(screen.getByText("That’s more than your average. Enter $1,210 or less.")).toBeTruthy();
  });
});

// Dec 8, from the staging run with Jordan: "1200" stayed "1200" while every
// other amount field shows commas as it is typed (#194), and 6121200 said
// "Enter an amount, like 650." when the real problem is that it is more than
// the average.
describe("typing the amount", () => {
  const typeDigit = (digit: string) => fireEvent.input(field(), { target: { value: field().value + digit }, inputType: "insertText" });

  it("shows commas at the thousands as the student types, like the other amount fields", () => {
    dana({ suggestedCents: null, lowestCents: 0 });
    for (const digit of "1200") typeDigit(digit);
    expect(field().value).toBe("1,200");
  });

  it("an amount past $100,000 says it is more than the average, not that it is not an amount", async () => {
    dana({ suggestedCents: null, lowestCents: 0 });
    for (const digit of "6121200") typeDigit(digit);
    expect(field().value).toBe("6,121,200");
    expect(screen.getByText("That’s more than your average. Enter $1,210 or less.")).toBeTruthy();
    expect(save().disabled).toBe(true);
    await act(async () => fireEvent.submit(field().form!));
    expect(screen.queryByText("Enter an amount, like 650.")).toBeNull();
    expect(saveLeastIncome).not.toHaveBeenCalled();
  });
});

describe("a suggestion with cents", () => {
  it("starts in whole dollars, rounded down; a saved answer is shown as saved", () => {
    dana({ lowestCents: 49_272, suggestedCents: 49_272 });
    expect(field().value).toBe("492");
    cleanup();
    dana({ savedCents: 49_272 });
    expect(field().value).toBe("492.72");
  });
});
