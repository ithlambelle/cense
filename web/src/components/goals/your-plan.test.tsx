// @vitest-environment jsdom
// Created with Claude Code (2026-11-26). Your plan: the month in four lines,
// Accept saves the set-aside with the student's bills unchanged, then Home.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));
const saveSafeToSpendAnswers = vi.fn();
vi.mock("@/lib/api-client/safe-to-spend", () => ({ saveSafeToSpendAnswers: (...args: unknown[]) => saveSafeToSpendAnswers(...args) }));
const acceptGoalPlan = vi.fn();
vi.mock("@/lib/api-client/goals", () => ({ acceptGoalPlan: (...args: unknown[]) => acceptGoalPlan(...args) }));
const track = vi.fn();
vi.mock("@/lib/analytics", () => ({ SENSITIVE: "ph-sensitive", track: (...args: unknown[]) => track(...args) }));

import type { Goal } from "@/lib/api/goals";
import type { BillAnswer } from "@/lib/api-client/safe-to-spend";
import { planSummary } from "@/lib/goals/plan";
import { computeSafeToSpend } from "@/lib/safe-to-spend/compute";
import { planSafeToSpend, type PlanInput, type SafeToSpendPlan } from "@/lib/safe-to-spend/plan";

import { HowItAddsUp } from "@/components/safe-to-spend/how-it-adds-up";
import { planMonthLines } from "@/components/safe-to-spend/month-lines";

import { YourPlan } from "./your-plan";

const GOAL: Goal = {
  preset: "emergency_fund",
  name: "Emergency fund",
  amountCents: 124_000,
  targetDate: "2027-05-26",
  dateChosen: false,
  monthlyCents: 20_667,
  acceptedMonthlyCents: null,
  updatedAt: "2026-11-26T15:00:00.000Z",
};
const BILLS: BillAnswer[] = [
  { bill: "rent", coveredBy: "me", monthlyCents: 65_000, dueDay: 6 },
  { bill: "phone", coveredBy: "none", monthlyCents: null, dueDay: null },
  { bill: "tuition", coveredBy: "none", monthlyCents: null, dueDay: null },
  { bill: "groceries", coveredBy: "me", monthlyCents: 27_500, dueDay: 31 },
  { bill: "car", coveredBy: "none", monthlyCents: null, dueDay: null },
];

function show({ goal = GOAL, income = 210_000 as number | null, previous = 0, fromAccount = false } = {}) {
  render(
    <YourPlan
      goal={goal}
      fromAccount={fromAccount}
      previousSetAsideCents={previous}
      summary={planSummary({ incomeCents: income, bills: BILLS, setAsideCents: goal.monthlyCents })}
    />,
  );
}
const rows = () => within(screen.getByRole("region", { name: "Each month" })).getAllByRole("listitem").map((row) => row.textContent);

afterEach(() => {
  vi.clearAllMocks();
  cleanup();
});

describe("YourPlan", () => {
  it("names the goal and its date, and shows the month in four lines", () => {
    show();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your plan");
    expect(screen.getByText("Emergency fund: $1,240 by May 26, 2027")).toBeTruthy();
    expect(rows()).toEqual(["Money in$2,100", "Bills$925", "Set aside for your goal$206.67", "Left for everything else$968.33"]);
  });

  it("says Short when the plan is more than comes in, and leaves money in out when there is none", () => {
    show({ income: 100_000 });
    expect(rows().at(-1)).toBe("Short$131.67");
    window.document.body.innerHTML = "";
    show({ income: null });
    expect(rows()).toEqual(["Bills$925", "Set aside for your goal$206.67"]);
  });

  it("says when it replaces an amount the student set aside before", () => {
    show({ previous: 5_000 });
    expect(screen.getByText("This replaces the $50 you set aside before.")).toBeTruthy();
  });

  it("saves only the set-aside, never the bills loaded with the page, then goes Home", async () => {
    acceptGoalPlan.mockResolvedValue({ kind: "ok", data: null });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Accept plan" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    expect(acceptGoalPlan).toHaveBeenCalledWith(20_667);
    expect(saveSafeToSpendAnswers).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith("goal_plan_saved", { preset: "emergency_fund" });
  });

  it("saves once on a double tap", async () => {
    let finish: (value: unknown) => void = () => {};
    acceptGoalPlan.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    show();
    const accept = screen.getByRole("button", { name: "Accept plan" });
    fireEvent.click(accept);
    fireEvent.click(accept);
    finish({ kind: "ok", data: null });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    expect(acceptGoalPlan).toHaveBeenCalledTimes(1);
  });

  it("says why a save failed and stays", async () => {
    acceptGoalPlan.mockResolvedValue({ kind: "failed", code: "data_unavailable", message: "Your data is temporarily unavailable. Please try again." });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Accept plan" }));
    expect(await screen.findByText("Your data is temporarily unavailable. Please try again.")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("reloads the plan when it was saved again in another tab, and says so", async () => {
    acceptGoalPlan.mockResolvedValue({ kind: "failed", code: "plan_changed", message: "x" });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Accept plan" }));
    expect(await screen.findByText("Your plan changed in another tab. Here it is now.")).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("will not accept a set-aside over $100,000 a month", () => {
    show({ goal: { ...GOAL, amountCents: 100_000_000, targetDate: "2026-12-26", monthlyCents: 100_000_000 } });
    expect(screen.getByText(/more than you can set aside in a month/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept plan" }));
    expect(acceptGoalPlan).not.toHaveBeenCalled();
  });

  it("for Pay off my card, sets nothing aside: safe to spend already holds the balance back, and the step is the full statement balance", async () => {
    const card: Goal = { ...GOAL, preset: "pay_off_card", name: "Pay off my card", amountCents: 31_000, monthlyCents: 0 };
    render(<YourPlan goal={card} previousSetAsideCents={0} summary={planSummary({ incomeCents: 180_000, bills: BILLS, setAsideCents: 0 })} autopayHref="/applications/a1/setup/autopay" />);
    expect(screen.getByText("Pay off my card: $310")).toBeTruthy();
    expect(screen.getByText("Safe to spend already holds your card balance back, so nothing more is set aside.")).toBeTruthy();
    expect(screen.getByText("Each month, pay the full statement balance.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Set up autopay" }).getAttribute("href")).toBe("/applications/a1/setup/autopay");
    expect(screen.queryByRole("region", { name: "Each month" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Accept plan" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    expect(acceptGoalPlan).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith("goal_plan_saved", { preset: "pay_off_card" });
  });

  it("leaves autopay out when there is no card to set it up on", () => {
    const card: Goal = { ...GOAL, preset: "pay_off_card", name: "Pay off my card", amountCents: 31_000, monthlyCents: 0 };
    render(<YourPlan goal={card} previousSetAsideCents={0} summary={planSummary({ incomeCents: null, bills: BILLS, setAsideCents: 0 })} autopayHref={null} />);
    expect(screen.queryByRole("link", { name: "Set up autopay" })).toBeNull();
  });

  it("goes back to Pick a goal from Edit and from the back arrow", () => {
    show();
    expect(screen.getByRole("link", { name: "Edit" }).getAttribute("href")).toBe("/start/goal");
    expect(screen.getByRole("link", { name: "Back to Pick a goal" }).getAttribute("href")).toBe("/start/goal");
  });

  it("seen again once accepted, says it is set and Done leaves without accepting it twice", () => {
    show({ goal: { ...GOAL, acceptedMonthlyCents: GOAL.monthlyCents }, previous: GOAL.monthlyCents });
    expect(screen.getByText("This plan is set. Tap Edit to change your goal.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept plan" })).toBeNull();
    expect(screen.getByRole("link", { name: "Done" }).getAttribute("href")).toBe("/home");
    expect(screen.getByRole("link", { name: "Edit" }).getAttribute("href")).toBe("/start/goal");
  });

  it("asks again when the set-aside was changed after the plan was accepted", () => {
    show({ goal: { ...GOAL, acceptedMonthlyCents: GOAL.monthlyCents }, previous: 5_000 });
    expect(screen.getByRole("button", { name: "Accept plan" })).toBeTruthy();
    expect(screen.queryByText("This plan is set. Tap Edit to change your goal.")).toBeNull();
  });

  it("opened from Profile, Back and Edit keep the flag and Accept returns to Profile", async () => {
    acceptGoalPlan.mockResolvedValue({ kind: "ok" });
    show({ fromAccount: true });
    expect(screen.getByRole("link", { name: "Back to Pick a goal" }).getAttribute("href")).toBe("/start/goal?from=account");
    expect(screen.getByRole("link", { name: "Edit" }).getAttribute("href")).toBe("/start/goal?from=account");
    fireEvent.click(screen.getByRole("button", { name: "Accept plan" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/settings"));
  });

  it("seen again from Profile once accepted, Done returns to Profile", () => {
    show({ goal: { ...GOAL, acceptedMonthlyCents: GOAL.monthlyCents }, previous: GOAL.monthlyCents, fromAccount: true });
    expect(screen.getByRole("link", { name: "Done" }).getAttribute("href")).toBe("/settings");
  });
});

// Ben, Dec 8: the plan said $135.45 left each month (last month's actual pay,
// no bills we found) while Home said $95.96 (the pay the planner counts going
// forward, Spotify included). With safe to spend v2 the plan shows How it adds
// up's own month, so the two can never disagree again.
describe("YourPlan with safe to spend v2", () => {
  // Jordan on staging, Dec 8: paid $612.50 every two weeks, rent $850 on the
  // 27th, phone $45 on the 6th, groceries about $55, Spotify found in the bank.
  const JORDAN_BILLS: BillAnswer[] = [
    { bill: "rent", coveredBy: "me", monthlyCents: 85_000, dueDay: 27 },
    { bill: "phone", coveredBy: "me", monthlyCents: 4_500, dueDay: 6 },
    { bill: "tuition", coveredBy: "none", monthlyCents: null, dueDay: null },
    { bill: "groceries", coveredBy: "me", monthlyCents: 5_538, dueDay: null },
    { bill: "car", coveredBy: "none", monthlyCents: null, dueDay: null },
  ];
  const JORDAN_GOAL: Goal = { ...GOAL, amountCents: 100_000, targetDate: "2027-06-08", monthlyCents: 16_667 };
  const jordan = (savedSetAsideCents: number, typed?: PlanInput["typed"]) =>
    planSafeToSpend({
      typed,
      today: "2026-12-08",
      accounts: [{ kind: "cash", counted: true, balanceCents: 164_000 }],
      bills: JORDAN_BILLS,
      savingsMonthlyCents: savedSetAsideCents,
      income: [{ name: "Brightway Cafe", familySupport: false, amountCents: 61_250, cadence: "biweekly", nextDate: "2026-12-21" }],
      foundBills: [{ name: "Spotify", amountCents: 1_199, nextDate: "2027-01-02", categoryDetailed: null }],
      spentThisMonthCents: 0,
    });
  const showV2 = (plan: SafeToSpendPlan, previous: number, goal: Goal = JORDAN_GOAL) =>
    render(
      <YourPlan
        goal={goal}
        previousSetAsideCents={previous}
        summary={planSummary({ incomeCents: 125_250, bills: JORDAN_BILLS, setAsideCents: goal.monthlyCents })}
        month={planMonthLines(plan, JORDAN_BILLS, false, goal.monthlyCents)}
      />,
    );
  // How it adds up's month: every row under "Your December" down to its
  // first Spending money row (Dec 9: one chain, pay down to the number).
  // There a month whose amount did not change since the 1st says "Spending
  // money", the same amount Your plan calls "Spending money each month".
  function homeMonth(plan: SafeToSpendPlan): (string | null)[] {
    render(<HowItAddsUp sum={computeSafeToSpend({ accounts: [], bills: JORDAN_BILLS, setAsideCents: 0, today: "2026-12-08" })} plan={plan} cardCount={0} bills={JORDAN_BILLS} today="2026-12-08" />);
    fireEvent.click(screen.getByRole("button", { name: "How it adds up" }));
    const items = within(screen.getByRole("list", { name: "How it adds up" })).getAllByRole("listitem").map((row) => row.textContent);
    const start = items.indexOf("Your December");
    const end = items.findIndex((text) => text?.startsWith("Spending money"));
    cleanup();
    return items.slice(start + 1, end + 1).map((text, index, all) => (index === all.length - 1 && !text?.startsWith("Spending money each month") ? text!.replace(/^Spending money/, "Spending money each month") : text));
  }

  it("once accepted, shows exactly Home's month: the pay counted going forward and the bills we found", () => {
    const plan = jordan(JORDAN_GOAL.monthlyCents);
    const home = homeMonth(plan);
    showV2(plan, JORDAN_GOAL.monthlyCents, { ...JORDAN_GOAL, acceptedMonthlyCents: JORDAN_GOAL.monthlyCents });
    expect(rows()).toEqual(home);
    expect(rows()).toEqual([
      "Pay$612.50 every two weeks, counted 2 a month$1,225",
      "Bills each monthRent, phone and groceries−$950.38",
      "Bills we foundSpotify−$11.99",
      "Savings goal−$166.67",
      "Spending money each month$95.96",
    ]);
    // Never last month's actual pay ($1,252.50 with the $640 paycheck).
    expect(screen.queryByText("$1,252.50")).toBeNull();
  });

  it("before Accept, shows the month with this goal's set-aside, and Home shows the same once it is saved", () => {
    showV2(jordan(0), 0);
    const before = rows();
    expect(before.at(-2)).toBe("Savings goal−$166.67");
    expect(before.at(-1)).toBe("Spending money each month$95.96");
    cleanup();
    expect(homeMonth(jordan(JORDAN_GOAL.monthlyCents))).toEqual(before);
  });

  // #201 (Yunho, Dec 8): numbers typed on This month show on Home's month, so
  // they show on the plan too, or the two disagree again.
  it("numbers typed on This month show on the plan exactly as on Home", () => {
    const typed: PlanInput["typed"] = { income: { monthlyCents: 140_000, typedOn: "2026-11-20" }, needs: { groceries: 20_000 } };
    const plan = jordan(JORDAN_GOAL.monthlyCents, typed);
    const home = homeMonth(plan);
    showV2(plan, JORDAN_GOAL.monthlyCents, { ...JORDAN_GOAL, acceptedMonthlyCents: JORDAN_GOAL.monthlyCents });
    expect(rows()).toEqual(home);
    // $1,400 − $950.38 − $11.99 − ($200 − $55.38) − $166.67 = $126.34.
    expect(rows()).toEqual([
      "PayYou typed on This month$1,400",
      "Bills each monthRent, phone and groceries−$950.38",
      "Bills we foundSpotify−$11.99",
      "You typed on This monthGroceries−$144.62",
      "Savings goal−$166.67",
      "Spending money each month$126.34",
    ]);
  });

  it("a goal more than is left shows Spending money each month below zero, as Home would", () => {
    const big = { ...JORDAN_GOAL, monthlyCents: 30_000 };
    showV2(jordan(0), 0, big);
    expect(rows().at(-1)).toBe("Spending money each month−$37.37");
  });
});
