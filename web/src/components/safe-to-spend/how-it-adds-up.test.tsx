// @vitest-environment jsdom
// Created with Claude Code (2026-12-04). How safe to spend adds up (Ben, Dec 4:
// "no trust" in a $0 with no working shown): one tap from the number, open
// at $0, and every line from the same sum as the number.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import { computeSafeToSpend, type BalanceRow, type BillAnswer } from "@/lib/safe-to-spend/compute";

import { SafeToSpendHome } from "./home-card";
import { dueBillsLine, HowItAddsUp } from "./how-it-adds-up";

afterEach(cleanup);

const NO_BILLS: BillAnswer[] = [
  { bill: "phone", coveredBy: "none", monthlyCents: null, dueDay: null },
  { bill: "tuition", coveredBy: "family", monthlyCents: null, dueDay: null },
  { bill: "groceries", coveredBy: "none", monthlyCents: null, dueDay: null },
  { bill: "car", coveredBy: "none", monthlyCents: null, dueDay: null },
];

// Yunho's diagnosis of Ben's test account (Dec 4): $900 in checking, a $300
// card balance and $650 rent due soon leave nothing, whatever last month was.
const BANK = "11111111-1111-4111-8111-111111111111";
const ACCOUNTS: BalanceRow[] = [
  { name: "Checking", mask: "0000", kind: "cash", balanceCents: 90000 },
  { name: "Credit Card", mask: "3333", kind: "card", balanceCents: 30000 },
];
const BILLS: BillAnswer[] = [{ bill: "rent", coveredBy: "me", monthlyCents: 65000, dueDay: 10 }, ...NO_BILLS];
const ZERO = computeSafeToSpend({ accounts: ACCOUNTS, bills: BILLS, setAsideCents: 0, today: "2026-12-04" });

// "−$300" -> -30000, "$900" -> 90000
function cents(text: string): number {
  const negative = text.startsWith("−");
  const value = Math.round(Number(text.replace(/[^0-9.]/g, "")) * 100);
  return negative ? -value : value;
}

function amounts() {
  const list = within(screen.getByRole("list", { name: "How it adds up" }));
  return list.getAllByRole("listitem").map((item) => {
    const spans = item.querySelectorAll(":scope > span");
    return { label: spans[0].textContent!.trim(), value: spans[spans.length - 1].textContent!.trim() };
  });
}

describe("How it adds up", () => {
  it("is open at $0, so the number never looks broken", () => {
    expect(ZERO.dailyCents).toBe(0);
    render(<HowItAddsUp sum={ZERO} cardCount={1} bills={BILLS} today="2026-12-04" />);
    expect(screen.getByRole("button", { name: "How it adds up" }).getAttribute("aria-expanded")).toBe("true");
    expect(amounts()).toEqual([
      { label: "Everyday cash", value: "$900" },
      { label: "Card balance", value: "−$300" },
      { label: "Bills due in 30 daysRent", value: "−$650" },
      { label: "Savings goal", value: "$0" },
      { label: "Left for 30 days", value: "−$50" },
      { label: "Safe to spendNever below $0", value: "$0 a day" },
    ]);
  });

  it("adds up: the four lines make the total, and the total over 30 days is the number", () => {
    const bills: BillAnswer[] = [{ bill: "rent", coveredBy: "me", monthlyCents: 65000, dueDay: 15 }, { ...NO_BILLS[0], coveredBy: "split", monthlyCents: 2050, dueDay: 12 }, ...NO_BILLS.slice(1)];
    const accounts: BalanceRow[] = [...ACCOUNTS, { name: "Checking 2", mask: "1111", kind: "cash", balanceCents: 160000 }, { name: "Card 2", mask: "4444", kind: "card", balanceCents: 1250 }];
    const sum = computeSafeToSpend({ accounts, bills, setAsideCents: 10000, today: "2026-12-04" });
    render(<HowItAddsUp sum={sum} cardCount={2} bills={bills} today="2026-12-04" />);
    fireEvent.click(screen.getByRole("button", { name: "How it adds up" }));
    const rows = amounts();
    expect(rows.map((row) => row.label)).toEqual(["Everyday cash", "Card balances", "Bills due in 30 daysRent and phone", "Savings goal", "Left for 30 days", "Safe to spendLeft ÷ 30 days"]);
    const [cash, card, billsLine, aside, left, daily] = rows.map((row) => cents(row.value));
    expect(cash + card + billsLine + aside).toBe(left);
    expect(left).toBe(sum.leftCents);
    expect(daily).toBe(Math.floor(left / 30));
    expect(daily).toBe(sum.dailyCents);
  });

  it("is closed above $0, and one tap opens and closes it", () => {
    const bills = [{ ...BILLS[0], monthlyCents: 10000 }, ...NO_BILLS];
    const sum = computeSafeToSpend({ accounts: ACCOUNTS, bills, setAsideCents: 0, today: "2026-12-04" });
    render(<HowItAddsUp sum={sum} cardCount={1} bills={bills} today="2026-12-04" />);
    const button = screen.getByRole("button", { name: "How it adds up" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("list", { name: "How it adds up" })).toBeNull();
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(amounts().at(-1)!.value).toBe("$16.66 a day");
    fireEvent.click(button);
    expect(screen.queryByRole("list", { name: "How it adds up" })).toBeNull();
  });
});

describe("dueBillsLine", () => {
  it("names the bills the sum keeps back, by the sum's own rule", () => {
    const rent = { bill: "rent", coveredBy: "me", monthlyCents: 65000, dueDay: 31 } as const;
    // Dec 4 to Jan 2 holds Dec 31 only: once.
    expect(dueBillsLine([rent, ...NO_BILLS], "2026-12-04")).toBe("Rent");
    // Jan 1 to Jan 30: Jan 31 is after these 30 days, so rent is not kept back.
    expect(dueBillsLine([rent, ...NO_BILLS], "2027-01-01")).toBeNull();
    // Two bills in Dec 2 to Dec 31, each once.
    expect(dueBillsLine([{ ...rent, dueDay: 2 }, { bill: "phone", coveredBy: "split", monthlyCents: 2000, dueDay: 3 }, ...NO_BILLS.slice(1)], "2026-12-02")).toBe("Rent and phone");
    // Feb 1 to Mar 2 holds Feb 1 and Mar 1: twice.
    expect(dueBillsLine([{ ...rent, dueDay: 1 }, ...NO_BILLS], "2027-02-01")).toBe("Rent twice");
    // Family pays: never named.
    expect(dueBillsLine([{ ...rent, coveredBy: "family", monthlyCents: null, dueDay: null }, ...NO_BILLS], "2026-12-04")).toBeNull();
  });
});

describe("Home's safe to spend card", () => {
  const home = (sum: ReturnType<typeof computeSafeToSpend>): SafeToSpend => ({
    institutionName: "Bank",
    status: "active",
    linkedAt: "2026-11-01T12:00:00.000Z",
    refreshedAt: new Date().toISOString(),
    answered: true,
    bankUpdateAt: null,
    banks: [{ id: BANK, institutionName: "Bank", status: "active", linkedAt: "2026-11-01T12:00:00.000Z", refreshedAt: new Date().toISOString(), bankUpdateAt: null }],
    accounts: ACCOUNTS.map((account) => ({ ...account, bankId: BANK, accountId: null, subtype: null, counted: account.kind === "card" ? null : true })),
    bills: BILLS,
    ...sum,
  });

  it("shows the working openly under a $0 number, from the API's own sum", () => {
    render(<SafeToSpendHome safeToSpend={home(ZERO)} />);
    const card = screen.getByRole("region", { name: "Safe to spend" });
    expect(card.textContent).toContain("$0 a day");
    expect(within(card).getByRole("button", { name: "How it adds up" }).getAttribute("aria-expanded")).toBe("true");
    expect(within(card).getByText("Bills due in 30 days")).toBeTruthy();
    // The card still opens Your money.
    expect(within(card).getByRole("link", { name: "Your money" }).getAttribute("href")).toBe("/safe-to-spend");
  });

  it("keeps it one tap away above $0", () => {
    const sum = computeSafeToSpend({ accounts: ACCOUNTS, bills: NO_BILLS, setAsideCents: 0, today: "2026-12-04" });
    render(<SafeToSpendHome safeToSpend={home(sum)} />);
    const button = screen.getByRole("button", { name: "How it adds up" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(screen.getByText("Left for 30 days")).toBeTruthy();
  });

  it("says under a $0 that no account is counted, linking to where the student chooses", () => {
    const none = home(ZERO);
    render(<SafeToSpendHome safeToSpend={{ ...none, accounts: none.accounts.map((account) => (account.kind === "card" ? account : { ...account, counted: false })) }} />);
    const card = screen.getByRole("region", { name: "Safe to spend" });
    expect(card.textContent).toContain("No account counted. Choose in Profile.");
    expect(card.textContent).not.toContain("For the next 30 days");
    expect(within(card).getByRole("link", { name: "Choose in Profile." }).getAttribute("href")).toBe("/settings/safe-to-spend");
  });

  it("says nothing about counting while an account counts", () => {
    render(<SafeToSpendHome safeToSpend={home(ZERO)} />);
    expect(screen.queryByText(/No account counted/)).toBeNull();
    expect(screen.getByText("For the next 30 days")).toBeTruthy();
  });

  it("shows no working for a broken link, only what to do", () => {
    render(<SafeToSpendHome safeToSpend={{ ...home(ZERO), status: "reconnect_needed" }} />);
    expect(screen.queryByRole("button", { name: "How it adds up" })).toBeNull();
  });
});

describe("Your money, Today", () => {
  it("says under a $0 that no account is counted, linking to where the student chooses", async () => {
    const { YourMoneyView } = await import("@/components/your-money/your-money-view");
    const accounts = ACCOUNTS.map((account) => ({ ...account, counted: account.kind === "card" ? null : false }));
    const sum = computeSafeToSpend({ accounts, bills: BILLS, setAsideCents: 0, today: "2026-12-04" });
    const data = { institutionName: "Bank", status: "active", linkedAt: "2026-11-01T12:00:00.000Z", refreshedAt: null, answered: true, accounts, bills: BILLS, ...sum } as never;
    render(<YourMoneyView tab="today" data={data} budget={null} today="2026-12-04" />);
    const hero = screen.getByRole("region", { name: "Safe to spend today" });
    expect(hero.textContent).toContain("$0 a day");
    expect(within(hero).getByRole("link", { name: "Choose in Profile." }).getAttribute("href")).toBe("/settings/safe-to-spend");
  });

  it("keeps it one tap away in the hero (the rows below show the working open), and it follows what the student types", async () => {
    const { YourMoneyView } = await import("@/components/your-money/your-money-view");
    const data = { institutionName: "Bank", status: "active", linkedAt: "2026-11-01T12:00:00.000Z", refreshedAt: null, answered: true, accounts: ACCOUNTS, bills: BILLS, ...ZERO } as never;
    render(<YourMoneyView tab="today" data={data} budget={null} today="2026-12-04" />);
    const hero = screen.getByRole("region", { name: "Safe to spend today" });
    const button = within(hero).getByRole("button", { name: "How it adds up" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    // The rows under the hero already show it: total and the line saying why.
    expect(screen.getByText("Cards, bills and your savings goal are more than your everyday cash.")).toBeTruthy();
    fireEvent.click(button);
    expect(within(hero).getByText("−$50")).toBeTruthy();
    // Rent typed down to $350: the working and the number change together.
    fireEvent.change(screen.getByLabelText("Rent each month"), { target: { value: "350" } });
    expect(within(hero).getByText("−$350")).toBeTruthy();
    expect(within(hero).getByText("$250")).toBeTruthy();
    expect(hero.textContent).toContain("$8.33 a day");
  });
});
