// @vitest-environment jsdom
// Created with Claude Code (2026-11-26). Home's next step card (N1 pattern):
// what it shows, its two analytics events, and what it stands in for on Home.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/home", useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));
const track = vi.fn();
vi.mock("@/lib/analytics", () => ({ SENSITIVE: "ph-sensitive", track: (...args: unknown[]) => track(...args) }));

import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import { listCards } from "@/lib/cards/catalog";
import { nextStep, type NextStepInputs } from "@/lib/home/next-step";
import { homeState } from "@/lib/home/state";
import { computeResult } from "@/lib/results/compute";

import { HomeView } from "./home-view";
import { NextStepCard } from "./next-step-card";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const BANK = { answered: true, budgetChecked: true, lastMonth: null, essentialsCents: 92_500, savingsCents: 50_000, hasCardAccount: true };
const inputs = (extra: Partial<NextStepInputs & { canLink: true }> = {}): NextStepInputs & { canLink: true } => ({ bank: BANK, canLink: true, approvedCards: [], cardTracked: false, quiz: "unfinished", goal: null, ...extra });
const card = () => screen.getByRole("region", { name: "Start your emergency fund" });

describe("NextStepCard", () => {
  it("shows the eyebrow, the title, why this step first, one button, and no source line", () => {
    render(<NextStepCard step={nextStep(inputs())} />);
    const region = card();
    expect(within(region).getByText("Your next step")).toBeTruthy();
    expect(within(region).getByRole("heading", { level: 2, name: "Start your emergency fund" })).toBeTruthy();
    expect(within(region).getByText("Why this step first")).toBeTruthy();
    expect(within(region).getByText(/^You have \$500 in savings and similar accounts\./)).toBeTruthy();
    // The why line carries the student's own amounts: masked in session replay.
    expect(within(region).getByText(/^You have \$500/).closest(".ph-sensitive")).not.toBeNull();
    const links = within(region).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([["Start my emergency fund", "/start/goal?preset=emergency_fund"]]);
    expect(within(region).queryByText(/flowchart/)).toBeNull();
  });

  it("counts the step viewed, and the click, with the rule's id only", () => {
    const { rerender } = render(<NextStepCard step={nextStep(inputs())} />);
    expect(track).toHaveBeenCalledWith("next_step_viewed", { step: "start_emergency_fund" });
    fireEvent.click(within(card()).getByRole("link"));
    expect(track).toHaveBeenCalledWith("next_step_clicked", { step: "start_emergency_fund" });
    // A new step is counted again; the same one re-rendered is not.
    track.mockClear();
    rerender(<NextStepCard step={nextStep(inputs())} />);
    expect(track).not.toHaveBeenCalled();
    rerender(<NextStepCard step={nextStep(inputs({ goal: { preset: "emergency_fund", name: "Emergency fund", accepted: true, plan: "set", short: null } }))} />);
    expect(track).toHaveBeenCalledWith("next_step_viewed", { step: "your_goals" });
  });
});

describe("Home with a next step", () => {
  const NONE = computeResult(undefined, listCards());
  const linked = (extra: Partial<SafeToSpend> = {}): SafeToSpend => ({
    institutionName: "First Platypus Bank",
    status: "active",
    linkedAt: "2026-11-20T00:00:00.000Z",
    refreshedAt: new Date().toISOString(),
    answered: true,
    banks: [{ id: "11111111-1111-4111-8111-111111111111", institutionName: "Bank", status: "active", linkedAt: "2026-11-01T12:00:00.000Z", refreshedAt: null, bankUpdateAt: null }],
    accounts: [],
    bills: [],
    setAsideCents: 0,
    cashCents: 105_000,
    cardCents: 0,
    billsCents: 0,
    leftCents: 105_000,
    days: 30,
    dailyCents: 3_500,
    ...extra,
  });

  it("sits under safe to spend", () => {
    render(<HomeView state={homeState([], NONE, 0)} initial="M" safeToSpend={linked()} nextStep={nextStep(inputs())} />);
    const hero = screen.getByRole("region", { name: "Safe to spend" });
    expect(hero.compareDocumentPosition(card()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("Link your bank stands in for the safe-to-spend invite, with no source line", () => {
    render(<HomeView state={homeState([], NONE, 0)} initial="M" safeToSpend={null} nextStep={nextStep(inputs({ bank: null }))} />);
    const region = screen.getByRole("region", { name: "Link your bank" });
    expect(within(region).queryByText(/flowchart/)).toBeNull();
    expect(screen.queryByRole("region", { name: "See what’s safe to spend" })).toBeNull();
  });

  it("Check your budget stands in for Finish safe to spend before the bank is read, not after", () => {
    const unread = nextStep(inputs({ bank: { ...BANK, answered: false, budgetChecked: false } }));
    const { unmount } = render(<HomeView state={homeState([], NONE, 0)} initial="M" safeToSpend={linked({ answered: false })} nextStep={unread} />);
    expect(screen.getByRole("region", { name: "Check your budget" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Finish safe to spend" })).toBeNull();
    unmount();
    const unchecked = nextStep(inputs({ bank: { ...BANK, budgetChecked: false } }));
    render(<HomeView state={homeState([], NONE, 0)} initial="M" safeToSpend={linked()} nextStep={unchecked} />);
    expect(screen.getByRole("region", { name: "Check your budget" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Safe to spend" })).toBeTruthy();
  });

  // Found by the quiz prompt's button, not its heading, which #151 rewords.
  it("Find a card that fits stands in for the quiz prompt; other steps leave it", () => {
    const { unmount } = render(
      <HomeView state={homeState([], NONE, 0)} initial="M" safeToSpend={linked()} nextStep={nextStep(inputs({ bank: { ...BANK, savingsCents: 200_000, hasCardAccount: false } }))} />,
    );
    expect(screen.getByRole("region", { name: "Find a card that fits" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Start the quiz" })).toBeNull();
    // I already have a card stays: the card may be at another bank.
    expect(screen.getByRole("link", { name: "I already have a card" })).toBeTruthy();
    unmount();
    render(<HomeView state={homeState([], NONE, 0)} initial="M" safeToSpend={linked()} nextStep={nextStep(inputs())} />);
    expect(screen.getByRole("link", { name: "Start the quiz" })).toBeTruthy();
  });

  it("is left out when there is no step", () => {
    render(<HomeView state={homeState([], NONE, 0)} initial="M" safeToSpend={linked()} />);
    expect(screen.queryByText("Your next step")).toBeNull();
  });

  // Production, outside the bank pilot (Ben, Dec 4): a real next step, then one
  // quiet line where the bank invite would be, with no button and no sandbox.
  it("a student who cannot link a bank yet gets a step that needs no bank and one quiet coming-soon line", () => {
    render(<HomeView state={homeState([], NONE, 0)} initial="M" bankCannotLink="none" nextStep={nextStep({ ...inputs(), bank: null, canLink: false })} />);
    const step = screen.getByRole("region", { name: "Find a card that fits" });
    expect(within(step).getByRole("link", { name: "Take the card quiz" })).toBeTruthy();
    // It stands in for the quiz prompt, as it does for a pilot student.
    expect(screen.queryByRole("link", { name: "Start the quiz" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Link your bank" })).toBeNull();
    expect(screen.queryByRole("region", { name: "See what’s safe to spend" })).toBeNull();
    const soon = screen.getByText("Bank linking is opening to more students soon.");
    expect(soon.tagName).toBe("P");
    expect(soon.querySelector("a, button")).toBeNull();
    expect(step.compareDocumentPosition(soon) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/sandbox|test bank/i)).toBeNull();
  });

  it("tells a pilot student with no room left to ask for a new spot, not that linking is coming", () => {
    render(<HomeView state={homeState([], NONE, 0)} initial="M" bankCannotLink="full" nextStep={nextStep({ ...inputs(), bank: null, canLink: false })} />);
    expect(screen.getByText("To link a bank, ask the Cense team for a new pilot spot.")).toBeTruthy();
    expect(screen.queryByText(/opening to more students/)).toBeNull();
  });

  it("shows the coming-soon line alone when no step is left", () => {
    render(<HomeView state={homeState([], NONE, 0)} initial="M" bankCannotLink="none" nextStep={null} />);
    expect(screen.queryByText("Your next step")).toBeNull();
    expect(screen.getByText("Bank linking is opening to more students soon.")).toBeTruthy();
  });

  it("never shows the coming-soon line to a pilot student or a linked one", () => {
    const { unmount } = render(<HomeView state={homeState([], NONE, 0)} initial="M" safeToSpend={null} nextStep={nextStep(inputs({ bank: null }))} />);
    expect(screen.getByRole("region", { name: "Link your bank" })).toBeTruthy();
    expect(screen.queryByText("Bank linking is opening to more students soon.")).toBeNull();
    unmount();
    render(<HomeView state={homeState([], NONE, 0)} initial="M" safeToSpend={linked()} nextStep={nextStep(inputs())} />);
    expect(screen.queryByText("Bank linking is opening to more students soon.")).toBeNull();
  });
});
