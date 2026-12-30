// Created with Claude Code (2026-12-23). What a student left out of their
// spending: the totals, the lists behind them, and which deposits are offered.
// Made-up rows.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { BillAnswer } from "@/lib/safe-to-spend/compute";
import { monthSpending } from "@/lib/safe-to-spend/plan";
import { monthTransactions } from "@/lib/safe-to-spend/plan-inputs";

import { isBucketMove } from "./bucket-move";
import { countableLeftOut, NO_CORRECTIONS, refundedCents, refundedTwice, spendingLists, withoutLeftOut, type Correction, type Corrections } from "./corrections";
import { lineTransactions, type MonthTransactionRow } from "./line-transactions";
import { likelyPayback, paybacksFor } from "./payback";
import { loadBudget } from "./store";

const row = (id: string, day: number, cents: number, category: string, detailed: string, over: Partial<MonthTransactionRow> = {}): MonthTransactionRow => ({
  transaction_id: id, posted_on: `2026-12-${String(day).padStart(2, "0")}`, amount_cents: cents, merchant_name: id, description: id, category, category_detailed: detailed, in_income: false, in_spending: true, ...over,
});
const food = (id: string, day: number, cents: number) => row(id, day, cents, "FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT");
const deposit = (id: string, day: number, cents: number, detailed = "TRANSFER_IN_TRANSFER_IN_FROM_APPS") => row(id, day, -cents, "TRANSFER_IN", detailed, { in_spending: false });
const leaving = (entries: Record<string, number | Correction>): Corrections => new Map(Object.entries(entries).map(([id, c]) => [id, typeof c === "number" ? { leftOutCents: c, forId: null } : c]));
const rent: BillAnswer = { bill: "rent", coveredBy: "me", monthlyCents: 60_000, dueDay: 1 };
const spent = (rows: MonthTransactionRow[], corrections: Corrections = NO_CORRECTIONS, bills: BillAnswer[] = []) => monthSpending(monthTransactions(rows, corrections), bills);
const key = (id: string) => `key-${id}`;

describe("the month's spending with corrections", () => {
  const rows = [food("dinner", 10, 12_000), food("coffee", 11, 500), row("refund", 12, -200, "FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT")];

  it("counts less what was left out, part or all of a payment", () => {
    expect(spent(rows).cents).toBe(12_300);
    expect(spent(rows, leaving({ dinner: 4_000 }))).toEqual({ cents: 8_300, parts: ["counted", "counted", "counted"] });
    expect(spent(rows, leaving({ dinner: 12_000 }))).toEqual({ cents: 300, parts: ["left_out", "counted", "counted"] });
  });

  it("never takes off more than the payment, and never touches a refund", () => {
    expect(spent(rows, leaving({ dinner: 99_999 })).cents).toBe(300);
    expect(spent(rows, leaving({ refund: 200 })).cents).toBe(12_300);
  });

  it("every cent left out lowers spending by a cent, never more and never the other way", () => {
    for (let left = 0; left <= 12_000; left += 371) expect(spent(rows, leaving({ dinner: left })).cents).toBe(12_300 - left);
  });

  it("rent a roommate paid half of is matched at the full amount only", () => {
    const zelle = (cents: number) => row("landlord", 1, cents, "TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER");
    expect(spent([zelle(120_000)], leaving({ landlord: 60_000 }), [rent])).toEqual({ cents: 60_000, parts: ["counted"] });
    expect(spent([zelle(60_000)], leaving({ landlord: 30_000 }), [rent])).toEqual({ cents: 0, parts: ["bill"] });
    expect(spent([zelle(60_000)], NO_CORRECTIONS, [rent])).toEqual({ cents: 0, parts: ["bill"] });
  });

  // Review, Dec 23: half of a payment was taken for a bill of that size.
  it("half of a payment is never taken for a bill of that size", () => {
    const paidRent = row("landlord", 1, 60_000, "RENT_AND_UTILITIES", "RENT_AND_UTILITIES_RENT");
    const ski = row("ski house", 3, 120_000, "TRANSFER_OUT", "TRANSFER_OUT_TRANSFER_OUT_FROM_APPS");
    expect(spent([paidRent, ski], leaving({ "ski house": 60_000 }), [rent])).toEqual({ cents: 60_000, parts: ["bill", "counted"] });
    const byZelle = row("landlord", 1, 60_000, "TRANSFER_OUT", "TRANSFER_OUT_TRANSFER_OUT_FROM_APPS");
    const late = { ...ski, posted_on: "2026-12-24" };
    expect(spent([byZelle, late], leaving({ "ski house": 60_000 }), [rent]).cents).toBe(60_000);
    expect(spent([ski], leaving({ "ski house": 60_000 }), [rent]).cents).toBe(60_000);
    const phone = [{ name: "Verizon", amountCents: 6_000, nextDate: "2026-12-12", categoryDetailed: "RENT_AND_UTILITIES_TELEPHONE" }];
    const dinner = monthTransactions([food("dinner", 10, 12_000)], leaving({ dinner: 6_000 }));
    expect(monthSpending(dinner, [], phone as never)).toEqual({ cents: 6_000, parts: ["counted"] });
  });

  it("a move between savings buckets is never a refund", () => {
    const gift = row("donation", 5, 5_000, "GOVERNMENT_AND_NON_PROFIT", "GOVERNMENT_AND_NON_PROFIT_DONATIONS");
    const move = row("Giving Deposit CASH_CATEGORY", 9, -5_000, "GOVERNMENT_AND_NON_PROFIT", "GOVERNMENT_AND_NON_PROFIT_DONATIONS", { in_spending: false });
    expect(refundedCents([gift, move])).toEqual([0, 0]);
    expect(spent([gift, move], leaving({ donation: 5_000 })).cents).toBe(0);
  });

  it("a purchase refunded and left out comes off once", () => {
    const shop = (id: string, day: number, cents: number, store: string) => row(id, day, cents, "GENERAL_MERCHANDISE", "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES", { merchant_name: store });
    const rows = [shop("jacket", 5, 10_000, "Uniqlo"), shop("shoes", 6, 8_000, "Nike"), shop("back", 8, -10_000, "Uniqlo")];
    expect(spent(rows).cents).toBe(8_000);
    expect(spent(rows, leaving({ jacket: 10_000 })).cents).toBe(8_000);
    // Refunded in part: only the rest can come off.
    const part = [shop("jacket", 5, 10_000, "Uniqlo"), shop("shoes", 6, 8_000, "Nike"), shop("back", 8, -4_000, "Uniqlo")];
    expect(spent(part, leaving({ jacket: 10_000 })).cents).toBe(8_000);
    // One refund for two purchases, and a store's other name.
    const two = [shop("jacket", 5, 10_000, "Uniqlo"), shop("scarf", 5, 5_000, "Uniqlo"), shop("shoes", 6, 8_000, "Nike"), shop("back", 8, -15_000, "UNIQLO Online")];
    expect(spent(two, leaving({ jacket: 10_000, scarf: 5_000 })).cents).toBe(8_000);
    expect(refundedCents(two)).toEqual([10_000, 5_000, 0, 0]);
    // This month's line and the payments behind it say the same.
    const both = leaving({ jacket: 10_000, scarf: 5_000 });
    const behind = lineTransactions(withoutLeftOut(two, both, countableLeftOut(two, both)), "shopping_and_personal_care");
    expect(behind.reduce((sum, item) => sum + item.amountCents, 0)).toBe(8_000);
    expect(refundedTwice(two, both).reduce((sum, total) => sum + total.outCents, 0)).toBe(15_000);
    // Another store's refund of the same amount: the answer can still be undone.
    const other = [shop("target", 5, 2_000, "Target"), shop("back", 9, -2_000, "Amazon")];
    expect(spendingLists(other, spent(other, leaving({ target: 2_000 })).parts, leaving({ target: 2_000 }), key).counted[0]).toMatchObject({ corrected: true, leftOutCents: 0 });
    // The shoes were not returned, so they can still be left out.
    expect(spent(rows, leaving({ shoes: 8_000 })).cents).toBe(0);
  });

  it("a payment left out in full never takes a bill's place", () => {
    const rows = [row("friend", 1, 60_000, "TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER"), row("landlord", 2, 60_000, "TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER")];
    expect(spent(rows, leaving({ friend: 60_000 }), [rent])).toEqual({ cents: 0, parts: ["left_out", "bill"] });
  });

  it("parts keep the order the rows came in", () => {
    const newestFirst = [food("late", 20, 100), row("landlord", 1, 60_000, "TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER"), food("early", 1, 200)];
    expect(spent(newestFirst, NO_CORRECTIONS, [rent]).parts).toEqual(["counted", "bill", "counted"]);
  });
});

// Review, Dec 29: a payment left out looked as if the bank had never shown its
// bill, so the bill was added again and the month's total went up.
describe("This month's lines with corrections", () => {
  const load = async (rows: MonthTransactionRow[], corrections: Corrections, bills: BillAnswer[]) => {
    // spending_by_detailed_category(): each row less all that was saved for it.
    const totals = rows.flatMap((r) => {
      const cents = Number(r.amount_cents);
      const out = cents > 0 ? cents - Math.min(cents, corrections.get(r.transaction_id)?.leftOutCents ?? 0) : 0;
      return r.in_spending ? [{ category: r.category, category_detailed: r.category_detailed, out_cents: out, in_cents: cents < 0 ? -cents : 0 }] : [];
    });
    const saved = [...corrections].map(([transaction_id, c]) => ({ transaction_id, left_out_cents: c.leftOutCents, for_transaction_id: c.forId }));
    const query = (data: unknown[]) => {
      const result = { data, error: null };
      const chain: Record<string, unknown> = { then: (done: (value: unknown) => unknown) => Promise.resolve(result).then(done) };
      for (const name of ["select", "eq", "order", "range", "limit"]) chain[name] = () => chain;
      return chain;
    };
    const answers: Record<string, unknown[]> = { income_by_month: [{ month: "2026-12-01", income_cents: 200_000 }], spending_by_detailed_category: totals, spending_by_category: totals, my_transactions: rows };
    const student = { studentId: "s", supabase: { rpc: (name: string) => query(answers[name] ?? []), from: (table: string) => query(table === "transaction_corrections" ? saved : []) } };
    const result = await loadBudget(student as unknown as Parameters<typeof loadBudget>[0], 0, new Date("2027-01-10T17:00:00Z"), bills);
    if (!result.ok) throw new Error(result.error.message);
    const lines = [...result.value.needs, ...result.value.wants];
    return { left: result.value.remainingCents, spent: lines.reduce((sum, line) => sum + line.amountCents, 0), answers: lines.flatMap((line) => line.answers) };
  };
  const answer = (bill: BillAnswer["bill"], monthlyCents: number): BillAnswer => ({ bill, coveredBy: "me", monthlyCents, dueDay: 1 });
  const shop = row("market", 5, 8_000, "FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES");
  const zelle = row("landlord", 1, 120_000, "TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER");
  const phone = row("phone", 3, 4_500, "RENT_AND_UTILITIES", "RENT_AND_UTILITIES_TELEPHONE");

  it.each([
    ["groceries", shop, answer("groceries", 30_000)],
    ["rent by Zelle", zelle, answer("rent", 120_000)],
    ["phone", phone, answer("phone", 4_500)],
  ])("%s: every cent left out lowers the month by a cent, and no bill comes back", async (_, payment, bill) => {
    const full = Number(payment.amount_cents);
    expect(await load([payment], NO_CORRECTIONS, [bill])).toEqual({ left: 200_000 - full, spent: full, answers: [] });
    for (const left of [1, full / 2, full - 1, full]) {
      expect(await load([payment], leaving({ [payment.transaction_id]: left }), [bill])).toEqual({ left: 200_000 - full + left, spent: full - left, answers: [] });
    }
  });

  it("a bill the bank never showed is still added", async () => {
    const { spent: total, answers } = await load([shop], leaving({ market: 8_000 }), [answer("rent", 120_000)]);
    expect(total).toBe(120_000);
    expect(answers).toHaveLength(1);
  });
});

describe("withoutLeftOut", () => {
  it("shrinks or drops a row on either side, and leaves the rest alone", () => {
    const rows = [food("dinner", 10, 12_000), deposit("maya", 12, 5_000), deposit("sam", 13, 9_000)];
    const left = withoutLeftOut(rows, leaving({ dinner: 12_000, maya: 5_000, sam: 7_000 }));
    expect(left.map((r) => [r.transaction_id, r.amount_cents])).toEqual([["sam", -2_000]]);
    expect(withoutLeftOut(rows, NO_CORRECTIONS)).toEqual(rows);
  });
});

describe("the lists behind Spent so far", () => {
  const rows = [food("dinner", 10, 12_000), food("coffee", 11, 500), row("landlord", 1, 60_000, "TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER"), row("refund", 12, -200, "FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT"), deposit("maya", 12, 5_000), deposit("own savings", 12, 5_000, "TRANSFER_IN_SAVINGS"), deposit("bucket", 13, 700, "TRANSFER_IN_DEPOSIT")];
  rows[6].description = "Travel Deposit CASH_CATEGORY";
  const lists = (corrections: Corrections) => {
    const { cents, parts } = spent(rows, corrections, [rent]);
    return { cents, ...spendingLists(rows, parts, corrections, key) };
  };

  it("the counted rows add up to the total, before and after a correction", () => {
    for (const corrections of [NO_CORRECTIONS, leaving({ dinner: 4_000 }), leaving({ dinner: 12_000 })]) {
      const { cents, counted } = lists(corrections);
      expect(counted.reduce((sum, item) => sum + item.amountCents - item.leftOutCents, 0)).toBe(cents);
    }
  });

  it("a payment is in one list, never both; a bill is in neither", () => {
    const before = lists(NO_CORRECTIONS);
    expect(before.counted.map((item) => item.name)).toEqual(["dinner", "coffee", "refund"]);
    expect(before.notCounted).toEqual([]);
    const after = lists(leaving({ dinner: 12_000 }));
    expect(after.counted.map((item) => item.name)).toEqual(["coffee", "refund"]);
    expect(after.notCounted.map((item) => item.name)).toEqual(["dinner"]);
  });

  it("offers a friend's deposit, never the student's own money or one already used", () => {
    expect(lists(NO_CORRECTIONS).moneyIn.map((item) => item.name)).toEqual(["maya"]);
    expect(lists(leaving({ dinner: 5_000, maya: { leftOutCents: 5_000, forId: "dinner" } })).moneyIn).toEqual([]);
  });

  it("the student's own transfers are never offered, and an unnamed deposit is never likely", () => {
    const out = row("to checking", 11, 5_000, "TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER", { in_spending: false });
    const named = { ...deposit("a", 20, 900, "TRANSFER_IN_ACCOUNT_TRANSFER"), merchant_name: null, description: "ONLINE TRANSFER FROM SAVINGS 1234" };
    const own = [food("dinner", 10, 5_000), out, deposit("move", 11, 5_000, "TRANSFER_IN_ACCOUNT_TRANSFER"), named, deposit("mystery", 12, 700, "TRANSFER_IN_DEPOSIT"), { ...deposit("v", 12, 800), merchant_name: null, description: "Venmo" }];
    const { moneyIn } = spendingLists(own, spent(own).parts, NO_CORRECTIONS, key);
    expect(moneyIn.map((item) => [item.name, item.likely])).toEqual([["mystery", false], ["Venmo", true]]);
  });

  it("a friend by a payment app is offered, whatever their name or what else moved", () => {
    const toSavings = row("to savings", 12, 5_000, "TRANSFER_OUT", "TRANSFER_OUT_SAVINGS", { in_spending: false });
    const friends = ["ZELLE PAYMENT FROM SAVANNAH LEE", "ZELLE PAYMENT FROM MAYA PATEL"].map((description, n) => ({ ...deposit(`f${n}`, 11, 5_000), merchant_name: null, description }));
    expect(spendingLists([toSavings, ...friends], spent([toSavings, ...friends]).parts, NO_CORRECTIONS, key).moneyIn).toHaveLength(2);
  });

  it("names every row by its key, never the bank's id", () => {
    const { counted, moneyIn } = lists(NO_CORRECTIONS);
    for (const item of [...counted, ...moneyIn]) expect(item.key).toMatch(/^key-/);
    expect(JSON.stringify(counted)).not.toContain("transaction_id");
  });
});

describe("which deposits are offered", () => {
  const dinner = { key: "d", postedOn: "2026-12-10", amountCents: 12_000 };
  const inOn = (k: string, postedOn: string, amountCents: number) => ({ key: k, postedOn, amountCents, likely: true });

  it("the exact amount first, then the nearest day; nothing far away", () => {
    const rows = [inOn("far", "2026-10-01", 12_000), inOn("near", "2026-12-11", 3_000), inOn("later", "2026-12-20", 4_000), inOn("exact", "2026-12-15", 12_000)];
    expect(paybacksFor(dinner, rows).map((r) => r.key)).toEqual(["exact", "near", "later"]);
  });

  it("ticks only the one exact deposit soon after; two, or a late or earlier one, is the student's to say", () => {
    expect(likelyPayback(dinner, [inOn("a", "2026-12-11", 12_000), inOn("b", "2026-12-12", 500)])?.key).toBe("a");
    expect(likelyPayback(dinner, [inOn("a", "2026-12-11", 12_000), inOn("b", "2026-12-12", 12_000)])).toBeNull();
    expect(likelyPayback(dinner, [inOn("a", "2026-12-30", 12_000)])).toBeNull();
    expect(likelyPayback(dinner, [inOn("a", "2026-12-08", 12_000)])).toBeNull();
    expect(likelyPayback(dinner, [{ ...inOn("a", "2026-12-11", 12_000), likely: false }])).toBeNull();
  });
});

describe("isBucketMove", () => {
  it("knows a move in or out of a bucket, never interest, cash or a real deposit", () => {
    for (const move of ["Travel Withdrawal CASH_CATEGORY", "Emergency Fund deposit cash_category "]) expect(isBucketMove(move), move).toBe(true);
    for (const other of ["Interest paid in CASH_CATEGORY", "ATM WITHDRAWAL", "MOBILE DEPOSIT", "", null, undefined]) expect(isBucketMove(other), String(other)).toBe(false);
  });
});
