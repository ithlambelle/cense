// @vitest-environment jsdom
// Created with Claude Code (2026-12-07). The one income question on Home and
// Your money (safe to spend v2.1, phase 3): "Is this your paycheck?" with Yes
// and No, "New job? How often are you paid?" with five choices, or "No set
// payday?" leading to the least-you-make question. Saved at once; analytics
// carry no payer and no amount.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, replace }) }));
const savePaycheckAnswer = vi.fn();
vi.mock("@/lib/api-client/safe-to-spend", () => ({ savePaycheckAnswer: (...args: unknown[]) => savePaycheckAnswer(...args) }));
const track = vi.fn();
vi.mock("@/lib/analytics", () => ({ SENSITIVE: "ph-sensitive", track: (...args: unknown[]) => track(...args) }));

import { firstViewToday, IncomeQuestion } from "./income-question";

const KEY = "a".repeat(64);
const CONFIRM = { kind: "confirm" as const, key: KEY, name: "Campus Cafe", amountCents: 48_000, cadence: "biweekly" as const, cue: "bank_line" as const };
const FREQUENCY = { kind: "frequency" as const, key: KEY, name: "Acme", amountCents: 61_000, date: "2026-12-04", cue: "both" as const };
const income = (paycheckQuestion: typeof CONFIRM | typeof FREQUENCY | null, irregular: { averageMonthlyCents: number; lowestMonthlyCents: number; months: number; suggestedMonthlyCents: number | null } | null = null, leastMonthlyCents: number | null = null) => ({ irregular, leastMonthlyCents, paycheckQuestion });

beforeEach(() => savePaycheckAnswer.mockResolvedValue({ kind: "ok", data: {} }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Is this your paycheck?", () => {
  it("names the payer, the amount and how often, in a card named for screen readers, masked for replay", () => {
    render(<IncomeQuestion income={income(CONFIRM)} place="home" />);
    const card = screen.getByRole("region", { name: "Is this your paycheck?" });
    expect(within(card).getByRole("heading", { level: 2, name: "Is this your paycheck?" })).toBeTruthy();
    const line = within(card).getByText("Campus Cafe, $480 every two weeks");
    expect(line.className).toContain("ph-sensitive");
    const group = within(card).getByRole("group", { name: "Is this your paycheck?" });
    expect(within(group).getAllByRole("button").map((button) => button.textContent)).toEqual(["Yes", "No"]);
    expect(track).toHaveBeenCalledWith("paycheck_question_viewed", { question: "confirm", place: "home", cue: "bank_line" });
  });

  it("Yes saves, tracks the answer with no payer or amount, and reads the number again", async () => {
    render(<IncomeQuestion income={income(CONFIRM)} place="your_money" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes" })));
    expect(savePaycheckAnswer).toHaveBeenCalledWith({ key: KEY, answer: "yes" });
    expect(track).toHaveBeenLastCalledWith("paycheck_question_answered", { question: "confirm", answer: "yes", place: "your_money", cue: "bank_line" });
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/Campus|480/);
    expect(refresh).toHaveBeenCalled();
  });

  it("No saves no; a failed save says why and lets the student try again", async () => {
    savePaycheckAnswer.mockResolvedValueOnce({ kind: "failed", code: "not_asked", message: "That question has changed. Refresh and try again." });
    render(<IncomeQuestion income={income(CONFIRM)} place="home" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "No" })));
    expect(savePaycheckAnswer).toHaveBeenCalledWith({ key: KEY, answer: "no" });
    expect(screen.getByText("That question has changed. Refresh and try again.")).toBeTruthy();
    expect(track).not.toHaveBeenCalledWith("paycheck_question_answered", expect.anything());
    expect((screen.getByRole("button", { name: "No" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("signed out: to sign in, back to where the question was", async () => {
    savePaycheckAnswer.mockResolvedValueOnce({ kind: "signed-out" });
    render(<IncomeQuestion income={income(CONFIRM)} place="your_money" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes" })));
    expect(replace).toHaveBeenCalledWith(expect.stringContaining("safe-to-spend"));
  });
});

// Audit, Dec 8: accessibility.
describe("for screen readers and keyboards", () => {
  it("the answers' group is named by the question and described by the payer line", () => {
    render(<IncomeQuestion income={income(CONFIRM)} place="home" />);
    const group = screen.getByRole("group", { name: "Is this your paycheck?" });
    const line = document.getElementById(group.getAttribute("aria-describedby") ?? "");
    expect(line?.textContent).toBe("Campus Cafe, $480 every two weeks");
  });

  it("the button being saved keeps focus, busy, never disabled; a second tap does nothing", async () => {
    let finish: (value: unknown) => void = () => {};
    savePaycheckAnswer.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    render(<IncomeQuestion income={income(CONFIRM)} place="home" />);
    const yes = screen.getByRole("button", { name: "Yes" }) as HTMLButtonElement;
    yes.focus();
    await act(async () => fireEvent.click(yes));
    expect(yes.getAttribute("aria-busy")).toBe("true");
    expect(yes.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(yes);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "No" })));
    expect(savePaycheckAnswer).toHaveBeenCalledTimes(1);
    await act(async () => finish({ kind: "ok", data: {} }));
  });

  it("once saved, focus moves to a line that says what was saved, masked for replay", async () => {
    render(<IncomeQuestion income={income(CONFIRM)} place="home" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "No" })));
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Saved: Campus Cafe is not your paycheck.");
    expect(status.className).toContain("ph-sensitive");
    expect(document.activeElement).toBe(status);
  });

  it("how often: plain buttons, never toggles", async () => {
    render(<IncomeQuestion income={income(FREQUENCY)} place="home" />);
    for (const button of within(screen.getByRole("group")).getAllByRole("button")) expect(button.hasAttribute("aria-pressed")).toBe(false);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Not sure" })));
    expect(screen.getByRole("status").textContent).toBe("Saved: we’ll learn how often Acme pays.");
  });
});

// Audit, Dec 8: the view was sent on every mount, so Home and Your money,
// every visit, each counted the same question again.
describe("the view is counted once a question a day", () => {
  it("on Home, then Your money, then Home again the same day: one view", () => {
    const question = { ...CONFIRM, key: "c".repeat(64) };
    const views = () => track.mock.calls.filter(([event]) => event === "paycheck_question_viewed").length;
    const first = render(<IncomeQuestion income={income(question)} place="home" />);
    first.unmount();
    const second = render(<IncomeQuestion income={income(question)} place="your_money" />);
    second.unmount();
    render(<IncomeQuestion income={income(question)} place="home" />);
    expect(views()).toBe(1);
  });

  it("each question, each day", () => {
    const day = new Date(2026, 11, 8, 9);
    expect(firstViewToday("d".repeat(64), day)).toBe(true);
    expect(firstViewToday("d".repeat(64), new Date(2026, 11, 8, 23))).toBe(false);
    expect(firstViewToday("e".repeat(64), day)).toBe(true);
    expect(firstViewToday("d".repeat(64), new Date(2026, 11, 9, 8))).toBe(true);
  });
});

describe("New job? How often are you paid?", () => {
  it("five choices, each a real button; a tap saves it", async () => {
    render(<IncomeQuestion income={income(FREQUENCY)} place="home" />);
    const card = screen.getByRole("region", { name: "New job? How often are you paid?" });
    expect(within(card).getByText("Acme, $610 on Dec 4")).toBeTruthy();
    const group = within(card).getByRole("group", { name: "New job? How often are you paid?" });
    expect(within(group).getAllByRole("button").map((button) => button.textContent)).toEqual(["Every week", "Every two weeks", "Twice a month", "Once a month", "Not sure"]);
    await act(async () => fireEvent.click(within(group).getByRole("button", { name: "Every two weeks" })));
    expect(savePaycheckAnswer).toHaveBeenCalledWith({ key: KEY, answer: "biweekly" });
    expect(track).toHaveBeenLastCalledWith("paycheck_question_answered", { question: "frequency", answer: "biweekly", place: "home", cue: "both" });
  });
});

describe("no set payday", () => {
  const irregular = { averageMonthlyCents: 121_000, lowestMonthlyCents: 98_000, months: 3, suggestedMonthlyCents: 98_000 };

  it("not answered yet: one card leading to the question", () => {
    render(<IncomeQuestion income={income(null, irregular)} place="home" />);
    const card = screen.getByRole("region", { name: "No set payday?" });
    expect(within(card).getByText("Tell us the least you’re sure you’ll make in a month.")).toBeTruthy();
    expect(within(card).getByRole("link", { name: "Answer" }).getAttribute("href")).toBe("/safe-to-spend/income");
  });

  it("the average fell below the answer: the same card asks to update it (audit, Dec 8)", () => {
    // Answered $980; the last 3 months now average $743.33, so $743.33 is what counts.
    render(<IncomeQuestion income={income(null, { averageMonthlyCents: 74_333, lowestMonthlyCents: 0, months: 3, suggestedMonthlyCents: 74_333 }, 98_000)} place="home" />);
    const card = screen.getByRole("region", { name: "No set payday?" });
    const line = within(card).getByText("Your average is now $743.33 a month. Update the least you make?");
    expect(line.className).toContain("ph-sensitive");
    expect(within(card).getByRole("link", { name: "Update" }).getAttribute("href")).toBe("/safe-to-spend/income");
  });

  it("at most one question: a paycheck question first; nothing once answered or with nothing to ask", () => {
    const { container, rerender } = render(<IncomeQuestion income={income(CONFIRM, irregular)} place="home" />);
    expect(screen.getAllByRole("region")).toHaveLength(1);
    expect(screen.queryByRole("region", { name: "No set payday?" })).toBeNull();
    rerender(<IncomeQuestion income={income(null, irregular, 98_000)} place="home" />);
    expect(container.innerHTML).toBe("");
    rerender(<IncomeQuestion income={income(null)} place="home" />);
    expect(container.innerHTML).toBe("");
  });
});
