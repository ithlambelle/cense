import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { reportServerError } = vi.hoisted(() => ({ reportServerError: vi.fn(async () => undefined) }));
vi.mock("@/lib/server-errors", () => ({ reportServerError }));

const plaid = vi.hoisted(() => ({ syncTransactionsPage: vi.fn() }));
vi.mock("./client", async (importOriginal) => ({ ...(await importOriginal<object>()), ...plaid }));

// No test here ever builds a real service client, whatever the shell exports
// (vercel env pull, direnv): the key is blanked for every test, and the
// client factory is a stub, so a save never reaches a real database.
const service = vi.hoisted(() => ({ createServiceClient: vi.fn() }));
vi.mock("@/lib/supabase/service", () => service);

import type { Student } from "@/lib/api/auth";

import type { PlaidTransaction } from "./client";
import type { PlaidConfig } from "./config";
import type { TokenKey } from "./token-box";
import { loadSpending, MAX_SYNC_PAGES, syncStudentTransactions, toStoredTransaction } from "./transactions";

const CONFIG: PlaidConfig = { clientId: "c", secret: "s", baseUrl: "https://sandbox.plaid.com", environment: "sandbox" as const, tokenKey: Buffer.alloc(32) as TokenKey };

const ITEM = { itemId: "item-1", accessToken: "access-1" };

const txn = (id: string, overrides: Partial<PlaidTransaction> = {}): PlaidTransaction => ({
  transaction_id: id,
  account_id: "acc-1",
  amount: 12.34,
  iso_currency_code: "USD",
  date: "2026-11-05",
  pending: false,
  merchant_name: "Chipotle",
  personal_finance_category: { primary: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_RESTAURANT" },
  ...overrides,
});

const page = (data: { added?: PlaidTransaction[]; modified?: PlaidTransaction[]; removed?: string[]; next: string; more?: boolean }) => ({
  ok: true,
  data: {
    added: data.added ?? [],
    modified: data.modified ?? [],
    removed: (data.removed ?? []).map((transaction_id) => ({ transaction_id })),
    next_cursor: data.next,
    has_more: data.more ?? false,
  },
});

function student(rpc: (name: string, args?: unknown) => unknown) {
  return { supabase: { rpc: vi.fn(async (name: string, args?: unknown) => rpc(name, args)) }, studentId: "student-1", email: null } as unknown as Student & {
    supabase: { rpc: ReturnType<typeof vi.fn> };
  };
}

beforeEach(() => {
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  plaid.syncTransactionsPage.mockReset();
  service.createServiceClient.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("toStoredTransaction", () => {
  it("keeps only the fields budgeting and bill detection need, in cents", () => {
    expect(toStoredTransaction(txn("t1"))).toEqual({
      transaction_id: "t1",
      account_id: "acc-1",
      posted_on: "2026-11-05",
      amount_cents: 1234,
      pending: false,
      category: "FOOD_AND_DRINK",
      category_detailed: "FOOD_AND_DRINK_RESTAURANT",
      merchant_name: "Chipotle",
      description: null,
      payment_app: null,
      counterparty_name: null,
      location_city: null,
      location_state: null,
    });
    // money in keeps Plaid's negative sign
    expect(toStoredTransaction(txn("t2", { amount: -480 }))?.amount_cents).toBe(-48_000);
    expect(toStoredTransaction(txn("t3", { amount: 0.1 + 0.2 }))?.amount_cents).toBe(30);
  });

  it("caps the merchant name a little past its column and drops a blank one", () => {
    // a little past the column's 100: the database masks long numbers, then cuts
    expect(toStoredTransaction(txn("t1", { merchant_name: "m".repeat(150) }))?.merchant_name).toHaveLength(140);
    expect(toStoredTransaction(txn("t1", { merchant_name: "  " }))?.merchant_name).toBeNull();
    expect(toStoredTransaction(txn("t1", { merchant_name: null }))?.merchant_name).toBeNull();
  });

  it("never cuts an emoji in half when capping the merchant name", () => {
    const name = toStoredTransaction(txn("t1", { merchant_name: `${"a".repeat(139)}\u{1F600}b` }))?.merchant_name ?? "";
    expect(Array.from(name)).toHaveLength(140);
    expect(name.endsWith("\u{1F600}")).toBe(true);
    // no lone surrogate: Postgres refuses one and the whole sync would fail
    expect(name.isWellFormed()).toBe(true);
  });

  it("drops an odd category", () => {
    expect(toStoredTransaction(txn("t1", { personal_finance_category: { primary: "food; drop", detailed: "x" } }))).toMatchObject({
      category: null,
      category_detailed: null,
    });
  });

  it("skips a transaction in another currency or without a date", () => {
    expect(toStoredTransaction(txn("t1", { iso_currency_code: "CAD" }))).toBeNull();
    expect(toStoredTransaction(txn("t1", { iso_currency_code: null }))).toBeNull();
    expect(toStoredTransaction(txn("t1", { date: "soon" }))).toBeNull();
  });

  it("keeps a transaction of any age, since rows stay while the bank is linked", () => {
    expect(toStoredTransaction(txn("t1", { date: "2023-01-15" }))?.posted_on).toBe("2023-01-15");
  });
});

describe("syncStudentTransactions", () => {
  it("reads every page from the saved cursor, then saves them all at once with the new cursor", async () => {
    plaid.syncTransactionsPage
      .mockResolvedValueOnce(page({ added: [txn("t1"), txn("cad", { iso_currency_code: "CAD" })], next: "c2", more: true }))
      .mockResolvedValueOnce(page({ modified: [txn("t0")], removed: ["gone"], next: "c3" }));
    const s = student((name) => (name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: true, error: null }));
    expect(await syncStudentTransactions(s, CONFIG, ITEM)).toEqual({ kind: "synced", saved: 2, removed: 1 });
    expect(plaid.syncTransactionsPage.mock.calls.map((call) => call[2])).toEqual(["c1", "c2"]);
    const apply = s.supabase.rpc.mock.calls.filter((call) => call[0] === "apply_plaid_transactions_sync");
    expect(apply).toHaveLength(1);
    expect(apply[0][1]).toMatchObject({ p_item_id: "item-1", p_start_cursor: "c1", p_removed: ["gone"], p_cursor: "c3" });
    expect(s.supabase.rpc).toHaveBeenCalledWith("plaid_transactions_cursor", { p_item_id: "item-1" });
    expect((apply[0][1] as { p_added: { transaction_id: string }[] }).p_added.map((row) => row.transaction_id)).toEqual(["t1"]);
  });

  it("sends the database old transactions too, but never a field it does not keep", async () => {
    plaid.syncTransactionsPage.mockResolvedValueOnce(
      page({ added: [txn("new"), txn("old", { date: "2024-10-01" })], modified: [txn("old-mod", { date: "2024-11-06" })], next: "c2" }),
    );
    const s = student((name) => (name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: true, error: null }));
    expect(await syncStudentTransactions(s, CONFIG, ITEM)).toEqual({ kind: "synced", saved: 3, removed: 0 });
    const args = s.supabase.rpc.mock.calls.find((call) => call[0] === "apply_plaid_transactions_sync")?.[1] as {
      p_added: Record<string, unknown>[];
      p_modified: Record<string, unknown>[];
    };
    expect(args.p_added.map((row) => row.transaction_id)).toEqual(["new", "old"]);
    expect(args.p_modified.map((row) => row.transaction_id)).toEqual(["old-mod"]);
    expect(Object.keys(args.p_added[0]).sort()).toEqual([
      "account_id",
      "amount_cents",
      "category",
      "category_detailed",
      "counterparty_name",
      "description",
      "location_city",
      "location_state",
      "merchant_name",
      "payment_app",
      "pending",
      "posted_on",
      "transaction_id",
    ]);
  });

  it("starts from the beginning when there is no cursor yet", async () => {
    plaid.syncTransactionsPage.mockResolvedValueOnce(page({ added: [txn("t1")], next: "c1" }));
    const s = student((name) => (name === "plaid_transactions_cursor" ? { data: null, error: null } : { data: true, error: null }));
    await syncStudentTransactions(s, CONFIG, ITEM);
    expect(plaid.syncTransactionsPage.mock.calls[0][2]).toBeNull();
    // the database treats "" as no cursor, so a first sync is not refused
    expect(s.supabase.rpc.mock.calls.find((call) => call[0] === "apply_plaid_transactions_sync")?.[1]).toMatchObject({ p_start_cursor: "" });
  });

  it("starts again from the saved cursor when Plaid's data changes mid-way", async () => {
    plaid.syncTransactionsPage
      .mockResolvedValueOnce(page({ added: [txn("t1")], next: "c2", more: true }))
      .mockResolvedValueOnce({ ok: false, kind: "plaid", code: "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" })
      .mockResolvedValueOnce(page({ added: [txn("t1"), txn("t2")], next: "c9" }));
    const s = student((name) => (name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: true, error: null }));
    expect(await syncStudentTransactions(s, CONFIG, ITEM)).toEqual({ kind: "synced", saved: 2, removed: 0 });
    expect(plaid.syncTransactionsPage.mock.calls.map((call) => call[2])).toEqual(["c1", "c2", "c1"]);
  });

  it("saves nothing when Plaid fails, or when there are too many pages", async () => {
    plaid.syncTransactionsPage.mockResolvedValueOnce({ ok: false, kind: "network" });
    const s = student(() => ({ data: "c1", error: null }));
    expect(await syncStudentTransactions(s, CONFIG, ITEM)).toEqual({ kind: "plaid", failure: { ok: false, kind: "network" } });

    plaid.syncTransactionsPage.mockResolvedValue(page({ added: [txn("t1")], next: "cx", more: true }));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await syncStudentTransactions(s, CONFIG, ITEM)).toEqual({ kind: "too_many_pages" });
    expect(plaid.syncTransactionsPage).toHaveBeenCalledTimes(1 + MAX_SYNC_PAGES);
    expect(s.supabase.rpc.mock.calls.some((call) => call[0] === "apply_plaid_transactions_sync")).toBe(false);
    // Never silent: the log and error tracking say which cap, and nothing about the student.
    expect(log).toHaveBeenCalledWith(JSON.stringify({ event: "plaid_transactions_cap_reached", cap: "pages" }));
    expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), { where: "plaid_transactions_sync", cap: "pages" });
  });

  it("an abuse guard, not a storage limit: 200 pages of 500, and says so when the database's row cap is reached", async () => {
    expect(MAX_SYNC_PAGES).toBe(200);
    plaid.syncTransactionsPage.mockResolvedValue(page({ added: [txn("t1")], next: "c2" }));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const full = student((name) =>
      name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: null, error: { code: "54000", message: "too many transactions kept" } },
    );
    expect(await syncStudentTransactions(full, CONFIG, ITEM)).toEqual({ kind: "too_many_rows" });
    expect(log).toHaveBeenCalledWith(JSON.stringify({ event: "plaid_transactions_cap_reached", cap: "rows" }));
    expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), { where: "plaid_transactions_sync", cap: "rows" });
  });

  it("says when the database refused the batch (relinked, or another sync saved first), or failed", async () => {
    plaid.syncTransactionsPage.mockResolvedValue(page({ next: "c2" }));
    const gone = student((name) => (name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: false, error: null }));
    expect(await syncStudentTransactions(gone, CONFIG, ITEM)).toEqual({ kind: "not_applied" });
    const broken = student(() => ({ data: null, error: { code: "57014", message: "canceling statement" } }));
    expect(await syncStudentTransactions(broken, CONFIG, ITEM)).toEqual({ kind: "database", code: "57014" });
  });
});

describe("syncStudentTransactions, only the server saves", () => {
  const server = (answer: { data: unknown; error: { code?: string } | null }) => ({ rpc: vi.fn<(name: string, args: Record<string, unknown>) => Promise<typeof answer>>(async () => answer) });

  it("saves with the service role for the student in the session, never with the student's own client", async () => {
    plaid.syncTransactionsPage.mockResolvedValueOnce(page({ added: [txn("t1")], next: "c2" }));
    const s = student((name) => (name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: true, error: null }));
    const saver = server({ data: true, error: null });
    expect(await syncStudentTransactions(s, CONFIG, ITEM, saver)).toEqual({ kind: "synced", saved: 1, removed: 0 });
    expect(saver.rpc).toHaveBeenCalledTimes(1);
    expect(saver.rpc.mock.calls[0][0]).toBe("apply_plaid_transactions_sync_as");
    expect(saver.rpc.mock.calls[0][1]).toMatchObject({ p_student_id: "student-1", p_item_id: "item-1", p_start_cursor: "c1", p_cursor: "c2" });
    expect(s.supabase.rpc.mock.calls.some((call) => call[0] === "apply_plaid_transactions_sync")).toBe(false);
  });

  it("falls back to the old save only while the new function is not in the database yet", async () => {
    plaid.syncTransactionsPage.mockResolvedValueOnce(page({ added: [txn("t1")], next: "c2" }));
    const s = student((name) => (name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: true, error: null }));
    const saver = server({ data: null, error: { code: "PGRST202" } });
    expect(await syncStudentTransactions(s, CONFIG, ITEM, saver)).toEqual({ kind: "synced", saved: 1, removed: 0 });
    expect(s.supabase.rpc.mock.calls.filter((call) => call[0] === "apply_plaid_transactions_sync")).toHaveLength(1);
  });

  it("saves through the service client made from the server's key", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", " service-key ");
    const saver = server({ data: true, error: null });
    service.createServiceClient.mockReturnValue(saver);
    plaid.syncTransactionsPage.mockResolvedValueOnce(page({ added: [txn("t1")], next: "c2" }));
    const s = student((name) => (name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: true, error: null }));
    expect(await syncStudentTransactions(s, CONFIG, ITEM)).toEqual({ kind: "synced", saved: 1, removed: 0 });
    expect(service.createServiceClient).toHaveBeenCalledWith("service-key");
    expect(saver.rpc.mock.calls[0][0]).toBe("apply_plaid_transactions_sync_as");
  });

  it("says the server is not configured when the key is missing, and returns the database's code", async () => {
    plaid.syncTransactionsPage.mockResolvedValueOnce(page({ added: [txn("t1")], next: "c2" }));
    const s = student((name) => (name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: null, error: { code: "42501" } }));
    expect(await syncStudentTransactions(s, CONFIG, ITEM)).toEqual({ kind: "database", code: "42501" });
    expect(service.createServiceClient).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(JSON.stringify({ event: "plaid_transactions_not_configured", missing: ["SUPABASE_SERVICE_ROLE_KEY"] }));
  });

  it("does not say so when the server saves", async () => {
    plaid.syncTransactionsPage.mockResolvedValueOnce(page({ added: [txn("t1")], next: "c2" }));
    const s = student((name) => (name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: true, error: null }));
    await syncStudentTransactions(s, CONFIG, ITEM, server({ data: true, error: null }));
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each(["PGRST301", "PGRST203", "42883", "", "08006"])("never falls back to the student's client on %s", async (code) => {
    plaid.syncTransactionsPage.mockResolvedValueOnce(page({ added: [txn("t1")], next: "c2" }));
    const s = student((name) => (name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: true, error: null }));
    expect((await syncStudentTransactions(s, CONFIG, ITEM, server({ data: null, error: { code } }))).kind).toBe("database");
    expect(s.supabase.rpc.mock.calls.some((call) => call[0] === "apply_plaid_transactions_sync")).toBe(false);
  });

  it("a service save that answers false saves nothing and does not retry as the student", async () => {
    plaid.syncTransactionsPage.mockResolvedValueOnce(page({ added: [txn("t1")], next: "c2" }));
    const s = student((name) => (name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: true, error: null }));
    expect(await syncStudentTransactions(s, CONFIG, ITEM, server({ data: false, error: null }))).toEqual({ kind: "not_applied" });
    expect(s.supabase.rpc).toHaveBeenCalledTimes(1);
  });

  it("the fallback sends the old function exactly its old arguments, with no student id", async () => {
    plaid.syncTransactionsPage.mockResolvedValueOnce(page({ added: [txn("t1")], next: "c2" }));
    const s = student((name) => (name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: true, error: null }));
    await syncStudentTransactions(s, CONFIG, ITEM, server({ data: null, error: { code: "PGRST202" } }));
    const old = s.supabase.rpc.mock.calls.find((call) => call[0] === "apply_plaid_transactions_sync");
    expect(Object.keys(old![1] as object).sort()).toEqual(["p_added", "p_cursor", "p_item_id", "p_modified", "p_removed", "p_start_cursor"]);
  });

  it("never falls back when the database refuses the save for any other reason", async () => {
    plaid.syncTransactionsPage.mockResolvedValueOnce(page({ added: [txn("t1")], next: "c2" }));
    const s = student((name) => (name === "plaid_transactions_cursor" ? { data: "c1", error: null } : { data: true, error: null }));
    const saver = server({ data: null, error: { code: "42501" } });
    expect(await syncStudentTransactions(s, CONFIG, ITEM, saver)).toEqual({ kind: "database", code: "42501" });
    expect(s.supabase.rpc.mock.calls.some((call) => call[0] === "apply_plaid_transactions_sync")).toBe(false);
  });
});

describe("loadSpending", () => {
  it("returns totals only, as numbers", async () => {
    const s = student((name) =>
      name === "spending_by_category"
        ? { data: [{ month: "2026-11-01", category: "FOOD_AND_DRINK", spent_cents: "1800", transaction_count: 2 }], error: null }
        : { data: [{ month: "2026-11-01", income_cents: 48000, transaction_count: 1 }], error: null },
    );
    expect(await loadSpending(s)).toEqual({
      ok: true,
      value: {
        byCategory: [{ month: "2026-11-01", category: "FOOD_AND_DRINK", spentCents: 1800, transactionCount: 2 }],
        income: [{ month: "2026-11-01", incomeCents: 48000, transactionCount: 1 }],
      },
    });
    expect(s.supabase.rpc).toHaveBeenCalledWith("spending_by_category", { p_months: 3 });
  });
});

// Ben, Nov 15: the bank's description and the payment app tell a parent's
// Zelle from a cash-out (20261116000000). Shaped like the sandbox's rows.
describe("toStoredTransaction, money moved through apps", () => {
  it("keeps the bank's description, cut a little past its column's 200 characters", () => {
    const row = toStoredTransaction(txn("t1", { merchant_name: null, name: "ZELLE PAYMENT FROM DAVID ROSS CONF# R82LQ8" }));
    expect(row?.description).toBe("ZELLE PAYMENT FROM DAVID ROSS CONF# R82LQ8");
    expect(toStoredTransaction(txn("t2", { name: "d".repeat(250) }))?.description).toHaveLength(240);
    expect(toStoredTransaction(txn("t3", { name: "  " }))?.description).toBeNull();
  });

  it("marks the payment app from Plaid's counterparty first, then the names", () => {
    const byParty = txn("t1", { merchant_name: null, name: "ONLINE PMT 8812", counterparties: [{ name: "Venmo", type: "payment_app" }] });
    expect(toStoredTransaction(byParty)?.payment_app).toBe("venmo");
    expect(toStoredTransaction(txn("t2", { merchant_name: null, name: "ZELLE PAYMENT TO MAYA PATEL" }))?.payment_app).toBe("zelle");
    expect(toStoredTransaction(txn("t3", { merchant_name: "Cash App" }))?.payment_app).toBe("cash_app");
    expect(toStoredTransaction(txn("t4", { counterparties: [{ name: "Chipotle", type: "merchant" }] }))?.payment_app).toBeNull();
  });

  it("never keeps the counterparty list itself", () => {
    const row = toStoredTransaction(txn("t1", { counterparties: [{ name: "Venmo", type: "payment_app" }] }));
    expect(row).not.toHaveProperty("counterparties");
  });
});


describe("counterparty and coarse location projection", () => {
  it("keeps a clipped person or merchant name and only city and region", () => {
    const row = toStoredTransaction(txn("party", {
      counterparties: [{ type: "payment_app", name: "Zelle" }, { type: "individual", name: "  " + "😀".repeat(150) }],
      location: { city: "  " + "c".repeat(120), region: "r".repeat(60) },
    }));
    expect(Array.from(row!.counterparty_name!)).toHaveLength(140);
    expect(row?.location_city).toHaveLength(100);
    expect(row?.location_state).toHaveLength(50);
    expect(row).not.toHaveProperty("location");
    expect(toStoredTransaction(txn("empty", {
      counterparties: [{ type: "financial_institution", name: "Bank" }],
      location: { city: " ", region: null },
    }))).toMatchObject({ counterparty_name: null, location_city: null, location_state: null });
  });
});
