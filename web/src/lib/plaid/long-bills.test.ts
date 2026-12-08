// Created with Claude Code (2026-12-07). Bills every 3, 6 or 12 months are
// found on the server after a sync, at most once a day, and saved; until Ben
// applies 20261207120000_long_cycle_bills.sql the table and the function are
// missing and everything works as before, silently.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./token-box", () => ({ openToken: vi.fn(), sealToken: vi.fn(), parseTokenKey: () => null }));

import type { Student } from "@/lib/api/auth";

import { LONG_BILLS_EVERY_HOURS, readLongBills, refreshLongBills } from "./long-bills";

const SAVED_BILL = { key: "annual:geico", name: "Geico", amountCents: 60_000, cadence: "annual", nextDue: "2027-01-13", lastSeen: "2026-01-14", since: "2026-12-07", categoryDetailed: "GENERAL_SERVICES_INSURANCE" };
const NOW = Date.parse("2026-12-07T15:00:00Z");

type Row = { bills: unknown; checked_at: string } | null;
// The student's client: one row (or an error) for long_cycle_bills, and pages
// of recent transactions: by keyset (my_recent_transactions_page, Dec 8),
// each call's arguments noted, or, with keyset false (not applied yet),
// my_recent_transactions by offset, each read noted with its range.
function student(saved: { data: Row; error: { code: string } | null }, pages: unknown[][] = [[]], keyset = true) {
  const ranges: [number, number][] = [];
  const keysets: unknown[] = [];
  const rpc = vi.fn((name: string, args?: unknown) => {
    if (name === "my_recent_transactions_page") {
      keysets.push(args);
      return Promise.resolve(keyset ? { data: pages[keysets.length - 1] ?? [], error: null } : { data: null, error: { code: "PGRST202", message: "not found" } });
    }
    let range: [number, number] = [0, 999];
    const builder = {
      order: () => builder,
      range: (from: number, to: number) => {
        range = [from, to];
        ranges.push(range);
        return builder;
      },
      then: (resolve: (value: { data: unknown; error: null }) => unknown) => Promise.resolve({ data: pages[range[0] / 1000] ?? [], error: null }).then(resolve),
    };
    return builder;
  });
  const from = vi.fn(() => {
    const chain = { select: () => chain, eq: () => chain, maybeSingle: () => Promise.resolve(saved) };
    return chain;
  });
  return { student: { studentId: "s1", email: null, supabase: { from, rpc } } as unknown as Student, rpc, from, ranges, keysets };
}
const server = (error: { code: string } | null = null) => ({ rpc: vi.fn(async () => ({ data: true, error })) });
const geico = (posted_on: string, n: number) => ({
  transaction_id: `g${n}`, account_id: "chk", posted_on, amount_cents: "60000", pending: false,
  category: "GENERAL_SERVICES", category_detailed: "GENERAL_SERVICES_INSURANCE", merchant_name: "Geico", description: null,
});

describe("readLongBills", () => {
  it("not applied yet: no bills, marked missing, never a throw", async () => {
    for (const code of ["PGRST205", "42P01"]) {
      expect(await readLongBills(student({ data: null, error: { code } }).student)).toEqual({ ok: false, missing: true });
    }
    expect(await readLongBills(student({ data: null, error: { code: "57014" } }).student)).toEqual({ ok: false, missing: false });
  });

  it("no row yet is no bills; a saved row is read defensively", async () => {
    expect(await readLongBills(student({ data: null, error: null }).student)).toEqual({ ok: true, value: { bills: [], checkedAt: null } });
    const read = await readLongBills(student({ data: { bills: [SAVED_BILL, { name: 5 }], checked_at: "2026-12-07T01:00:00Z" }, error: null }).student);
    expect(read).toEqual({ ok: true, value: { bills: [SAVED_BILL], checkedAt: "2026-12-07T01:00:00Z" } });
  });
});

describe("refreshLongBills", () => {
  it("table missing: skips, reads no transactions and saves nothing", async () => {
    const s = student({ data: null, error: { code: "PGRST205" } });
    const save = server();
    expect(await refreshLongBills(s.student, { now: NOW, today: "2026-12-07", server: save })).toBe("missing");
    expect(s.rpc).not.toHaveBeenCalled();
    expect(save.rpc).not.toHaveBeenCalled();
  });

  it("found in the last 20 hours: no 2-year read (Home refreshes hourly)", async () => {
    expect(LONG_BILLS_EVERY_HOURS).toBe(20);
    const s = student({ data: { bills: [], checked_at: new Date(NOW - 19 * 3_600_000).toISOString() }, error: null });
    expect(await refreshLongBills(s.student, { now: NOW, today: "2026-12-07", server: server() })).toBe("fresh");
    expect(s.rpc).not.toHaveBeenCalled();
  });

  it("older, or a new link (force): reads 2 years in pages and saves what it finds for this student", async () => {
    // A full first page (1,000 rows, the API's max_rows) means there may be more.
    const filler = Array.from({ length: 1000 }, (_, n) => ({ ...geico("2026-11-01", 100 + n), amount_cents: "1500", merchant_name: `Shop ${n}`, category: "FOOD_AND_DRINK" }));
    const s = student({ data: { bills: [SAVED_BILL], checked_at: new Date(NOW - 21 * 3_600_000).toISOString() }, error: null }, [filler, [geico("2026-01-14", 1), geico("2025-01-15", 2)]]);
    const save = server();
    expect(await refreshLongBills(s.student, { now: NOW, today: "2026-12-07", server: save })).toBe("saved");
    // By keyset: the second page starts after the first page's last row.
    expect(s.keysets).toEqual([
      { p_days: 730, p_before_posted_on: null, p_after_transaction_id: null },
      { p_days: 730, p_before_posted_on: "2026-11-01", p_after_transaction_id: "g1099" },
    ]);
    // Same cycle as saved: since stays Dec 7.
    expect(save.rpc).toHaveBeenCalledWith("save_long_cycle_bills", { p_student_id: "s1", p_bills: [SAVED_BILL] });
    // force: even right after the last reading.
    const fresh = student({ data: { bills: [], checked_at: new Date(NOW - 60_000).toISOString() }, error: null });
    expect(await refreshLongBills(fresh.student, { force: true, now: NOW, today: "2026-12-07", server: server() })).toBe("saved");
  });

  // Audit, Dec 8: the read stopped at 5,000 rows and said ok, so bills were
  // found in a cut list and saved.
  it("a read cut at its cap is partial: nothing saved, the last save stays", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const full = (page: number) => Array.from({ length: 1000 }, (_, n) => ({ ...geico("2026-11-01", page * 1000 + n), merchant_name: `Shop ${page}-${n}` }));
    const older = { data: { bills: [SAVED_BILL], checked_at: new Date(NOW - 21 * 3_600_000).toISOString() }, error: null };
    // 30 full pages by keyset (30,000 rows): partial.
    const save = server();
    expect(await refreshLongBills(student(older, Array.from({ length: 30 }, (_, page) => full(page))).student, { now: NOW, today: "2026-12-07", server: save })).toBe("partial");
    expect(save.rpc).not.toHaveBeenCalled();
    // Not applied yet: my_recent_transactions as before, by offset, and its 5,000th row means partial.
    const old = student(older, Array.from({ length: 5 }, (_, page) => full(page)), false);
    expect(await refreshLongBills(old.student, { now: NOW, today: "2026-12-07", server: save })).toBe("partial");
    expect(old.rpc).toHaveBeenCalledWith("my_recent_transactions", { p_days: 730 });
    expect(save.rpc).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("function missing, no service key, or a failed save: skipped, never thrown", async () => {
    const old = { data: null, error: null };
    expect(await refreshLongBills(student(old).student, { now: NOW, today: "2026-12-07", server: server({ code: "PGRST202" }) })).toBe("missing");
    expect(await refreshLongBills(student(old).student, { now: NOW, today: "2026-12-07", server: null })).toBe("not_configured");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await refreshLongBills(student(old).student, { now: NOW, today: "2026-12-07", server: server({ code: "23503" }) })).toBe("failed");
    // The code only, never a merchant or an amount.
    expect(warn).toHaveBeenCalledWith(JSON.stringify({ event: "long_bills_save_failed", code: "23503" }));
    warn.mockRestore();
  });
});
