// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh: vi.fn() }) }));

const saveSafeToSpendAnswers = vi.fn();
vi.mock("@/lib/api-client/safe-to-spend", async (original) => ({
  ...(await original<typeof import("@/lib/api-client/safe-to-spend")>()),
  saveSafeToSpendAnswers: (...args: unknown[]) => saveSafeToSpendAnswers(...args),
}));

import { SetupFlow } from "./setup-flow";

afterEach(() => {
  replace.mockClear();
});

// Answers the rent step as "Me", due on the 1st, with the amount typed.
function answerRent(amount: string) {
  render(<SetupFlow step={1} savedBills={[]} savedSetAsideCents={0} answered={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Me" }));
  fireEvent.change(screen.getByLabelText("Your rent each month"), { target: { value: amount } });
  fireEvent.change(screen.getByLabelText("Due on day"), { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

describe("SetupFlow amounts", () => {
  it("asks again for a rent with misplaced commas instead of reading 12,34 as $1,234", () => {
    answerRent("12,34");
    expect(screen.getByText("Enter an amount, like 650.")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("moves on with a rent written with a thousands comma", () => {
    answerRent("$1,234");
    expect(screen.queryByText("Enter an amount, like 650.")).toBeNull();
    expect(replace).toHaveBeenCalledWith("/safe-to-spend/setup?step=2");
  });
});

describe("SetupFlow keep aside", () => {
  // D4 (Flow D, Figma 709:1427): the amount stays out of Safe to spend.
  it("says what the set-aside amount does, as the frame words it", () => {
    render(<SetupFlow step={6} savedBills={[]} savedSetAsideCents={0} answered={false} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Anything to keep aside each month?");
    expect(screen.getByText("Savings or a cushion. We leave this out of your Safe to spend.")).toBeTruthy();
  });
});

describe("SetupFlow opened from Profile's Budget answers", () => {
  it("keeps the student on the Profile path from step to step, and Back on the first step goes to Profile", () => {
    render(<SetupFlow step={1} savedBills={[]} savedSetAsideCents={0} answered fromAccount />);
    expect(screen.getAllByRole("link").some((link) => link.getAttribute("href") === "/settings")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Me" }));
    fireEvent.change(screen.getByLabelText("Your rent each month"), { target: { value: "650" } });
    fireEvent.change(screen.getByLabelText("Due on day"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(replace).toHaveBeenCalledWith("/safe-to-spend/setup?step=2&from=account");
  });
});

// Dec 7 (safe to spend v2.1, phase 3): with money in but no set payday, the
// least the student makes is the question after the set-aside, from Budget
// answers too, so it can be changed there.
describe("SetupFlow, then the least the student makes", () => {
  const bills = (["rent", "phone", "tuition", "groceries", "car"] as const).map((bill) => ({ bill, coveredBy: "none" as const, monthlyCents: null, dueDay: null }));
  const income = { irregular: { averageMonthlyCents: 121_000, lowestMonthlyCents: 98_000, months: 3, suggestedMonthlyCents: 98_000 }, leastMonthlyCents: 98_000, paycheckQuestion: null };

  it("goes on to the question after saving, from Profile back to Profile after it", async () => {
    saveSafeToSpendAnswers.mockResolvedValue({ kind: "ok", data: { income } });
    render(<SetupFlow step={6} savedBills={bills} savedSetAsideCents={0} answered fromAccount />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(replace).toHaveBeenCalledWith("/safe-to-spend/income?from=account");
  });

  it("with a paycheck on a schedule (no irregular income), straight to Home as before", async () => {
    saveSafeToSpendAnswers.mockResolvedValue({ kind: "ok", data: { income: { ...income, irregular: null } } });
    render(<SetupFlow step={6} savedBills={bills} savedSetAsideCents={0} answered={false} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "See safe to spend" })));
    expect(replace).toHaveBeenCalledWith("/home");
  });
});
