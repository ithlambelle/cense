// Created with Claude Code (2026-12-09).
import { describe, expect, it } from "vitest";

import type { SafeToSpend } from "@/lib/api/safe-to-spend";

import { bankCardFor, heroLine, inDays, infoBoxes, litCount, upNext } from "./card-screen";
import type { SetupProgress } from "./progress";

const progress = (done: Partial<SetupProgress>): SetupProgress => ({ dates: false, autopay: false, spendLimit: false, reminders: false, ...done });

describe("the first month's stars", () => {
  it.each([
    [{}, 0, "autopay", "Turn on autopay to light the next star"],
    [{ autopay: true }, 1, "spendLimit", "Set a spend limit to light the next star"],
    [{ autopay: true, spendLimit: true }, 2, "reminders", "Choose your reminders to light the last star"],
    // A later step done first: the first one left is still Up next.
    [{ reminders: true }, 1, "autopay", "Turn on autopay to light the next star"],
    [{ autopay: true, reminders: true }, 2, "spendLimit", "Set a spend limit to light the last star"],
    [{ autopay: true, spendLimit: true, reminders: true }, 3, null, "All three stars are lit"],
  ] as const)("%o: %i lit, up next %s, \"%s\"", (done, lit, next, line) => {
    expect(litCount(progress(done))).toBe(lit);
    expect(upNext(progress(done))).toBe(next);
    expect(heroLine(progress(done))).toBe(line);
  });

  it("does not count the dates as a star", () => {
    expect(litCount(progress({ dates: true }))).toBe(0);
  });
});

const BANK = "11111111-1111-4111-8111-111111111111";
const OTHER_BANK = "22222222-2222-4222-8222-222222222222";

function linked(extra: Partial<SafeToSpend> = {}): SafeToSpend {
  return {
    institutionName: "Discover Bank",
    status: "active",
    linkedAt: "2026-11-01T12:00:00.000Z",
    refreshedAt: null,
    answered: true,
    banks: [{ id: BANK, institutionName: "Discover Bank", status: "active", linkedAt: "2026-11-01T12:00:00.000Z", refreshedAt: null, bankUpdateAt: null }],
    accounts: [
      { bankId: BANK, accountId: "chk", name: "Checking", mask: "0000", kind: "cash", subtype: "checking", balanceCents: 90000, counted: true },
      { bankId: BANK, accountId: "card", name: "Discover it", mask: "4821", kind: "card", subtype: "credit card", balanceCents: 24000, counted: null },
    ],
    bills: [],
    setAsideCents: 0,
    cashCents: 90000,
    cardCents: 24000,
    billsCents: 0,
    leftCents: 66000,
    days: 30,
    dailyCents: 2200,
    ...extra,
  };
}

// The rule the bank's card dates follow: the bank's name has the card's brand.
const sameBank = (institutionName: string) => institutionName.includes("Discover");
const DISCOVER = { card_id: "discover-it-student-cash-back", card_name: "Discover it Student Cash Back" };

describe("bankCardFor", () => {
  it("finds the card's account when it is clearly the same card", () => {
    expect(bankCardFor({ card: DISCOVER, approvedCards: 1, safeToSpend: linked(), sameBank })).toEqual({ mask: "4821", balanceCents: 24000 });
  });

  it("never guesses", () => {
    const at = (extra: Partial<SafeToSpend>) => bankCardFor({ card: DISCOVER, approvedCards: 1, safeToSpend: linked(extra), sameBank });
    // No bank, or two approved cards: which one is which cannot be told.
    expect(bankCardFor({ card: DISCOVER, approvedCards: 1, safeToSpend: null, sameBank })).toBeNull();
    expect(bankCardFor({ card: DISCOVER, approvedCards: 2, safeToSpend: linked(), sameBank })).toBeNull();
    // Another bank.
    expect(at({ banks: [{ id: BANK, institutionName: "Chase", status: "active", linkedAt: "2026-11-01T12:00:00.000Z", refreshedAt: null, bankUpdateAt: null }] })).toBeNull();
    // The bank needs the student to sign in again: its balance is old.
    expect(at({ banks: [{ id: BANK, institutionName: "Discover Bank", status: "reconnect_needed", linkedAt: "2026-11-01T12:00:00.000Z", refreshedAt: null, bankUpdateAt: null }] })).toBeNull();
    // Two cards at the bank, or none.
    const second = { bankId: BANK, accountId: "card2", name: "Discover it Chrome", mask: "9999", kind: "card" as const, subtype: "credit card", balanceCents: 100, counted: null };
    expect(at({ accounts: [...linked().accounts, second] })).toBeNull();
    expect(at({ accounts: linked().accounts.filter((account) => account.kind !== "card") })).toBeNull();
    // A card at another linked bank is not this one.
    expect(at({ accounts: linked().accounts.map((account) => ({ ...account, bankId: OTHER_BANK })) })).toBeNull();
  });
});

describe("infoBoxes", () => {
  const links = { dates: "/dates", spendLimit: "/limit", autopay: "/autopay" };

  it("shows the balance from the bank, the next due date, the limit and autopay, in the frame's order", () => {
    const boxes = infoBoxes({
      today: "2026-12-09",
      statementClosingDay: 18,
      paymentDueDay: 12,
      spendLimitCents: 15000,
      autopayOn: true,
      bankCard: { mask: "4821", balanceCents: 24000 },
      links,
    });
    expect(boxes).toEqual([
      { label: "Balance", value: "$240", sub: "From your bank" },
      { label: "Due", value: "Dec 12", sub: "in 3 days", href: "/dates" },
      { label: "Spend limit", value: "$150", unit: "a month", href: "/limit" },
      { label: "Autopay", value: "On", href: "/autopay" },
    ]);
  });

  it("without the bank's card, says when the statement closes, rolling into next month", () => {
    const [first, due] = infoBoxes({ today: "2026-12-20", statementClosingDay: 18, paymentDueDay: 12, spendLimitCents: null, autopayOn: false, bankCard: null, links });
    expect(first).toEqual({ label: "Statement closes", value: "Jan 18", sub: "in 29 days", href: "/dates" });
    expect(due).toEqual({ label: "Due", value: "Jan 12", sub: "in 23 days", href: "/dates" });
  });

  it("asks for what is missing, each box opening where it is added", () => {
    expect(infoBoxes({ today: "2026-12-09", statementClosingDay: null, paymentDueDay: null, spendLimitCents: null, autopayOn: false, bankCard: null, links })).toEqual([
      { label: "Statement closes", value: "Not added", sub: "Add your dates", href: "/dates" },
      { label: "Due", value: "Not added", sub: "Add your dates", href: "/dates" },
      { label: "Spend limit", value: "Not set", sub: "Set one", href: "/limit" },
      { label: "Autopay", value: "Off", href: "/autopay" },
    ]);
  });

  it("never shows a negative balance (a card paid past zero)", () => {
    const [first] = infoBoxes({ today: "2026-12-09", statementClosingDay: 18, paymentDueDay: 12, spendLimitCents: null, autopayOn: false, bankCard: { mask: null, balanceCents: -500 }, links });
    expect(first.value).toBe("$0");
  });

  it.each([
    ["2026-12-09", "today"],
    ["2026-12-10", "tomorrow"],
    ["2026-12-12", "in 3 days"],
  ])("due on %s is %s", (date, words) => {
    expect(inDays("2026-12-09", date)).toBe(words);
  });
});
