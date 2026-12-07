// Created with Claude Code (2026-12-07). Every row of a list the API answers
// 1,000 at a time (review of phase 2: a heavy student's reads were cut at
// 1,000 rows, silently).
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Student } from "@/lib/api/auth";

import { MAX_PAGES, monthTransactionRows, PAGE_ROWS, readAllPages, recentTransactions } from "./pages";

// A list of `total` rows, answered as PostgREST does: the range asked for,
// never more than 1,000 rows a request.
function list(total: number, failOnPage: number | null = null) {
  const asked: [number, number][] = [];
  const page = (from: number, to: number) => {
    asked.push([from, to]);
    if (failOnPage !== null && from / PAGE_ROWS === failOnPage) return Promise.resolve({ data: null, error: { code: "57014", message: "timeout" } });
    const end = Math.min(total, to + 1, from + 1000);
    return Promise.resolve({ data: Array.from({ length: Math.max(0, end - from) }, (_, n) => from + n), error: null });
  };
  return { page, asked };
}

describe("readAllPages", () => {
  it("2,500 rows: three requests of 1,000, and every row once, in order", async () => {
    const { page, asked } = list(2_500);
    const read = await readAllPages(page);
    expect(asked).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    expect(read.ok && read.value).toEqual(Array.from({ length: 2_500 }, (_, n) => n));
  });

  it("exactly 1,000 rows asks once more, to see the list ended; none is one request", async () => {
    expect((await readAllPages(list(1_000).page)).ok).toBe(true);
    const { page, asked } = list(1_000);
    await readAllPages(page);
    expect(asked).toHaveLength(2);
    const empty = list(0);
    expect(await readAllPages(empty.page)).toEqual({ ok: true, value: [] });
    expect(empty.asked).toHaveLength(1);
  });

  it("stops at 20 pages, so a list that never ends never holds a page load", async () => {
    const { page, asked } = list(Number.MAX_SAFE_INTEGER);
    const read = await readAllPages(page);
    expect(MAX_PAGES).toBe(20);
    expect(asked).toHaveLength(20);
    expect(read.ok && read.value.length).toBe(20_000);
  });

  it("an error on any page is the answer: half a list is never passed off as the whole", async () => {
    expect(await readAllPages(list(2_500, 1).page)).toEqual({ ok: false, error: { code: "57014", message: "timeout" } });
  });
});

describe("the transaction reads", () => {
  // The student's client: rpc(...).order(...).order(...).range(from, to), as the reads chain it.
  function student(total: number) {
    const calls: { name: string; args: unknown; orders: unknown[][]; range: [number, number] }[] = [];
    const rpc = (name: string, args: unknown) => {
      const call = { name, args, orders: [] as unknown[][], range: [0, 0] as [number, number] };
      calls.push(call);
      const builder = {
        order: (...order: unknown[]) => {
          call.orders.push(order);
          return builder;
        },
        range: (from: number, to: number) => {
          call.range = [from, to];
          const end = Math.min(total, to + 1);
          const rows = Array.from({ length: Math.max(0, end - from) }, (_, n) => ({ transaction_id: `t${from + n}`, amount_cents: "-1200", posted_on: "2026-12-01" }));
          return Promise.resolve({ data: rows, error: null });
        },
      };
      return builder;
    };
    return { student: { studentId: "s1", email: null, supabase: { rpc } } as unknown as Student, calls };
  }

  it("recentTransactions reads 2,500 rows in a fixed order, and amounts become numbers", async () => {
    const { student: s, calls } = student(2_500);
    const read = await recentTransactions(s, 124);
    expect(read.ok && read.value).toHaveLength(2_500);
    expect(read.ok && read.value[2_499]).toMatchObject({ transaction_id: "t2499", amount_cents: -1200 });
    expect(calls.map((call) => call.range)).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    // Newest first, ties by id: the same order on every page, so no row is skipped or read twice.
    expect(calls[0]).toMatchObject({ name: "my_recent_transactions", args: { p_days: 124 }, orders: [["posted_on", { ascending: false }], ["transaction_id"]] });
  });

  it("monthTransactionRows reads every page of this month", async () => {
    const { student: s, calls } = student(1_200);
    const read = await monthTransactionRows(s, "2026-12-01");
    expect(read.ok && read.value).toHaveLength(1_200);
    expect(calls.map((call) => [call.name, call.args])).toEqual([["my_transactions", { p_month: "2026-12-01" }], ["my_transactions", { p_month: "2026-12-01" }]]);
  });
});
