// @vitest-environment jsdom
// Created with Claude Code (2026-12-09). The drop-off events (tracking plan
// 11) on the screens that send them: each fires once on the real action, not
// on a re-render and not twice under React's Strict Mode, and carries a word
// from a short list, never the student's money. The spy passes every event on
// to the real track(), so one outside the catalog fails the test.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const sent = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("@/lib/analytics", async (original) => {
  const real = await original<typeof import("@/lib/analytics")>();
  return {
    ...real,
    track: (...args: Parameters<typeof real.track>) => {
      sent.track(...args);
      real.track(...args);
    },
  };
});
const api = vi.hoisted(() => ({
  createLinkToken: vi.fn(),
  linkBank: vi.fn(),
  refreshBank: vi.fn(),
  disconnectBank: vi.fn(),
  readBankFindings: vi.fn(),
  markBudgetChecked: vi.fn(),
}));
vi.mock("@/lib/api-client/safe-to-spend", async (original) => ({ ...(await original<typeof import("@/lib/api-client/safe-to-spend")>()), ...api }));
const plaid = vi.hoisted(() => ({ openLink: vi.fn(), pendingOAuth: vi.fn() }));
vi.mock("@/lib/plaid/link", () => plaid);

import { ComingUp } from "@/components/home/coming-up";
import { AccountsView } from "@/components/your-money/accounts-view";
import { YourMoneyView } from "@/components/your-money/your-money-view";
import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import { comingUpRows } from "@/lib/home/coming-up";
import { computeSafeToSpend, type BillAnswer } from "@/lib/safe-to-spend/compute";

import { ConnectView } from "./connect-view";
import { SafeToSpendHome } from "./home-card";
import { HowItAddsUp } from "./how-it-adds-up";
import { OAuthReturnView } from "./oauth-return-view";
import { ReadingView } from "./reading-view";
import { RefreshWhenStale } from "./refresh-when-stale";

const BANK = "11111111-1111-4111-8111-111111111111";
const NOW = new Date().toISOString();
const HOURS_AGO = new Date(Date.now() - 3 * 3600_000).toISOString();
const BILLS: BillAnswer[] = [
  { bill: "rent", coveredBy: "me", monthlyCents: 65000, dueDay: 15 },
  { bill: "phone", coveredBy: "none", monthlyCents: null, dueDay: null },
  { bill: "tuition", coveredBy: "family", monthlyCents: null, dueDay: null },
  { bill: "groceries", coveredBy: "none", monthlyCents: null, dueDay: null },
  { bill: "car", coveredBy: "none", monthlyCents: null, dueDay: null },
];
const account = (kind: "cash" | "card", balanceCents: number, counted: boolean | null = kind === "cash" ? true : null) => ({
  bankId: BANK,
  accountId: `acc-${kind}`,
  name: kind === "cash" ? "Plaid Checking" : "Plaid Credit Card",
  mask: "0000",
  kind,
  subtype: kind === "cash" ? "checking" : "credit card",
  balanceCents,
  counted,
});
// $2,100 in checking, $240 on the card, rent $650: a number above $0.
const DATA: SafeToSpend = {
  institutionName: "First Platypus Bank",
  status: "active",
  linkedAt: "2026-11-01T12:00:00.000Z",
  refreshedAt: NOW,
  answered: true,
  bankUpdateAt: null,
  banks: [{ id: BANK, institutionName: "First Platypus Bank", status: "active", linkedAt: "2026-11-01T12:00:00.000Z", refreshedAt: NOW, bankUpdateAt: null }],
  accounts: [account("cash", 210000), account("card", 24000)],
  bills: BILLS,
  setAsideCents: 0,
  cashCents: 210000,
  cardCents: 24000,
  billsCents: 65000,
  leftCents: 121000,
  days: 30,
  dailyCents: 4033,
};
const withStatus = (status: SafeToSpend["status"]): SafeToSpend => ({ ...DATA, status, banks: DATA.banks.map((bank) => ({ ...bank, status })) });

const LINK_TOKEN = { kind: "ok", data: { linkToken: "link-1", studentId: "student-1", expiration: "2099-01-01T00:00:00Z", mode: "create" } };
const CONNECTED = { kind: "connected", publicToken: "public-1", institutionId: "ins_109508" };
const failed = (code: string | null) => ({ kind: "failed", code, message: "Something went wrong." });

// Every event sent, and those of one name.
const events = () => sent.track.mock.calls as [string, Record<string, unknown>?][];
const named = (name: string) => events().filter(([event]) => event === name);
// Nothing a student's bank shows may reach an event.
const PRIVATE = /Platypus|ins_109508|Rent|Discover|650|480|2,100|2100|4033|Nov|2026|acc-|public-1|link-1/;

beforeEach(() => {
  api.createLinkToken.mockResolvedValue(LINK_TOKEN);
  api.linkBank.mockResolvedValue({ kind: "ok", data: DATA });
  api.refreshBank.mockResolvedValue({ kind: "ok", data: DATA });
  api.disconnectBank.mockResolvedValue({ kind: "ok", data: undefined });
  api.markBudgetChecked.mockResolvedValue({ kind: "ok", data: null });
  plaid.openLink.mockResolvedValue(CONNECTED);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("bank_link_completed", () => {
  it("is sent once when a first bank is saved, and names no bank", async () => {
    render(<ConnectView sandbox />);
    fireEvent.click(screen.getByRole("button", { name: "Link your bank" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/safe-to-spend/reading"));
    expect(events()).toEqual([["bank_link_completed", { purpose: "first_bank" }]]);
    expect(JSON.stringify(events())).not.toMatch(PRIVATE);
  });

  it("is not sent when the student closes Link, or when Cense refuses the bank", async () => {
    plaid.openLink.mockResolvedValueOnce({ kind: "cancelled" });
    render(<ConnectView sandbox />);
    fireEvent.click(screen.getByRole("button", { name: "Link your bank" }));
    expect(await screen.findByText("No bank connected. Try again when you’re ready.")).toBeTruthy();
    api.linkBank.mockResolvedValueOnce(failed("pilot_only"));
    fireEvent.click(screen.getByRole("button", { name: "Link your bank" }));
    expect(await screen.findByText("Something went wrong.")).toBeTruthy();
    expect(events()).toEqual([]);
  });

  it("says another bank from Accounts", async () => {
    render(<AccountsView data={DATA} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add another bank" })));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(events()).toEqual([["bank_link_completed", { purpose: "another_bank" }]]);
  });

  it("says reconnect once the bank is read again after Reconnect your bank", async () => {
    render(<AccountsView data={withStatus("reconnect_needed")} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Reconnect your bank" })));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(api.linkBank).not.toHaveBeenCalled();
    expect(events()).toEqual([["bank_link_completed", { purpose: "reconnect" }]]);
  });

  it("when the read after signing in again fails, counts the failed read and no reconnect", async () => {
    api.refreshBank.mockResolvedValueOnce(failed("bank_unavailable"));
    render(<AccountsView data={withStatus("reconnect_needed")} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Reconnect your bank" })));
    expect(await screen.findByText("Something went wrong.")).toBeTruthy();
    expect(events()).toEqual([["bank_refresh_failed", { place: "accounts", reason: "bank_unavailable" }]]);
  });

  describe("after a bank's own sign-in page", () => {
    const pending = { token: "link-1", mode: "create" as const, studentId: "student-1", expiration: "2099-01-01T00:00:00Z" };
    beforeEach(() => window.history.replaceState(null, "", "/safe-to-spend/oauth?oauth_state_id=abc"));

    it.each([
      ["first_bank", pending],
      ["another_bank", { ...pending, another: true }],
      ["reconnect", { ...pending, mode: "update" as const, bankId: BANK }],
    ])("is sent once as %s, under Strict Mode too", async (purpose, saved) => {
      plaid.pendingOAuth.mockReturnValue(saved);
      render(
        <StrictMode>
          <OAuthReturnView studentId="student-1" />
        </StrictMode>,
      );
      await waitFor(() => expect(router.replace).toHaveBeenCalled());
      expect(events()).toEqual([["bank_link_completed", { purpose }]]);
    });

    it("is not sent when Link closes without the bank, or the session has expired", async () => {
      plaid.pendingOAuth.mockReturnValue(pending);
      plaid.openLink.mockResolvedValueOnce({ kind: "cancelled" });
      render(<OAuthReturnView studentId="student-1" />);
      expect((await screen.findByRole("alert")).textContent).toContain("didn’t finish");
      cleanup();
      plaid.pendingOAuth.mockReturnValue(null);
      render(<OAuthReturnView studentId="student-1" />);
      expect((await screen.findByRole("alert")).textContent).toContain("expired");
      expect(events()).toEqual([]);
    });
  });
});

describe("bank_reading_confirmed", () => {
  const found = () =>
    api.readBankFindings.mockResolvedValue({
      kind: "ok",
      data: { findings: [{ key: "rent", kind: "rent", title: "Rent", detail: "$650 on the 6th", found: true }], answeredFromBank: true, enoughHistory: true, safeToSpend: { answered: true }, lastMonth: null },
    });
  const looksRight = () => screen.findByRole("button", { name: "Looks right" }, { timeout: 5000 });

  it("is sent once on Looks right, however many times it is tapped, and says nothing of what was found", async () => {
    found();
    render(<ReadingView />);
    const button = await looksRight();
    expect(events()).toEqual([]);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/start/goal"));
    expect(api.markBudgetChecked).toHaveBeenCalledTimes(1);
    expect(events()).toEqual([["bank_reading_confirmed"]]);
  });

  it("is still sent when the note for Home could not be saved: the student went on", async () => {
    found();
    api.markBudgetChecked.mockResolvedValue(failed("database_unavailable"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    render(<ReadingView />);
    fireEvent.click(await looksRight());
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/start/goal"));
    expect(events()).toEqual([["bank_reading_confirmed"]]);
    warn.mockRestore();
  });

  it("is not sent for Fix something, or when the student has to sign in again", async () => {
    found();
    api.markBudgetChecked.mockResolvedValue({ kind: "signed-out" });
    render(<ReadingView />);
    const button = await looksRight();
    expect(screen.getByRole("link", { name: "Fix something" })).toBeTruthy();
    fireEvent.click(button);
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(events()).toEqual([]);
  });
});

describe("safe_to_spend_viewed", () => {
  it.each([
    ["number", DATA],
    ["none_counted", { ...DATA, accounts: [account("cash", 210000, false), account("card", 24000)] }],
    ["setup_unfinished", { ...DATA, answered: false }],
    ["reconnect_needed", withStatus("reconnect_needed")],
    ["relink_needed", withStatus("relink_needed")],
    ["not_linked", null],
  ] as [string, SafeToSpend | null][])("says %s once, under Strict Mode too, and never the amount", (state, safeToSpend) => {
    const view = (
      <StrictMode>
        <SafeToSpendHome safeToSpend={safeToSpend} />
      </StrictMode>
    );
    const { rerender } = render(view);
    // A re-render of the same card is not a second view.
    rerender(view);
    expect(named("safe_to_spend_viewed")).toEqual([["safe_to_spend_viewed", { state }]]);
    expect(JSON.stringify(events())).not.toMatch(PRIVATE);
  });

  it("says the same word for $0 a day as for any other number", () => {
    render(<SafeToSpendHome safeToSpend={{ ...DATA, cashCents: 0, leftCents: -89000, dailyCents: 0 }} />);
    expect(screen.getByRole("region", { name: "Safe to spend" }).textContent).toContain("$0");
    expect(events()).toEqual([["safe_to_spend_viewed", { state: "number" }]]);
  });

  it("is sent again when the card changes while Home is open", () => {
    const { rerender } = render(<SafeToSpendHome safeToSpend={DATA} />);
    rerender(<SafeToSpendHome safeToSpend={withStatus("reconnect_needed")} />);
    expect(named("safe_to_spend_viewed").map(([, props]) => props?.state)).toEqual(["number", "reconnect_needed"]);
  });
});

describe("how_it_adds_up_viewed", () => {
  const sum = computeSafeToSpend({ accounts: DATA.accounts, bills: BILLS, setAsideCents: 0, today: "2026-11-05" });
  const toggle = () => screen.getByRole("button", { name: "How it adds up" });

  it("is sent on each tap that opens it, not on the tap that closes it", () => {
    render(<HowItAddsUp sum={sum} cardCount={1} bills={BILLS} today="2026-11-05" />);
    expect(events()).toEqual([]);
    fireEvent.click(toggle());
    expect(events()).toEqual([["how_it_adds_up_viewed", { place: "home" }]]);
    fireEvent.click(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(events()).toHaveLength(1);
    fireEvent.click(toggle());
    expect(events()).toHaveLength(2);
    expect(JSON.stringify(events())).not.toMatch(PRIVATE);
  });

  it("is not sent when Home shows it already open, only when the student opens it again", () => {
    const zero = computeSafeToSpend({ accounts: [account("cash", 0), account("card", 24000)], bills: BILLS, setAsideCents: 0, today: "2026-11-05" });
    render(
      <StrictMode>
        <HowItAddsUp sum={zero} cardCount={1} bills={BILLS} today="2026-11-05" />
      </StrictMode>,
    );
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(events()).toEqual([]);
    fireEvent.click(toggle());
    expect(events()).toEqual([]);
    fireEvent.click(toggle());
    expect(events()).toEqual([["how_it_adds_up_viewed", { place: "home" }]]);
  });

  it("says your_money on Your money, and home on Home's card", () => {
    render(<YourMoneyView tab="today" data={DATA} budget={null} today="2026-11-05" />);
    fireEvent.click(toggle());
    expect(named("how_it_adds_up_viewed")).toEqual([["how_it_adds_up_viewed", { place: "your_money" }]]);
    cleanup();
    sent.track.mockClear();
    render(<SafeToSpendHome safeToSpend={DATA} />);
    fireEvent.click(toggle());
    expect(named("how_it_adds_up_viewed")).toEqual([["how_it_adds_up_viewed", { place: "home" }]]);
  });
});

describe("bank_refresh_failed", () => {
  it.each([
    ["reconnect_needed", "reconnect_needed"],
    ["bank_unavailable", "bank_unavailable"],
    [null, "no_answer"],
    ["database_unavailable", "other"],
  ])("Home's automatic read answering %s is counted once as %s, under Strict Mode too", async (code, reason) => {
    api.refreshBank.mockResolvedValue(failed(code));
    render(
      <StrictMode>
        <RefreshWhenStale refreshedAt={HOURS_AGO} />
      </StrictMode>,
    );
    await waitFor(() => expect(events()).toHaveLength(1));
    // Both of Strict Mode's reads have answered by now.
    await act(async () => {});
    expect(events()).toEqual([["bank_refresh_failed", { place: "home", reason }]]);
  });

  it("is not sent when the read works, or when the numbers are fresh", async () => {
    render(<RefreshWhenStale refreshedAt={HOURS_AGO} />);
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    cleanup();
    render(<RefreshWhenStale refreshedAt={NOW} />);
    await act(async () => {});
    expect(events()).toEqual([]);
  });

  it("is sent once for a failed Refresh on Your money", async () => {
    api.refreshBank.mockResolvedValue(failed("bank_unavailable"));
    render(<YourMoneyView tab="today" data={DATA} budget={null} today="2026-11-05" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Refresh/ })));
    expect(named("bank_refresh_failed")).toEqual([["bank_refresh_failed", { place: "your_money", reason: "bank_unavailable" }]]);
  });

  it("is sent once for a failed Refresh now on Accounts, and not for one that works", async () => {
    render(<AccountsView data={DATA} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Refresh now" })));
    expect(events()).toEqual([]);
    api.refreshBank.mockResolvedValue(failed("relink_needed"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Refresh now" })));
    expect(events()).toEqual([["bank_refresh_failed", { place: "accounts", reason: "relink_needed" }]]);
  });

  it("is sent when the read after a bank's own sign-in page fails", async () => {
    window.history.replaceState(null, "", "/safe-to-spend/oauth?oauth_state_id=abc");
    plaid.pendingOAuth.mockReturnValue({ token: "link-1", mode: "update", studentId: "student-1", expiration: "2099-01-01T00:00:00Z", bankId: BANK });
    api.refreshBank.mockResolvedValue(failed("bank_unavailable"));
    render(<OAuthReturnView studentId="student-1" />);
    expect((await screen.findByRole("alert")).textContent).toBe("Something went wrong.");
    expect(events()).toEqual([["bank_refresh_failed", { place: "accounts", reason: "bank_unavailable" }]]);
  });
});

describe("coming_up_row_clicked", () => {
  const rows = comingUpRows({
    today: "2026-11-09",
    cards: [{ applicationId: "00000000-0000-4000-8000-000000000001", name: "Discover", creditLimitCents: 50_000, spendLimitCents: null, statementClosingDay: 13, paymentDueDay: 6, autopayStatus: "off" }],
    bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 65_000, dueDay: 15 }],
    paychecks: [{ date: "2026-11-20", amountCents: 48_000 }],
  });

  it("is sent once per tap with the row's kind, never its name, amount or date", () => {
    render(<ComingUp rows={rows} />);
    expect(events()).toEqual([]);
    const links = within(screen.getByRole("list", { name: "Coming up" })).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual([
      "Nov 13  Statement closesDiscover · pay down to $150",
      "Nov 15  Rent, $650You cover it",
      "Nov 20  Paycheck, $480Looks like pay · from your bank",
      "Dec 6  Payment dueAutopay is off. Set it up",
    ]);
    // The tap is counted; jsdom does not follow the link.
    for (const link of links) link.addEventListener("click", (event) => event.preventDefault());
    for (const link of links) fireEvent.click(link);
    expect(events()).toEqual([
      ["coming_up_row_clicked", { kind: "card_statement" }],
      ["coming_up_row_clicked", { kind: "bill" }],
      ["coming_up_row_clicked", { kind: "payday" }],
      ["coming_up_row_clicked", { kind: "card_due" }],
    ]);
    expect(JSON.stringify(events())).not.toMatch(PRIVATE);
  });

  it("is not sent for See calendar, and the rows keep their links and replay mask", () => {
    render(<ComingUp rows={rows} />);
    const calendar = screen.getByRole("link", { name: "See calendar" });
    calendar.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(calendar);
    expect(events()).toEqual([]);
    const first = within(screen.getByRole("list", { name: "Coming up" })).getAllByRole("link")[0];
    expect(first.getAttribute("href")).toBe(rows[0].href);
    expect(first.className).toContain("ph-sensitive");
  });
});
