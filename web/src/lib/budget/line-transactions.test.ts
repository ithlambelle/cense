// Created with Claude Code (2026-12-04). The transactions behind a line of
// This month: picked by the totals' own rules, so each line's rows add up to
// the number on the line.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { censeCategory, type CategoryKey, type DetailedTotal } from "./categories";
import { lineTransactions, transactionName, type MonthTransactionRow } from "./line-transactions";
import { buildBudgetLines } from "./lines";
import { loadLineTransactions } from "./store";

let n = 0;
function tx(over: Partial<MonthTransactionRow>): MonthTransactionRow {
  n += 1;
  return {
    transaction_id: `t${n}`,
    posted_on: "2026-11-10",
    merchant_name: null,
    description: null,
    amount_cents: 0,
    category: null,
    category_detailed: null,
    in_income: false,
    in_spending: false,
    ...over,
  };
}

// A month as my_transactions answers it: the flags are the database's rules.
const ROWS: MonthTransactionRow[] = [
  tx({ posted_on: "2026-11-28", amount_cents: -115000, category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_TRANSFER_IN_FROM_APPS", description: "ZELLE PAYMENT FROM DAVID ROSS", in_income: true, in_spending: true }),
  tx({ posted_on: "2026-11-17", amount_cents: -59000, category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: "Campus Cafe", in_income: true, in_spending: true }),
  tx({ posted_on: "2026-11-12", amount_cents: -3000, category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_TRANSFER_IN_FROM_APPS", description: "VENMO CASHOUT", in_spending: true }),
  tx({ posted_on: "2026-11-01", amount_cents: 65000, category: "RENT_AND_UTILITIES", category_detailed: "RENT_AND_UTILITIES_RENT", merchant_name: "Avalon Properties", in_spending: true }),
  tx({ posted_on: "2026-11-12", amount_cents: 4000, category: "RENT_AND_UTILITIES", category_detailed: "RENT_AND_UTILITIES_TELEPHONE", merchant_name: "  ", description: "VERIZON WIRELESS PAYMENT", in_spending: true }),
  tx({ posted_on: "2026-11-04", amount_cents: 5500, category: "FOOD_AND_DRINK", category_detailed: "FOOD_AND_DRINK_GROCERIES", merchant_name: "Trader Joe's", in_spending: true }),
  tx({ posted_on: "2026-11-05", amount_cents: 3000, category: "GENERAL_MERCHANDISE", category_detailed: "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES", merchant_name: "Uniqlo", in_spending: true }),
  // a refund under the purchase's category (D35)
  tx({ posted_on: "2026-11-09", amount_cents: -1000, category: "GENERAL_MERCHANDISE", category_detailed: "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES", merchant_name: "Uniqlo", in_spending: true }),
  // money in with no category: never a refund (D37), never part of a line
  tx({ posted_on: "2026-11-09", amount_cents: -2000, category: null, category_detailed: null, in_spending: true }),
  // a Zelle payment out with no name at all: Other, named by its line
  tx({ posted_on: "2026-11-20", amount_cents: 2500, category: "TRANSFER_OUT", category_detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", in_spending: true }),
  // not spending by the database's rule: a move to savings
  tx({ posted_on: "2026-11-15", amount_cents: 10000, category: "TRANSFER_OUT", category_detailed: "TRANSFER_OUT_SAVINGS" }),
  // paying the card: spending by the flag, but never a line (categories.ts)
  tx({ posted_on: "2026-11-21", amount_cents: 30000, category: "LOAN_PAYMENTS", category_detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", merchant_name: "Chase", in_spending: true }),
];

// What spending_by_detailed_category() and income_by_month() return for the
// same rows: the in_spending rows grouped, and the in_income rows summed.
function totalsOf(rows: MonthTransactionRow[]): { incomeCents: number | null; totals: DetailedTotal[] } {
  const groups = new Map<string, DetailedTotal>();
  for (const row of rows.filter((entry) => entry.in_spending)) {
    const key = `${row.category}/${row.category_detailed}`;
    const group = groups.get(key) ?? { category: row.category, categoryDetailed: row.category_detailed, outCents: 0, inCents: 0 };
    const cents = Number(row.amount_cents);
    if (cents > 0) group.outCents += cents;
    else group.inCents -= cents;
    groups.set(key, group);
  }
  const income = rows.filter((entry) => entry.in_income).reduce((sum, entry) => sum - Number(entry.amount_cents), 0);
  return { incomeCents: income === 0 ? null : income, totals: [...groups.values()] };
}

const sum = (rows: { amountCents: number }[]) => rows.reduce((total, row) => total + row.amountCents, 0);

describe("lineTransactions", () => {
  it("lists income as money in: wages and family money, never a cash-out", () => {
    expect(lineTransactions(ROWS, "income")).toEqual([
      { postedOn: "2026-11-28", name: "ZELLE PAYMENT FROM DAVID ROSS", amountCents: 115000 },
      { postedOn: "2026-11-17", name: "Campus Cafe", amountCents: 59000 },
    ]);
  });

  it("lists a spending line's payments, with a refund below zero", () => {
    expect(lineTransactions(ROWS, "shopping_and_personal_care")).toEqual([
      { postedOn: "2026-11-05", name: "Uniqlo", amountCents: 3000 },
      { postedOn: "2026-11-09", name: "Uniqlo", amountCents: -1000 },
    ]);
    expect(lineTransactions(ROWS, "rent_and_bills").map((row) => row.name)).toEqual(["Avalon Properties", "VERIZON WIRELESS PAYMENT"]);
  });

  it("leaves out money in with no category, savings and card payments", () => {
    const listed = (["income", "other", "shopping_and_personal_care", "rent_and_bills", "groceries"] as const).flatMap((line) => lineTransactions(ROWS, line));
    expect(listed.some((row) => row.amountCents === -2000 || row.amountCents === 2000)).toBe(false);
    expect(listed.some((row) => row.amountCents === 10000 || row.amountCents === 30000)).toBe(false);
  });

  it("adds up to the bank number buildBudgetLines shows on every line", () => {
    const { incomeCents, totals } = totalsOf(ROWS);
    const lines = buildBudgetLines({ month: "2026-11-01", incomeCents, totals, typed: {}, setAsideCents: 0, hasBankData: true });
    const shown = [lines.income, ...lines.needs, ...lines.wants];
    expect(shown.map((line) => line.key)).toEqual(["income", "rent_and_bills", "groceries", "shopping_and_personal_care", "other"]);
    for (const line of shown) {
      expect({ line: line.key, cents: sum(lineTransactions(ROWS, line.key as never)) }).toEqual({ line: line.key, cents: line.bankCents });
    }
  });

  it("names a row by its merchant, else the bank's line, else the line's label", () => {
    expect(transactionName({ merchant_name: " Uniqlo ", description: "UNIQLO 123" }, "shopping_and_personal_care")).toBe("Uniqlo");
    expect(transactionName({ merchant_name: null, description: "VENMO PAYMENT TO MAYA" }, "other")).toBe("VENMO PAYMENT TO MAYA");
    expect(transactionName({ merchant_name: "", description: " " }, "other")).toBe("Other");
    expect(lineTransactions(ROWS, "other")).toEqual([{ postedOn: "2026-11-20", name: "Other", amountCents: 2500 }]);
  });

  it("reads bigint amounts that arrive as strings", () => {
    const rows = [tx({ amount_cents: "-120050", category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: "Pay", in_income: true })];
    expect(lineTransactions(rows, "income")[0].amountCents).toBe(120050);
  });
});

// transaction_corrections as the student reads it.
const corrected = (rows: unknown[]) => () => {
  const chain = { select: () => chain, eq: () => chain, order: () => chain, range: () => Promise.resolve({ data: rows, error: null }) };
  return chain;
};
const lineOf = (row: (typeof ROWS)[number]) => censeCategory(row.category, row.category_detailed) as CategoryKey;

describe("loadLineTransactions", () => {
  it("reads the month with the student's own session and totals the line", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: ROWS, error: null });
    const student = { supabase: { rpc, from: corrected([]) }, studentId: "s1", email: null } as never;
    const read = await loadLineTransactions(student, "2026-11-01", "income");
    expect(rpc).toHaveBeenCalledWith("my_transactions", { p_month: "2026-11-01" });
    expect(read).toEqual({ ok: true, value: { line: "income", month: "2026-11-01", totalCents: 174000, transactions: lineTransactions(ROWS, "income") } });
  });

  it("passes a database error on", async () => {
    const error = { code: "PGRST202", message: "not found" };
    const student = { supabase: { rpc: vi.fn().mockResolvedValue({ data: null, error }), from: corrected([]) }, studentId: "s1", email: null } as never;
    expect(await loadLineTransactions(student, "2026-11-01", "income")).toEqual({ ok: false, error });
  });

  it("takes off what the student left out, as the line's own total does (Dec 23)", async () => {
    const spent = ROWS.find((row) => row.in_spending && Number(row.amount_cents) > 100)!;
    const line = lineOf(spent);
    const student = (rows: unknown[]) => ({ supabase: { rpc: vi.fn().mockResolvedValue({ data: ROWS, error: null }), from: corrected(rows) }, studentId: "s1", email: null }) as never;
    const before = await loadLineTransactions(student([]), "2026-11-01", line);
    const after = await loadLineTransactions(student([{ transaction_id: spent.transaction_id, left_out_cents: 100, for_transaction_id: null }]), "2026-11-01", line);
    expect(before.ok && after.ok && before.value.totalCents - after.value.totalCents).toBe(100);
  });
});
