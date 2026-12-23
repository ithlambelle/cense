// @vitest-environment jsdom
// Created with Claude Code (2026-12-04). How safe to spend adds up (Ben, Dec 4:
// "no trust" in a $0 with no working shown): one tap from the number, open
// at $0, and every line from the same sum as the number.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import { planHeadline } from "@/lib/safe-to-spend/copy";
import { computeSafeToSpend, type BalanceRow, type BillAnswer } from "@/lib/safe-to-spend/compute";
import { planSafeToSpend } from "@/lib/safe-to-spend/plan";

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
    const spans = item.querySelectorAll(":scope > span, :scope > button");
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

// Safe to spend v2 (SAFE_TO_SPEND_MODEL=v2): with a plan, every line is one
// of the planner's own fields. Students and arithmetic as in plan.test.ts.
describe("How it adds up, v2", () => {
  const MAYA_BILLS: BillAnswer[] = [{ bill: "rent", coveredBy: "me", monthlyCents: 50000, dueDay: 1 }, { bill: "phone", coveredBy: "me", monthlyCents: 4000, dueDay: 15 }, ...NO_BILLS.slice(1)];
  const maya = (today: string, checking: number, nextDate: string) =>
    planSafeToSpend({
      today,
      accounts: [{ kind: "cash", counted: true, balanceCents: checking }],
      bills: MAYA_BILLS,
      savingsMonthlyCents: 5000,
      income: [{ name: "Campus cafe", familySupport: false, amountCents: 50000, cadence: "biweekly", nextDate }],
      spentThisMonthCents: 30000,
    });
  const notes = () => within(screen.getByRole("list", { name: "About this number" })).getAllByRole("listitem").map((item) => item.textContent);

  it("Maya: one chain, pay down to this month's money, minus spent, ÷ days left", () => {
    const plan = maya("2026-12-04", 62000, "2026-12-11");
    render(<HowItAddsUp sum={ZERO} plan={plan} cardCount={0} bills={MAYA_BILLS} today="2026-12-04" />);
    fireEvent.click(screen.getByRole("button", { name: "How it adds up" }));
    // Ben, Dec 9: one chain top to bottom. $1,000 − $540 − $50 = $410, all
    // of it December's spending money (no 30.4); $300 spent by Dec 4 leaves
    // $110 for 28 days: 11,000 ÷ 28 = 392.9 → $3.92 a day.
    expect(amounts()).toEqual([
      { label: "Your December", value: "Your December" },
      { label: "Pay$500 every two weeks, counted 2 a month", value: "$1,000" },
      { label: "Bills each monthRent and phone", value: "−$540" },
      { label: "Savings goal", value: "−$50" },
      { label: "Spending money", value: "$410" },
      { label: "Spent so far", value: "−$300" },
      { label: "Still to spend, 28 days", value: "$110" },
      { label: "Safe to spend÷ 28 days left", value: "$3.92\u00a0a\u00a0day" },
    ]);
    expect(screen.queryByText(/30\.4/)).toBeNull();
    // Cushion: the cash at the pace (41,000 ÷ 31 = 1,322¢) and the goal
    // (5,000 ÷ 31 = 161.29¢) is lowest Dec 10, the day before payday:
    // 62,000 − 7 × 1,483.29 = 51,617¢ → $516. Dec 1 to 3 had 41,000 × 3 ÷ 31
    // = 3,967¢ of the month's money, so $300 is $260.33 over: "Lowered by $260" replaces "$246 over pace this
    // month". Home never says why the number went down (Ben, Dec 8: students
    // will not know what "pace" is), so the reason is a note here, for a
    // student who looks. The counted-pay note first (Ben, Dec 4), at most three notes.
    expect(planHeadline(plan)).toBe("From your pay");
    expect(notes()).toEqual([
      "Counted based on a low recent paycheck, so you’re rarely short. Extra pay is a bonus.",
      "Your extra $516 stays as a cushion, not spending money",
      "Lowered by $260 you overspent this month",
    ]);
  });

  it("Maya on Dec 31 with $560: the number keeps rent covered and says so", () => {
    const plan = maya("2026-12-31", 56000, "2027-01-08");
    render(<HowItAddsUp sum={ZERO} plan={plan} cardCount={0} bills={MAYA_BILLS} today="2026-12-31" />);
    fireEvent.click(screen.getByRole("button", { name: "How it adds up" }));
    // This month's chain first: $410 of spending money; Dec 1 to 30 had
    // 41,000 × 30 ÷ 31 = 39,677¢ of it and $300 was spent, so $96.77 went
    // unspent, but rent on Jan 1 needs it (the cash is short of the pace
    // through Jan 7), so it is kept for bills, not rolled over. The cash at
    // the pace is lowest Jan 7 at −$58.67 (56,000 − 50,000 − 8 × (1,322 +
    // 161.29), December's rates), a $58.67 bill cushion over the 37 days to
    // Feb 5: 5,867 ÷ 37 = 158.6 → $1.59 a day, for Dec 31: $410 − $300 −
    // $96.77 − $1.59 = $11.64. Then the cash side, to the tightest day (Jan
    // 7, the day before payday): $560 − rent $500 − 8 days × $50 ÷ 31
    // ($12.91) = $47.09, ÷ 8 days = $5.88. It is lower, so it is the number.
    expect(amounts().slice(0, 15)).toEqual([
      { label: "Your December", value: "Your December" },
      { label: "Pay$500 every two weeks, counted 2 a month", value: "$1,000" },
      { label: "Bills each monthRent and phone", value: "−$540" },
      { label: "Savings goal", value: "−$50" },
      { label: "Spending money", value: "$410" },
      { label: "Spent so far", value: "−$300" },
      { label: "Kept for bills", value: "−$96.77" },
      { label: "Bill cushion$1.59 a day × 1 day", value: "−$1.59" },
      { label: "Still to spend, 1 day", value: "$11.64" },
      { label: "Your cash through Jan 7", value: "Your cash through Jan 7" },
      { label: "Everyday cash", value: "$560" },
      { label: "Bills due", value: "−$500" },
      { label: "Set aside day by daySavings goal", value: "−$12.91" },
      { label: "Left through Jan 7", value: "$47.09" },
      { label: "Safe to spend÷ 8 days", value: "$5.88\u00a0a\u00a0day" },
    ]);
  });

  it("a bill cushion: the pace, less the cushion a day, is the number (spending not read)", () => {
    // Casey (plan.test.ts) on Nov 11: $1,000 on the 1st, rent $700 on the
    // 1st and phone $40 on the 10th both paid, $170: pace 26,000 ÷ 30 days in
    // November = $8.66; the cash at the pace is 43,000 − 51 × 866 = $11.66
    // short on Dec 31, over the 52 days to Jan 1: 1,166 ÷ 52 = 22.4 → 23¢ a
    // day, ready Dec 31. $8.66 − $0.23 = $8.43.
    const bills: BillAnswer[] = [{ bill: "rent", coveredBy: "me", monthlyCents: 70000, dueDay: 1 }, { bill: "phone", coveredBy: "me", monthlyCents: 4000, dueDay: 10 }, ...NO_BILLS.slice(1)];
    const plan = planSafeToSpend({
      today: "2026-11-11",
      accounts: [{ kind: "cash", counted: true, balanceCents: 17000 }],
      bills,
      savingsMonthlyCents: 0,
      income: [{ name: "Job", familySupport: false, amountCents: 100000, cadence: "monthly", paydayDay: 1, nextDate: "2026-12-01" }],
      payments: [
        { postedOn: "2026-11-01", amountCents: 70000, category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_RENT" },
        { postedOn: "2026-11-10", amountCents: 4000, category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_TELEPHONE" },
      ],
      spentThisMonthCents: null,
    });
    render(<HowItAddsUp sum={ZERO} plan={plan} cardCount={0} bills={bills} today="2026-11-11" />);
    fireEvent.click(screen.getByRole("button", { name: "How it adds up" }));
    expect(amounts().slice(-3)).toEqual([
      { label: "Your daily amount÷ 30 days", value: "$8.66\u00a0a\u00a0day" },
      { label: "Bill cushionBuilding a $11 bill cushion by Dec 31, so bills never wait on payday", value: "−$0.23\u00a0a\u00a0day" },
      { label: "Safe to spendYour daily amount − bill cushion", value: "$8.43\u00a0a\u00a0day" },
    ]);
  });

  it("Jordan: no paycheck found, so pay is $0 and so is the number; cash is never spread", () => {
    const bills: BillAnswer[] = [{ bill: "rent", coveredBy: "me", monthlyCents: 60000, dueDay: 1 }, ...NO_BILLS];
    const plan = planSafeToSpend({ today: "2026-12-04", accounts: [{ kind: "cash", counted: true, balanceCents: 90000 }], bills, savingsMonthlyCents: 0, income: [], spentThisMonthCents: null });
    // $0: open on arrival, so a $0 never looks broken.
    render(<HowItAddsUp sum={ZERO} plan={plan} cardCount={0} bills={bills} today="2026-12-04" />);
    expect(amounts()).toEqual([
      { label: "PayWe couldn’t find your paycheck", value: "$0" },
      { label: "Bills each monthRent", value: "−$600" },
      { label: "Savings goal", value: "$0" },
      { label: "Spending money each month", value: "−$600" },
      { label: "Safe to spendWe couldn’t find your paycheck", value: "$0\u00a0a\u00a0day" },
    ]);
    expect(screen.queryByRole("list", { name: "About this number" })).toBeNull();
  });

  it("bills every few months are their own line, by name, at their share of a month (Dec 7)", () => {
    // $600 a year is $50 a month: $1,000 − $50 = $950 left; $950 ÷ 31 = $30.64.
    const plan = planSafeToSpend({
      today: "2026-12-07",
      accounts: [{ kind: "cash", counted: true, balanceCents: 300000 }],
      bills: NO_BILLS,
      savingsMonthlyCents: 0,
      income: [{ name: "Job", familySupport: false, amountCents: 50000, cadence: "biweekly", nextDate: "2026-12-11" }],
      longBills: [{ key: "annual:geico", name: "Geico", amountCents: 60000, cadence: "annual", nextDue: "2027-01-13", lastSeen: "2026-01-14", since: "2026-01-15", categoryDetailed: "GENERAL_SERVICES_INSURANCE" }],
      spentThisMonthCents: null,
    });
    render(<HowItAddsUp sum={ZERO} plan={plan} cardCount={0} bills={NO_BILLS} today="2026-12-07" />);
    fireEvent.click(screen.getByRole("button", { name: "How it adds up" }));
    expect(amounts().slice(0, 5)).toEqual([
      { label: "Pay$500 every two weeks, counted 2 a month", value: "$1,000" },
      { label: "Bills each month", value: "$0" },
      { label: "Bills every few monthsGeico $600 a year", value: "−$50" },
      { label: "Savings goal", value: "$0" },
      { label: "Spending money each month", value: "$950" },
    ]);
  });

  it("bills found in the bank are their own line, by name", () => {
    const plan = planSafeToSpend({
      today: "2026-12-04",
      accounts: [{ kind: "cash", counted: true, balanceCents: 64000 }],
      bills: NO_BILLS,
      savingsMonthlyCents: 0,
      income: [{ name: "Campus Dining", familySupport: false, amountCents: 60000, cadence: "biweekly", nextDate: "2026-12-11" }],
      foundBills: [
        { name: "Recurring payment", amountCents: 65000, nextDate: "2027-01-01", categoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" },
        { name: "Spotify", amountCents: 1200, nextDate: "2026-12-14", categoryDetailed: null },
      ],
      spentThisMonthCents: null,
    });
    render(<HowItAddsUp sum={ZERO} plan={plan} cardCount={0} bills={NO_BILLS} today="2026-12-04" />);
    fireEvent.click(screen.getByRole("button", { name: "How it adds up" }));
    expect(amounts().slice(0, 4)).toEqual([
      { label: "Pay$600 every two weeks, counted 2 a month", value: "$1,200" },
      { label: "Bills each month", value: "$0" },
      { label: "Bills we foundRecurring payment and Spotify", value: "−$662" },
      { label: "Savings goal", value: "$0" },
    ]);
  });

  it("Your money, Today shows the plan's number and total, not today's model's", async () => {
    const { YourMoneyView } = await import("@/components/your-money/your-money-view");
    const plan = maya("2026-12-04", 62000, "2026-12-11");
    const data = { ...homeData(), accounts: [{ bankId: BANK, accountId: null, subtype: null, counted: true, name: "Checking", mask: "0000", kind: "cash" }], bills: MAYA_BILLS, dailyCents: plan.dailyCents, plan } as never;
    render(<YourMoneyView tab="today" data={data} budget={null} today="2026-12-04" />);
    const hero = screen.getByRole("region", { name: "Safe to spend today" });
    // $300 spent by Dec 4: ($410 − $300) ÷ 28 days = $3.92 (plan.test.ts, rollover).
    expect(hero.textContent).toContain("$3.92");
    // Lowered by spending earlier this month: Home does not say why (Ben, Dec 8).
    expect(hero.textContent).not.toContain("Lowered by");
    expect(hero.textContent).toContain("From your pay");
    // The month's total alone: no second daily rate beside it (Ben, Dec 9:
    // "$3.09 a day" under "$4.17 a day" read as two numbers for one day).
    expect(screen.getByText("Spending money each month")).toBeTruthy();
    expect(screen.queryByText(/Spending money each month ·/)).toBeNull();
    expect(screen.getByText("$410")).toBeTruthy();
    expect(screen.queryByText("Cards, bills and your savings goal are more than your checking.")).toBeNull();
  });

  // Audit of #191: every stream row is "Pay" (or "Family money"), so rows
  // keyed by label collided with two jobs.
  it("two paychecks render as two rows without duplicate React keys", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const plan = planSafeToSpend({
      today: "2026-12-04",
      accounts: [{ kind: "cash", counted: true, balanceCents: 200000 }],
      bills: [],
      savingsMonthlyCents: 0,
      income: [
        { name: "Campus cafe", familySupport: false, amountCents: 40000, cadence: "biweekly", nextDate: "2026-12-11" },
        { name: "Library", familySupport: false, amountCents: 30000, cadence: "biweekly", nextDate: "2026-12-18" },
      ],
      spentThisMonthCents: null,
    });
    render(<HowItAddsUp sum={ZERO} plan={plan} cardCount={0} bills={NO_BILLS} today="2026-12-04" />);
    fireEvent.click(screen.getByRole("button", { name: "How it adds up" }));
    const keyWarnings = errors.mock.calls.filter((call) => String(call[0]).includes("same key"));
    errors.mockRestore();
    expect(screen.getAllByText(/every two weeks/)).toHaveLength(2);
    expect(keyWarnings).toEqual([]);
  });

  it("Your money, Today shows an overdrawn balance as −$111.58, never \"$-\"", async () => {
    const { YourMoneyView } = await import("@/components/your-money/your-money-view");
    const plan = planSafeToSpend({ today: "2026-12-04", accounts: [{ kind: "cash", counted: true, balanceCents: -11158 }], bills: BILLS, savingsMonthlyCents: 0, income: [], spentThisMonthCents: null });
    const data = { ...homeData(), accounts: [{ bankId: BANK, accountId: null, subtype: null, counted: true, name: "Checking", mask: "0000", kind: "cash", balanceCents: -11158 }], dailyCents: plan.dailyCents, plan } as never;
    const { container } = render(<YourMoneyView tab="today" data={data} budget={null} today="2026-12-04" />);
    expect(container.textContent).toContain("Your balance is below $0");
    expect(container.textContent).toContain("−$111.58");
    expect(container.textContent).not.toContain("$-");
  });

  it("Home says why under the number", () => {
    const plan = planSafeToSpend({ today: "2026-12-04", accounts: [{ kind: "cash", counted: true, balanceCents: 90000 }], bills: BILLS, savingsMonthlyCents: 0, income: [], spentThisMonthCents: null });
    render(<SafeToSpendHome safeToSpend={{ ...homeData(), dailyCents: plan.dailyCents, plan }} />);
    const card = screen.getByRole("region", { name: "Safe to spend" });
    expect(card.textContent).toContain("We couldn’t find your paycheck");
    expect(card.textContent).not.toContain("For the next 30 days");
  });
});

function homeData(): SafeToSpend {
  return {
    institutionName: "Bank",
    status: "active",
    linkedAt: "2026-11-01T12:00:00.000Z",
    refreshedAt: new Date().toISOString(),
    answered: true,
    banks: [{ id: BANK, institutionName: "Bank", status: "active", linkedAt: "2026-11-01T12:00:00.000Z", refreshedAt: null, bankUpdateAt: null }],
    accounts: ACCOUNTS.map((account) => ({ bankId: BANK, accountId: null, subtype: null, counted: account.kind === "card" ? null : true, ...account })),
    bills: BILLS,
    ...ZERO,
  };
}
