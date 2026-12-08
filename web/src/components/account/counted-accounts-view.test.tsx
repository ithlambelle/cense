// @vitest-environment jsdom
// Created with Claude Code (2026-12-04). Settings, Safe to spend: every linked
// account with "Count this account in safe to spend", saved as it is ticked.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));

import type { SafeToSpendData } from "@/lib/api-client/safe-to-spend";

import { COUNT_LABEL, CountedAccountsView } from "./counted-accounts-view";

const PLATYPUS = "11111111-1111-4111-8111-111111111111";
const WEALTHFRONT = "22222222-2222-4222-8222-222222222222";
const bank = (id: string, institutionName: string) => ({ id, institutionName, status: "active" as const, linkedAt: "2026-11-01T12:00:00.000Z", refreshedAt: null, bankUpdateAt: null });
const DATA: SafeToSpendData = {
  institutionName: "First Platypus Bank",
  status: "active",
  linkedAt: "2026-11-01T12:00:00.000Z",
  refreshedAt: null,
  answered: true,
  bankUpdateAt: null,
  banks: [bank(PLATYPUS, "First Platypus Bank"), bank(WEALTHFRONT, "Wealthfront")],
  accounts: [
    { bankId: PLATYPUS, accountId: "chk", name: "Checking", mask: "0000", kind: "cash", subtype: "checking", balanceCents: 124000, counted: true },
    { bankId: PLATYPUS, accountId: "sav", name: "Savings", mask: "1111", kind: "other", subtype: "savings", balanceCents: 50000, counted: false },
    { bankId: PLATYPUS, accountId: "card", name: "Card", mask: "3333", kind: "card", subtype: "credit card", balanceCents: 31000, counted: null },
    { bankId: WEALTHFRONT, accountId: "wf", name: "Cash", mask: "9921", kind: "cash", subtype: "cash management", balanceCents: 1550000, counted: true },
  ],
  bills: [],
  setAsideCents: 0,
  cashCents: 1674000,
  cardCents: 31000,
  billsCents: 0,
  leftCents: 1643000,
  days: 30,
  dailyCents: 54766,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// Each box is named for its account: "Count this account in safe to spend,
// Checking ending in 0000".
const named = (accountName: string) => new RegExp(`^${COUNT_LABEL}, ${accountName}\\b`);
const box = (bankName: string, accountName: string) =>
  within(screen.getByRole("region", { name: bankName })).getByRole("checkbox", { name: named(accountName) }) as HTMLInputElement;
const anyBox = () => screen.getByRole("checkbox", { name: new RegExp(`^${COUNT_LABEL}`) }) as HTMLInputElement;

describe("Safe to spend (Settings)", () => {
  it("lists every account by bank, with its last digits and balance, ticked as counted", () => {
    render(<CountedAccountsView data={DATA} save={vi.fn()} />);
    expect(screen.getByRole("heading", { level: 1, name: "Safe to spend" })).toBeTruthy();
    const platypus = within(screen.getByRole("region", { name: "First Platypus Bank" }));
    expect(platypus.getByText("Checking ending in 0000")).toBeTruthy();
    expect(platypus.getByText("$1,240")).toBeTruthy();
    expect(box("First Platypus Bank", "Checking").checked).toBe(true);
    expect(box("First Platypus Bank", "Savings").checked).toBe(false);
    expect(box("Wealthfront", "Cash").checked).toBe(true);
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
  });

  it("shows a card as always subtracted, with no box", () => {
    render(<CountedAccountsView data={DATA} save={vi.fn()} />);
    const platypus = within(screen.getByRole("region", { name: "First Platypus Bank" }));
    expect(platypus.getByText("$310 owed")).toBeTruthy();
    expect(platypus.getByText("Always subtracted")).toBeTruthy();
  });

  it("saves a choice as it is ticked, then refreshes the screens that show the number", async () => {
    const save = vi.fn().mockResolvedValue({ kind: "ok", data: DATA });
    render(<CountedAccountsView data={DATA} save={save} />);
    await act(async () => {
      fireEvent.click(box("Wealthfront", "Cash"));
    });
    expect(save).toHaveBeenCalledWith("wf", false);
    expect(box("Wealthfront", "Cash").checked).toBe(false);
    expect(refresh).toHaveBeenCalled();
  });

  it("locks the box while it saves, and puts it back with the reason when the save fails", async () => {
    let answer: (value: unknown) => void = () => {};
    const save = vi.fn().mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<CountedAccountsView data={DATA} save={save} />);
    fireEvent.click(box("First Platypus Bank", "Savings"));
    expect(box("First Platypus Bank", "Savings").checked).toBe(true);
    expect(box("First Platypus Bank", "Savings").disabled).toBe(true);
    await act(async () => answer({ kind: "failed", code: "data_unavailable", message: "Your data is temporarily unavailable. Please try again." }));
    expect(box("First Platypus Bank", "Savings").checked).toBe(false);
    expect(box("First Platypus Bank", "Savings").disabled).toBe(false);
    expect(screen.getByRole("alert").textContent).toContain("Your data is temporarily unavailable.");
  });

  it("sends a signed-out student to sign in and back here", async () => {
    const save = vi.fn().mockResolvedValue({ kind: "signed-out" });
    render(<CountedAccountsView data={DATA} save={save} />);
    await act(async () => {
      fireEvent.click(box("First Platypus Bank", "Checking"));
    });
    expect(replace).toHaveBeenCalledWith(expect.stringContaining("/sign-in"));
    expect(replace.mock.calls[0][0]).toContain(encodeURIComponent("/settings/safe-to-spend"));
  });

  it("reads a bank linked before Dec 4 again on open, so its box can be changed, saying so meanwhile", async () => {
    const legacy = { ...DATA, accounts: [{ ...DATA.accounts[0], accountId: null, subtype: null }] };
    const read = vi.fn(async () => ({ kind: "ok" as const, data: DATA }));
    render(<CountedAccountsView data={legacy} save={vi.fn()} refresh={read} />);
    expect(anyBox().disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("Reading your accounts…");
    await act(async () => {});
    expect(read).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the account's real choice once the read brings its id (router.refresh keeps this screen's state)", async () => {
    const legacy = { ...DATA, accounts: [{ ...DATA.accounts[0], accountId: null, subtype: null }] };
    const read = vi.fn(async () => ({ kind: "ok" as const, data: DATA }));
    const { rerender } = render(<CountedAccountsView data={legacy} save={vi.fn()} refresh={read} />);
    await act(async () => {});
    rerender(<CountedAccountsView data={{ ...DATA, accounts: [DATA.accounts[0]] }} save={vi.fn()} refresh={read} />);
    expect(anyBox().disabled).toBe(false);
    expect(anyBox().checked).toBe(true);
  });

  it("ticks a bank added in another tab as the server counts it once new data arrives", () => {
    const { rerender } = render(<CountedAccountsView data={{ ...DATA, banks: [DATA.banks[0]], accounts: [DATA.accounts[0]] }} save={vi.fn()} />);
    rerender(<CountedAccountsView data={DATA} save={vi.fn()} />);
    expect(box("Wealthfront", "Cash").checked).toBe(true);
  });

  it("keeps a saved tick until new data arrives, then follows the data", async () => {
    const save = vi.fn().mockResolvedValue({ kind: "ok", data: DATA });
    const { rerender } = render(<CountedAccountsView data={DATA} save={save} />);
    await act(async () => {
      fireEvent.click(box("First Platypus Bank", "Savings"));
    });
    expect(box("First Platypus Bank", "Savings").checked).toBe(true);
    // The refresh brings the server's answer (here, another tab unticked it again).
    rerender(<CountedAccountsView data={{ ...DATA, accounts: DATA.accounts.map((account) => ({ ...account })) }} save={save} />);
    expect(box("First Platypus Bank", "Savings").checked).toBe(false);
  });

  it("says where to fix it when the one automatic read fails, with a link to Accounts", async () => {
    const legacy = { ...DATA, accounts: [{ ...DATA.accounts[0], accountId: null, subtype: null }] };
    const read = vi.fn(async () => ({ kind: "failed" as const, code: "reconnect_needed", message: "Your bank needs you to sign in again." }));
    render(<CountedAccountsView data={legacy} save={vi.fn()} refresh={read} />);
    await act(async () => {});
    expect(anyBox().disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe("Couldn’t read your bank. Fix it in Accounts.");
    expect(screen.getByRole("link", { name: "Fix it in Accounts." }).getAttribute("href")).toBe("/settings/accounts");
  });

  it("names each box for its account, so a screen reader can tell them apart", () => {
    render(<CountedAccountsView data={DATA} save={vi.fn()} />);
    const names = (screen.getAllByRole("checkbox") as HTMLInputElement[]).map((element) => element.labels?.[0]?.textContent ?? "");
    expect(names).toEqual([
      "Count this account in safe to spend, Checking ending in 0000",
      "Count this account in safe to spend, Savings ending in 1111",
      "Count this account in safe to spend, Cash ending in 9921",
    ]);
  });

  it("a double tap sends one save", async () => {
    let answer: (value: unknown) => void = () => {};
    const save = vi.fn().mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<CountedAccountsView data={DATA} save={save} />);
    fireEvent.click(box("Wealthfront", "Cash"));
    fireEvent.click(box("Wealthfront", "Cash"));
    await act(async () => answer({ kind: "ok", data: DATA }));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("ten banks with long names, no last digits and negative balances never show undefined, null or NaN", () => {
    const banks = Array.from({ length: 10 }, (_, i) => bank(`${i}${PLATYPUS.slice(1)}`, `${"Very Long Credit Union Of The Commonwealth ".repeat(3)}${i}`.slice(0, 100)));
    const accounts = banks.flatMap((b, i) => [
      { ...DATA.accounts[0], bankId: b.id, accountId: `c${i}`, mask: null, balanceCents: -500 },
      { ...DATA.accounts[2], bankId: b.id, accountId: `k${i}`, balanceCents: -100 },
    ]);
    const { container } = render(<CountedAccountsView data={{ ...DATA, banks, accounts }} save={vi.fn()} />);
    expect(container.textContent).not.toMatch(/undefined|null|NaN/);
    expect(screen.getAllByRole("checkbox")).toHaveLength(10);
  });

  it("says a bank with no accounts has none read yet", () => {
    render(<CountedAccountsView data={{ ...DATA, banks: [DATA.banks[0]], accounts: [] }} save={vi.fn()} />);
    expect(screen.getByText("No accounts read yet. Refresh it in Accounts.")).toBeTruthy();
  });

  it("never reads again when every account already has its id", () => {
    const read = vi.fn();
    render(<CountedAccountsView data={DATA} save={vi.fn()} refresh={read} />);
    expect(read).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
