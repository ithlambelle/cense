// @vitest-environment jsdom
// Created with Claude Code (2026-12-07). The bill cushion's "i" (Ben, Dec 7:
// "student won't understand what this cushion means. Education must be built
// in."): a real button beside the line, named for screen readers, that opens
// three short lines from the plan's own fields and closes again.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
const { track } = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ SENSITIVE: "ph-sensitive", track: (...args: unknown[]) => track(...args) }));

import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import { computeSafeToSpend, type BillAnswer } from "@/lib/safe-to-spend/compute";
import { cushionExplainer, cushionLine } from "@/lib/safe-to-spend/copy";
import { planSafeToSpend, type PlanInput } from "@/lib/safe-to-spend/plan";

import { BillCushionInfo } from "./bill-cushion-info";
import { SafeToSpendHome } from "./home-card";
import { HowItAddsUp } from "./how-it-adds-up";

afterEach(() => {
  cleanup();
  track.mockClear();
});

const NAME = "What’s a bill cushion?";
const BANK = "11111111-1111-4111-8111-111111111111";
// Casey (plan.test.ts): $1,000 on the 1st, rent $700 on the 1st and phone $40
// on the 10th both paid, $170 on Nov 11. Pace (1,000 − 740) ÷ 30 days in
// November → 866¢; at the pace the cash is lowest Dec 31 at 43,000 − 51 × 866
// = −$11.66, so an $11.66 cushion over the 52 days to Jan 1: 1,166 ÷ 52 =
// 22.4 → 23¢ a day, ready Dec 31 (1,166 ÷ 23 = 50.7 → 51 days).
// (Dec 8: Oct 31's $110 cushion, half the pace on October's last day, is now
// spread over the look-ahead, and the look-ahead is that day's number.)
const BILLS: BillAnswer[] = [
  { bill: "rent", coveredBy: "me", monthlyCents: 70000, dueDay: 1 },
  { bill: "phone", coveredBy: "me", monthlyCents: 4000, dueDay: 10 },
  { bill: "tuition", coveredBy: "family", monthlyCents: null, dueDay: null },
  { bill: "groceries", coveredBy: "none", monthlyCents: null, dueDay: null },
  { bill: "car", coveredBy: "none", monthlyCents: null, dueDay: null },
];
const RENT_PAID = { postedOn: "2026-11-01", amountCents: 70000, category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_RENT" };
const PHONE_PAID = { postedOn: "2026-11-10", amountCents: 4000, category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_TELEPHONE" };
const casey = (input: Partial<PlanInput> = {}) =>
  planSafeToSpend({
    today: "2026-11-11",
    accounts: [{ kind: "cash", counted: true, balanceCents: 17000 }],
    bills: BILLS,
    savingsMonthlyCents: 0,
    income: [{ name: "Job", familySupport: false, amountCents: 100000, cadence: "monthly", paydayDay: 1, nextDate: "2026-12-01" }],
    payments: [RENT_PAID, PHONE_PAID],
    spentThisMonthCents: null,
    ...input,
  });
const SUM = computeSafeToSpend({ accounts: [{ name: "Checking", mask: "0000", kind: "cash", balanceCents: 17000 }], bills: BILLS, setAsideCents: 0, today: "2026-11-11" });

function home(plan = casey()): SafeToSpend {
  return {
    institutionName: "Bank",
    status: "active",
    linkedAt: "2026-10-01T12:00:00.000Z",
    refreshedAt: new Date().toISOString(),
    answered: true,
    bankUpdateAt: null,
    banks: [{ id: BANK, institutionName: "Bank", status: "active", linkedAt: "2026-10-01T12:00:00.000Z", refreshedAt: new Date().toISOString(), bankUpdateAt: null }],
    accounts: [{ name: "Checking", mask: "0000", kind: "cash", balanceCents: 17000, bankId: BANK, accountId: null, subtype: null, counted: true }],
    bills: BILLS,
    ...SUM,
    dailyCents: plan.dailyCents,
    plan,
  };
}

describe("the bill cushion line and its explainer", () => {
  it("the line says why, and the explainer is three short lines from the plan's fields", () => {
    const plan = casey();
    expect(plan.cushion).toEqual({ neededCents: 1_166, dailyCents: 23, readyBy: "2026-12-31" });
    expect(cushionLine(plan)).toBe("Building a $11 bill cushion by Dec 31, so bills never wait on payday");
    // $11.66 shown as $11 (never more generous than the math); $0.23 a day; Dec 31.
    expect(cushionExplainer(plan)).toEqual([
      "A $11 cushion is money kept in your account, so bills due before payday are paid on time.",
      "We set aside $0.23 a day until Dec 31. Then your full daily amount comes back.",
      // True for a student with no rent too (review of phase 2, Dec 7).
      "So you’re never waiting on a paycheck to pay your bills.",
    ]);
  });

  it("with no date (past a year at half the pace): built at half the pace until it's built", () => {
    // $1,000 on the 28th, rent $990 on the 8th, $0 (plan.test.ts): $996.72 at 16¢ a day.
    const plan = planSafeToSpend({ today: "2026-12-07", accounts: [{ kind: "cash", counted: true, balanceCents: 0 }], bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 99000, dueDay: 8 }], savingsMonthlyCents: 0, income: [{ name: "Job", familySupport: false, amountCents: 100000, cadence: "monthly", paydayDay: 28, nextDate: "2026-12-28" }], spentThisMonthCents: null });
    expect(cushionLine(plan)).toBe("Building a $996 bill cushion, so bills never wait on payday");
    expect(cushionExplainer(plan)?.[1]).toBe("We set aside $0.16 a day until it’s built. Then your full daily amount comes back.");
  });

  it("no cushion: no line, no explainer, no button", () => {
    const plan = casey({ accounts: [{ kind: "cash", counted: true, balanceCents: 500000 }] });
    expect(plan.cushion).toBeNull();
    expect(cushionExplainer(plan)).toBeNull();
    render(<BillCushionInfo plan={plan} place="home" />);
    expect(screen.queryByRole("button", { name: NAME })).toBeNull();
  });

  it("on Home, the line under the number has a real button named for screen readers", () => {
    render(<SafeToSpendHome safeToSpend={home()} />);
    const card = screen.getByRole("region", { name: "Safe to spend" });
    expect(card.textContent).toContain("Building a $11 bill cushion by Dec 31, so bills never wait on payday");
    const button = within(card).getByRole("button", { name: NAME });
    expect(button.tagName).toBe("BUTTON");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    // Above the card's link to Your money, so a tap opens the explainer.
    expect(button.className).toContain("z-10");
    // Keyboard: it takes focus (a native button: Enter and Space press it).
    button.focus();
    expect(document.activeElement).toBe(button);
  });

  it("opens a sheet with the three lines, and closes with its Close button", async () => {
    const plan = casey();
    render(<SafeToSpendHome safeToSpend={home(plan)} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    const button = screen.getByRole("button", { name: NAME });
    button.focus();
    await act(async () => fireEvent.click(button));
    const dialog = await screen.findByRole("dialog", { name: NAME });
    expect(within(dialog).getAllByRole("listitem").map((item) => item.textContent)).toEqual(cushionExplainer(plan));
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Close" })));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("counts each open, with where (Ben, Dec 8), and never an amount", async () => {
    render(<SafeToSpendHome safeToSpend={home()} />);
    expect(track).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: NAME })));
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("bill_cushion_info_viewed", { place: "home" });
  });

  it("from How it adds up, the place is how_it_adds_up", async () => {
    render(<BillCushionInfo plan={casey()} place="how_it_adds_up" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: NAME })));
    expect(track).toHaveBeenCalledWith("bill_cushion_info_viewed", { place: "how_it_adds_up" });
  });

  it("closes with Escape, and gives focus back to the button", async () => {
    render(<SafeToSpendHome safeToSpend={home()} />);
    const button = screen.getByRole("button", { name: NAME });
    button.focus();
    await act(async () => fireEvent.click(button));
    const dialog = await screen.findByRole("dialog", { name: NAME });
    // Focus moves into the sheet while it is open.
    await vi.waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await act(async () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("opened by a tap that never focused it (iOS Safari), Close still gives focus back to the button", async () => {
    render(<SafeToSpendHome safeToSpend={home()} />);
    const button = screen.getByRole("button", { name: NAME });
    // No button.focus(): Safari on iPhone does not focus a tapped button.
    await act(async () => fireEvent.click(button));
    const dialog = await screen.findByRole("dialog", { name: NAME });
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Close" })));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("in How it adds up, the cushion row's line has the same button", () => {
    const plan = casey();
    render(<HowItAddsUp sum={SUM} plan={plan} cardCount={0} bills={BILLS} today="2026-11-11" />);
    fireEvent.click(screen.getByRole("button", { name: "How it adds up" }));
    const list = screen.getByRole("list", { name: "How it adds up" });
    expect(within(list).getByRole("button", { name: NAME })).toBeTruthy();
  });

  it("when the look-ahead is the number, the cushion is a note with the button", () => {
    // Casey on Nov 2 with $160 after rent (plan.test.ts): the look-ahead's
    // $4.13 (12,000 ÷ 29 days to Nov 30) is the number, and the cushion is a
    // note: at the 866¢ pace the cash is lowest Dec 31 at 38,000 − 60 × 866 =
    // −13,960¢, $139, at 229¢ a day (13,960 ÷ 61), ready Jan 1.
    const plan = casey({ today: "2026-11-02", accounts: [{ kind: "cash", counted: true, balanceCents: 16000 }], payments: [RENT_PAID] });
    expect(plan.limitedBy).toBe("safety");
    render(<HowItAddsUp sum={SUM} plan={plan} cardCount={0} bills={BILLS} today="2026-11-02" />);
    fireEvent.click(screen.getByRole("button", { name: "How it adds up" }));
    const notes = screen.getByRole("list", { name: "About this number" });
    const note = within(notes).getByText(/Building a \$139 bill cushion by Jan 1, so bills never wait on payday/);
    expect(within(note).getByRole("button", { name: NAME })).toBeTruthy();
  });
});

// Dec 7 (phase 3): Home asks one income question at most, under the number.
describe("Home's income question", () => {
  it("shows the paycheck question under the number, and nothing when there is none", () => {
    const question = { kind: "confirm" as const, key: "a".repeat(64), name: "Campus Cafe", amountCents: 48_000, cadence: "biweekly" as const, cue: "bank_line" as const };
    const { rerender } = render(<SafeToSpendHome safeToSpend={{ ...home(), income: { irregular: null, leastMonthlyCents: null, paycheckQuestion: question } }} />);
    const regions = screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"));
    expect(regions).toEqual(["Safe to spend", "Is this your paycheck?"]);
    rerender(<SafeToSpendHome safeToSpend={{ ...home(), income: { irregular: null, leastMonthlyCents: null, paycheckQuestion: null } }} />);
    expect(screen.queryByRole("region", { name: "Is this your paycheck?" })).toBeNull();
  });
});
