// @vitest-environment jsdom
// Created with Claude Code (2026-12-04). Accounts with more than one bank
// (Ben, Dec 4): each bank with its own Refresh now and Disconnect bank, and
// Add another bank for a student with room.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));
const api = vi.hoisted(() => ({ refreshBank: vi.fn(), disconnectBank: vi.fn(), createLinkToken: vi.fn(), linkBank: vi.fn() }));
vi.mock("@/lib/api-client/safe-to-spend", () => api);
const plaid = vi.hoisted(() => ({ openLink: vi.fn() }));
vi.mock("@/lib/plaid/link", () => plaid);

import type { SafeToSpendData } from "@/lib/api-client/safe-to-spend";

import { AccountsView } from "./accounts-view";

const PLATYPUS = "11111111-1111-4111-8111-111111111111";
const WEALTHFRONT = "22222222-2222-4222-8222-222222222222";
const bank = (id: string, institutionName: string, status: SafeToSpendData["status"] = "active") => ({
  id,
  institutionName,
  status,
  linkedAt: "2026-11-01T12:00:00.000Z",
  refreshedAt: "2026-11-03T20:10:00.000Z",
  bankUpdateAt: null,
});
const account = (bankId: string, accountId: string, name: string, kind: "cash" | "card" | "other", subtype: string) => ({
  bankId, accountId, name, mask: "0000", kind, subtype, balanceCents: 1000, counted: kind === "card" ? null : kind === "cash",
});
const DATA: SafeToSpendData = {
  institutionName: "First Platypus Bank",
  status: "active",
  linkedAt: "2026-11-01T12:00:00.000Z",
  refreshedAt: "2026-11-03T20:10:00.000Z",
  answered: true,
  bankUpdateAt: null,
  banks: [bank(PLATYPUS, "First Platypus Bank"), bank(WEALTHFRONT, "Wealthfront")],
  accounts: [
    account(PLATYPUS, "chk", "Checking", "cash", "checking"),
    account(PLATYPUS, "card", "Card", "card", "credit card"),
    account(WEALTHFRONT, "wf", "Cash", "cash", "cash management"),
  ],
  bills: [],
  setAsideCents: 0,
  cashCents: 2000,
  cardCents: 1000,
  billsCents: 0,
  leftCents: 1000,
  days: 30,
  dailyCents: 33,
};
const ONE_BANK: SafeToSpendData = { ...DATA, banks: [DATA.banks[0]], accounts: DATA.accounts.slice(0, 2) };

beforeEach(() => {
  api.refreshBank.mockResolvedValue({ kind: "ok", data: DATA });
  api.disconnectBank.mockResolvedValue({ kind: "ok", data: undefined });
  api.createLinkToken.mockResolvedValue({ kind: "ok", data: { linkToken: "link-1", studentId: "student-1", expiration: "2099-01-01T00:00:00Z", mode: "create" } });
  api.linkBank.mockResolvedValue({ kind: "ok", data: DATA });
  plaid.openLink.mockResolvedValue({ kind: "connected", publicToken: "public-1", institutionId: "ins_2" });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Accounts with several banks", () => {
  it("lists each bank with its own kinds of account, Refresh now and Disconnect bank", () => {
    render(<AccountsView data={DATA} />);
    const platypus = within(screen.getByRole("list", { name: "First Platypus Bank" }));
    expect(platypus.getByText(/Checking and credit card/)).toBeTruthy();
    expect(platypus.getByRole("button", { name: "Refresh now" })).toBeTruthy();
    expect(platypus.getByRole("button", { name: "Disconnect bank" })).toBeTruthy();
    const wealthfront = within(screen.getByRole("list", { name: "Wealthfront" }));
    expect(wealthfront.getByText(/^Checking/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Disconnect bank" })).toHaveLength(2);
  });

  it("refreshes only the bank tapped", async () => {
    render(<AccountsView data={DATA} />);
    await act(async () => {
      fireEvent.click(within(screen.getByRole("list", { name: "Wealthfront" })).getByRole("button", { name: "Refresh now" }));
    });
    expect(api.refreshBank).toHaveBeenCalledWith(WEALTHFRONT);
    expect(refresh).toHaveBeenCalled();
  });

  it("disconnects one bank, saying the answers stay, and stays on Accounts", async () => {
    render(<AccountsView data={DATA} />);
    fireEvent.click(within(screen.getByRole("list", { name: "Wealthfront" })).getByRole("button", { name: "Disconnect bank" }));
    const sheet = screen.getByRole("dialog", { name: "Disconnect Wealthfront?" });
    expect(sheet.textContent).toContain("We delete this bank’s balances and transactions now. Your answers stay.");
    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: "Disconnect" }));
    });
    expect(api.disconnectBank).toHaveBeenCalledWith(WEALTHFRONT);
    expect(replace).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  it("signs in again to the one bank that needs it", async () => {
    api.createLinkToken.mockResolvedValue({ kind: "ok", data: { linkToken: "link-u", studentId: "student-1", expiration: "2099-01-01T00:00:00Z", mode: "update" } });
    render(<AccountsView data={{ ...DATA, status: "reconnect_needed", banks: [DATA.banks[0], bank(WEALTHFRONT, "Wealthfront", "reconnect_needed")] }} />);
    expect(screen.getAllByRole("button", { name: "Reconnect your bank" })).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reconnect your bank" }));
    });
    expect(api.createLinkToken).toHaveBeenCalledWith(WEALTHFRONT);
    expect(plaid.openLink).toHaveBeenCalledWith("link-u", expect.objectContaining({ mode: "update", bankId: WEALTHFRONT }));
    expect(api.refreshBank).toHaveBeenCalledWith(WEALTHFRONT);
  });
});

describe("Add another bank", () => {
  it("links one more bank with Plaid Link, naming the bank picked, and stays on Accounts", async () => {
    render(<AccountsView data={ONE_BANK} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add another bank" }));
    });
    expect(api.createLinkToken).toHaveBeenCalledWith();
    expect(plaid.openLink).toHaveBeenCalledWith("link-1", expect.objectContaining({ mode: "create", another: true }));
    expect(api.linkBank).toHaveBeenCalledWith("public-1", "ins_2");
    expect(refresh).toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("says when that bank is already connected", async () => {
    api.linkBank.mockResolvedValue({ kind: "failed", code: "already_linked", message: "That bank is already connected." });
    render(<AccountsView data={ONE_BANK} />);
    fireEvent.click(screen.getByRole("button", { name: "Add another bank" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("That bank is already connected."));
  });

  it("is offered only to a student with room for a new bank", () => {
    render(<AccountsView data={ONE_BANK} canLink={false} sandbox={false} />);
    expect(screen.queryByRole("button", { name: "Add another bank" })).toBeNull();
  });

  it("is not offered at 10 banks, where every new bank is refused, though Connect again still is", () => {
    const banks = Array.from({ length: 10 }, (_, i) => bank(`${i}${PLATYPUS.slice(1)}`, `Bank ${i}`, i === 0 ? "relink_needed" : "active"));
    render(<AccountsView data={{ ...DATA, banks, accounts: [] }} />);
    expect(screen.queryByRole("button", { name: "Add another bank" })).toBeNull();
    expect(screen.getByRole("button", { name: "Connect again" })).toBeTruthy();
  });

  it("keeps the one-bank screen as drawn: one list, Disconnect bank at the bottom", () => {
    render(<AccountsView data={ONE_BANK} />);
    expect(screen.getByRole("list", { name: "Your bank" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Disconnect bank" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Disconnect bank" }));
    expect(screen.getByRole("dialog", { name: "Disconnect your bank?" })).toBeTruthy();
  });
});
