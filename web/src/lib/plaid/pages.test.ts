// Created with Claude Code (2026-12-07). Every row of a list the API answers
// 1,000 at a time (review of phase 2: a heavy student's reads were cut at
// 1,000 rows, silently).
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Student } from "@/lib/api/auth";

import { MAX_PAGES, monthTransactionRows, PAGE_ROWS, readAllPages, RECENT_MAX_PAGES, recentTransactions } from "./pages";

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
    expect(await readAllPages(empty.page)).toEqual({ ok: true, value: [], partial: false });
    expect(empty.asked).toHaveLength(1);
  });

  it("stops at 20 pages, so a list that never ends never holds a page load, and says the read is partial (Dec 8)", async () => {
    const { page, asked } = list(Number.MAX_SAFE_INTEGER);
    const read = await readAllPages(page);
    expect(MAX_PAGES).toBe(20);
    expect(asked).toHaveLength(20);
    expect(read.ok && read.value.length).toBe(20_000);
    expect(read.ok && read.partial).toBe(true);
    // A function's own cap reached is partial too (my_recent_transactions: 5,000).
    expect(await readAllPages(list(5_000).page, 5_000)).toMatchObject({ ok: true, partial: true });
    expect(await readAllPages(list(4_999).page, 5_000)).toMatchObject({ ok: true, partial: false });
  });

  it("an error on any page is the answer: half a list is never passed off as the whole", async () => {
    expect(await readAllPages(list(2_500, 1).page)).toEqual({ ok: false, error: { code: "57014", message: "timeout" } });
  });
});

describe("the transaction reads", () => {
  // The student's client. The keyset read (my_recent_transactions_page, Dec 8)
  // answers 1,000 rows after the cursor from `rows()`, read again on every
  // call so a test can change the bank between pages; missing: not applied
  // yet. The other reads chain rpc(...).order(...).order(...).range(from, to).
  type Row = { transaction_id?: string; posted_on: string; amount_cents: string };
  function student(rows: () => Row[], { missing = false, onCall }: { missing?: boolean; onCall?: (index: number) => void } = {}) {
    const calls: { name: string; args: unknown; orders: unknown[][]; range: [number, number] }[] = [];
    const order = (list: Row[]) => [...list].sort((a, b) => b.posted_on.localeCompare(a.posted_on) || (a.transaction_id ?? "").localeCompare(b.transaction_id ?? ""));
    const rpc = (name: string, args: Record<string, unknown>) => {
      const call = { name, args, orders: [] as unknown[][], range: [0, 0] as [number, number] };
      calls.push(call);
      onCall?.(calls.length - 1);
      if (name === "my_recent_transactions_page") {
        if (missing) return Promise.resolve({ data: null, error: { code: "PGRST202", message: "not found" } });
        const before = args.p_before_posted_on as string | null;
        const after = (args.p_after_transaction_id as string | null) ?? "";
        const page = order(rows()).filter((row) => before === null || row.posted_on < before || (row.posted_on === before && (row.transaction_id ?? "") > after));
        return Promise.resolve({ data: page.slice(0, 1000), error: null });
      }
      const builder = {
        order: (...by: unknown[]) => {
          call.orders.push(by);
          return builder;
        },
        range: (from: number, to: number) => {
          call.range = [from, to];
          return Promise.resolve({ data: order(rows()).slice(from, Math.min(to + 1, from + 1000)), error: null });
        },
      };
      return builder;
    };
    return { student: { studentId: "s1", email: null, supabase: { rpc } } as unknown as Student, calls };
  }
  const make = (count: number, prefix = "t") => Array.from({ length: count }, (_, n) => ({ transaction_id: `${prefix}${String(n).padStart(6, "0")}`, amount_cents: "-1200", posted_on: `2026-12-${String(1 + (n % 7)).padStart(2, "0")}` }));

  it("recentTransactions reads 2,500 rows by keyset, each page after the last row read, and amounts become numbers", async () => {
    const rows = make(2_500);
    const { student: s, calls } = student(() => rows);
    const read = await recentTransactions(s, 124);
    expect(read).toMatchObject({ ok: true, partial: false });
    expect(read.ok && read.value).toHaveLength(2_500);
    expect(read.ok && new Set(read.value.map((row) => row.transaction_id)).size).toBe(2_500);
    expect(read.ok && read.value[0].amount_cents).toBe(-1200);
    expect(calls).toHaveLength(3);
    expect(calls[0]).toMatchObject({ name: "my_recent_transactions_page", args: { p_days: 124, p_before_posted_on: null, p_after_transaction_id: null } });
    const last = read.ok ? read.value[999] : null;
    expect(calls[1].args).toEqual({ p_days: 124, p_before_posted_on: last?.posted_on, p_after_transaction_id: last?.transaction_id });
  });

  // The audit's probe7, Dec 8: by offset, a sync between two pages repeated
  // the rows at the page edge (3 new rows: 3 read twice) or skipped them.
  it("a sync landing between two pages repeats and skips nothing", async () => {
    const rows = make(2_500);
    const { student: s } = student(() => rows, { onCall: (index) => index === 1 && rows.push({ transaction_id: "new1", posted_on: "2026-12-31", amount_cents: "-100" }) });
    const read = await recentTransactions(s, 124);
    const ids = read.ok ? read.value.map((row) => row.transaction_id) : [];
    expect(ids).toHaveLength(2_500);
    expect(new Set(ids).size).toBe(2_500);
    const removed = make(2_500);
    const { student: s2 } = student(() => removed, { onCall: (index) => index === 1 && removed.splice(0, 3) });
    const read2 = await recentTransactions(s2, 124);
    // Every row still in the bank is read, once.
    const read2Ids = new Set(read2.ok ? read2.value.map((row) => row.transaction_id) : []);
    expect(removed.filter((row) => !read2Ids.has(row.transaction_id))).toEqual([]);
    expect(read2.ok && read2.value.length).toBe(read2Ids.size);
  });

  it("30 full pages is partial; not applied yet, my_recent_transactions by offset as before, its 5,000th row partial, each row once", async () => {
    const huge = make(30_500);
    expect(RECENT_MAX_PAGES).toBe(30);
    expect(await recentTransactions(student(() => huge).student, 730)).toMatchObject({ ok: true, partial: true });
    const old = make(5_000);
    const { student: s, calls } = student(() => old, { missing: true });
    const read = await recentTransactions(s, 730);
    expect(read).toMatchObject({ ok: true, partial: true });
    expect(read.ok && read.value).toHaveLength(5_000);
    expect(calls[1]).toMatchObject({ name: "my_recent_transactions", args: { p_days: 730 }, orders: [["posted_on", { ascending: false }], ["transaction_id"]] });
    expect(await recentTransactions(student(() => make(1_200), { missing: true }).student, 124)).toMatchObject({ ok: true, partial: false });
  });

  it("monthTransactionRows reads every page of this month, each row once by id", async () => {
    const rows = make(1_200);
    const { student: s, calls } = student(() => rows, { onCall: (index) => index === 1 && rows.push({ transaction_id: "new1", posted_on: "2026-12-31", amount_cents: "500" }) });
    const read = await monthTransactionRows(s, "2026-12-01");
    // The new row pushed page 2 down by one: its first row was read on page 1 too, and is kept once.
    expect(read.ok && read.value).toHaveLength(1_200);
    expect(read.ok && new Set(read.value.map((row) => row.transaction_id)).size).toBe(1_200);
    expect(calls.map((call) => [call.name, call.args])).toEqual([["my_transactions", { p_month: "2026-12-01" }], ["my_transactions", { p_month: "2026-12-01" }]]);
  });
});
