// @vitest-environment jsdom
// Created with Claude Code (2026-12-23). Saying a payment wasn't really
// spending: the two-tap payback, a typed part, a transfer, Undo, and
// a save that fails. Made-up payments.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = { replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const api = vi.hoisted(() => ({ loadSpending: vi.fn(), saveCorrection: vi.fn(), undoCorrection: vi.fn() }));
vi.mock("@/lib/api-client/spending", () => api);
const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", async (original) => ({ ...(await original<object>()), track }));

import type { SpendingData } from "@/lib/api-client/spending";

import { SpendingSheet } from "./spending-sheet";

const dinner = { key: "d", postedOn: "2026-12-10", name: "Lucia", amountCents: 12_000, leftOutCents: 0, refundedCents: 0, corrected: false };
const coffee = { key: "c", postedOn: "2026-12-11", name: "Tatte", amountCents: 500, leftOutCents: 0, refundedCents: 0, corrected: false };
const refund = { key: "r", postedOn: "2026-12-12", name: "Uniqlo", amountCents: -200, leftOutCents: 0, refundedCents: 0, corrected: false };
const maya = { key: "m", postedOn: "2026-12-12", name: "Venmo", amountCents: 12_000, likely: true };
const START: SpendingData = { month: "2026-12-01", totalCents: 12_300, dailyCents: 0, leftCents: -9_000, refundsOverCents: 0, available: true, hasBills: true, counted: [dinner, coffee, refund], notCounted: [], moneyIn: [maya] };
const AFTER: SpendingData = { ...START, totalCents: 300, dailyCents: 1_375, leftCents: 3_000, refundsOverCents: 0, counted: [coffee, refund], notCounted: [{ ...dinner, leftOutCents: 12_000, corrected: true }], moneyIn: [] };
const ok = (data: SpendingData) => ({ kind: "ok", data });

const show = async (data: SpendingData = START) => {
  api.loadSpending.mockResolvedValue(ok(data));
  render(<SpendingSheet open month="2026-12-01" onClose={vi.fn()} />);
  await screen.findByRole("list", { name: "Spent in December" });
};
const tap = async (name: string | RegExp) => {
  await act(async () => void fireEvent.click(screen.getByRole("button", { name })));
};

beforeEach(() => {
  api.saveCorrection.mockResolvedValue(ok(AFTER));
  api.undoCorrection.mockResolvedValue(ok(START));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SpendingSheet", () => {
  it("a dinner paid back in full is two taps, and the daily number changes", async () => {
    await show();
    expect(screen.getByText(/\$0/, { selector: "span" })).toBeTruthy();
    await tap(/Lucia/);
    expect((screen.getByRole("checkbox", { name: /Venmo/ }) as HTMLInputElement).checked).toBe(true);
    await tap("Leave out $120");
    expect(api.saveCorrection).toHaveBeenCalledWith("2026-12-01", "d", { paidBackBy: ["m"] });
    expect(screen.getByRole("status").textContent).toBe("Left out $120.");
    expect(screen.getByText(/\$13\.75/)).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Not counted" })).getByText("Lucia")).toBeTruthy();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("spending_corrected", { how: "paid_back" });
  });

  it("still $0 after a correction: how far over they are goes down, so the tap shows", async () => {
    api.saveCorrection.mockResolvedValueOnce(ok({ ...AFTER, dailyCents: 0, leftCents: -4_000 }));
    await show();
    expect(screen.getByText("Over by $90 this month")).toBeTruthy();
    await tap(/Lucia/);
    await tap("Leave out $120");
    expect(screen.getByText("Over by $40 this month")).toBeTruthy();
  });

  it("focus goes to Undo after a save, and back to the payment after Undo", async () => {
    await show();
    await tap(/Lucia/);
    expect(document.activeElement?.textContent).toContain("Back to the list");
    await tap("Leave out $120");
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Undo, count Lucia $120 again"));
    await tap("Undo, count Lucia $120 again");
    expect(api.undoCorrection).toHaveBeenCalledWith("2026-12-01", "d");
    expect(screen.getByRole("status").textContent).toBe("Lucia counts again.");
    await waitFor(() => expect(document.activeElement?.textContent).toContain("Lucia"));
  });

  it("a typed amount takes the place of the ticked deposit, and is checked before it is sent", async () => {
    await show();
    await tap(/Lucia/);
    const field = screen.getByLabelText("Or type what came back");
    fireEvent.change(field, { target: { value: "500" } });
    expect((screen.getByRole("checkbox", { name: /Venmo/ }) as HTMLInputElement).checked).toBe(false);
    await act(async () => void fireEvent.submit(field.closest("form")!));
    expect(screen.getByRole("alert").textContent).toBe("Type an amount up to $120.");
    expect(api.saveCorrection).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "40" } });
    await tap("Leave out $40");
    expect(api.saveCorrection).toHaveBeenCalledWith("2026-12-01", "d", { leftOutCents: 4_000 });
    expect(track).toHaveBeenCalledWith("spending_corrected", { how: "typed" });
  });

  it("a transfer between their own accounts leaves out the whole payment", async () => {
    await show({ ...START, moneyIn: [] });
    await tap(/Tatte/);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect((screen.getByRole("button", { name: "Leave it out" }) as HTMLButtonElement).disabled).toBe(true);
    await tap("This was a bank transfer");
    expect(api.saveCorrection).toHaveBeenCalledWith("2026-12-01", "c", { leftOutCents: 500 });
  });

  it("a failed save says so and keeps what was chosen", async () => {
    api.saveCorrection.mockResolvedValueOnce({ kind: "failed", message: "You’re offline." });
    await show();
    await tap(/Lucia/);
    await tap("Leave out $120");
    expect(screen.getByRole("alert").textContent).toBe("You’re offline.");
    expect((screen.getByRole("checkbox", { name: /Venmo/ }) as HTMLInputElement).checked).toBe(true);
    expect(router.refresh).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });

  it("a transfer being saved shows on its own button, and neither can be pressed again", async () => {
    let finish: (value: unknown) => void = () => {};
    api.saveCorrection.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await show();
    await tap(/Lucia/);
    await tap("This was a bank transfer");
    const busy = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-busy");
    expect([busy("This was a bank transfer"), busy("Leave out $120")]).toEqual(["true", null]);
    await tap("This was a bank transfer");
    await tap("Leave out $120");
    await act(async () => finish(ok(AFTER)));
    expect(api.saveCorrection).toHaveBeenCalledTimes(1);
    expect(api.saveCorrection).toHaveBeenCalledWith("2026-12-01", "d", { leftOutCents: 12_000 });
  });

  it("two quick taps save once", async () => {
    let finish: (value: unknown) => void = () => {};
    api.saveCorrection.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await show();
    await tap(/Lucia/);
    const form = screen.getByLabelText("Or type what came back").closest("form")!;
    await act(async () => { fireEvent.submit(form); });
    await act(async () => { fireEvent.submit(form); });
    await act(async () => finish(ok(AFTER)));
    expect(api.saveCorrection).toHaveBeenCalledTimes(1);
  });

  it("a payment partly left out shows what still counts, and only offers Undo", async () => {
    await show({ ...START, counted: [{ ...dinner, leftOutCents: 4_000, corrected: true }, coffee] });
    const row = screen.getByRole("button", { name: /Lucia/ });
    expect(row.textContent).toContain("$80");
    expect(row.textContent).toContain("$40 left out");
    await tap(/Lucia/);
    expect(screen.queryByRole("checkbox")).toBeNull();
    await tap("Undo");
    expect(api.undoCorrection).toHaveBeenCalledWith("2026-12-01", "d");
  });

  // Review, Dec 23: each of these was wrong before.
  it("a purchase already refunded cannot be left out as well; half refunded, only the rest can", async () => {
    await show({ ...START, counted: [{ ...dinner, refundedCents: 12_000 }, { ...coffee, refundedCents: 200 }], moneyIn: [] });
    expect(screen.queryByRole("button", { name: /Lucia/ })).toBeNull();
    expect(screen.getByText("Refunded")).toBeTruthy();
    await tap(/Tatte/);
    await tap("This was a bank transfer");
    expect(api.saveCorrection).toHaveBeenCalledWith("2026-12-01", "c", { leftOutCents: 300 });
  });

  it("refunds for earlier months' purchases have their own row, so the list adds up", async () => {
    await show({ ...START, totalCents: 500, refundsOverCents: 200, counted: [coffee, refund] });
    expect(screen.getByText("Refunds from before").parentElement!.textContent).toContain("+$2");
  });

  it("the rest of a bill a roommate paid half of can still be undone", async () => {
    await show({ ...START, notCounted: [{ ...dinner, name: "Rent", leftOutCents: 6_000, corrected: true }] });
    expect(screen.getByText("$60 left out, the rest is a bill")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Undo, count Rent $60 again" })).toBeTruthy();
  });

  it("a list asked for before a save never replaces the save's answer", async () => {
    const view = render(<SpendingSheet open={false} month="2026-12-01" onClose={vi.fn()} />);
    api.loadSpending.mockResolvedValueOnce(ok(START));
    view.rerender(<SpendingSheet open month="2026-12-01" onClose={vi.fn()} />);
    await screen.findByRole("list", { name: "Spent in December" });
    view.rerender(<SpendingSheet open={false} month="2026-12-01" onClose={vi.fn()} />);
    let late: (value: unknown) => void = () => {};
    api.loadSpending.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    view.rerender(<SpendingSheet open month="2026-12-01" onClose={vi.fn()} />);
    await tap(/Lucia/);
    await tap("Leave out $120");
    await act(async () => late(ok(START)));
    expect(screen.getByRole("button", { name: /^Undo, count Lucia/ })).toBeTruthy();
  });

  it("Back waits for a save, so its answer never lands on another payment", async () => {
    let finish: (value: unknown) => void = () => {};
    api.saveCorrection.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await show();
    await tap(/Lucia/);
    await tap("Leave out $120");
    await tap("Back to the list");
    expect(screen.getByRole("dialog", { name: "Lucia" })).toBeTruthy();
    await act(async () => finish({ kind: "failed", message: "You’re offline." }));
    expect(screen.getByRole("alert").textContent).toBe("You’re offline.");
    await tap("Back to the list");
    expect(screen.getByRole("dialog", { name: "Spent in December" })).toBeTruthy();
  });

  it("closed and opened again mid-save, the older list never replaces the save's answer", async () => {
    const view = render(<SpendingSheet open month="2026-12-01" onClose={vi.fn()} />);
    await screen.findByRole("list", { name: "Spent in December" });
    let saved: (value: unknown) => void = () => {};
    let late: (value: unknown) => void = () => {};
    api.saveCorrection.mockReturnValueOnce(new Promise((resolve) => (saved = resolve)));
    await tap(/Lucia/);
    await tap("Leave out $120");
    await tap("Close");
    view.rerender(<SpendingSheet open={false} month="2026-12-01" onClose={vi.fn()} />);
    api.loadSpending.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    view.rerender(<SpendingSheet open month="2026-12-01" onClose={vi.fn()} />);
    await act(async () => saved(ok(AFTER)));
    await act(async () => late(ok(START)));
    expect(screen.getByRole("button", { name: /^Undo, count Lucia/ })).toBeTruthy();
  });

  it("no payment opens while an Undo runs, so its error stays in the list", async () => {
    let finish: (value: unknown) => void = () => {};
    api.undoCorrection.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await show(AFTER);
    await tap(/^Undo/);
    await tap(/Tatte/);
    expect(screen.getByRole("dialog", { name: "Spent in December" })).toBeTruthy();
    await act(async () => finish({ kind: "failed", message: "You’re offline." }));
    expect(screen.getByRole("alert").textContent).toBe("You’re offline.");
  });

  it("left out, then refunded: it can still be undone", async () => {
    await show({ ...START, counted: [{ ...dinner, refundedCents: 12_000, corrected: true }] });
    await tap(/Lucia/);
    await tap("Undo");
    expect(api.undoCorrection).toHaveBeenCalledWith("2026-12-01", "d");
  });

  it("two quick taps on Undo send one", async () => {
    let finish: (value: unknown) => void = () => {};
    api.undoCorrection.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await show(AFTER);
    await tap(/^Undo/);
    await tap(/^Undo/);
    await act(async () => finish(ok(START)));
    expect(api.undoCorrection).toHaveBeenCalledTimes(1);
  });

  it("more than four deposits are a tap away", async () => {
    await show({ ...START, moneyIn: [1, 2, 3, 4, 5].map((n) => ({ ...maya, key: `m${n}`, amountCents: n * 100 })) });
    await tap(/Lucia/);
    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
    await tap("Show more");
    expect(screen.getAllByRole("checkbox")).toHaveLength(5);
  });

  it("a refund cannot be tapped, and before the migration nothing can", async () => {
    await show();
    expect(screen.queryByRole("button", { name: /Uniqlo/ })).toBeNull();
    cleanup();
    await show({ ...START, available: false });
    expect(screen.queryByRole("button", { name: /Lucia/ })).toBeNull();
    expect(screen.queryByText(/Tap it/)).toBeNull();
  });

  it("a list that cannot load says so and can be tried again; signed out goes to sign in", async () => {
    api.loadSpending.mockResolvedValueOnce({ kind: "failed", message: "Something went wrong." });
    render(<SpendingSheet open month="2026-12-01" onClose={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toBe("Something went wrong.");
    api.loadSpending.mockResolvedValueOnce({ kind: "signed-out" });
    await tap("Try again");
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
  });
});
