// Created with Claude Code (2026-12-04). The student's own transactions behind
// one line of This month (US-14): who may read them, and which line and month.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const auth = vi.hoisted(() => ({ authenticatedStudent: vi.fn() }));
vi.mock("@/lib/api/auth", () => auth);

const config = vi.hoisted(() => ({ plaidConfig: vi.fn() }));
vi.mock("@/lib/plaid/config", () => config);

const plaidStore = vi.hoisted(() => ({ linkStatus: vi.fn() }));
vi.mock("@/lib/plaid/store", () => plaidStore);

const store = vi.hoisted(() => ({ loadLineTransactions: vi.fn() }));
vi.mock("@/lib/budget/store", () => store);

import { GET } from "./route";

const STUDENT = { supabase: {}, studentId: "student-1", email: null };
const LIST = { line: "groceries", month: "2026-11-01", totalCents: 5500, transactions: [{ postedOn: "2026-11-04", name: "Trader Joe's", amountCents: 5500 }] };
const params = (line: string, month: string) => ({ params: Promise.resolve({ line, month }) });
const get = () => new Request("http://test");

beforeEach(() => {
  auth.authenticatedStudent.mockResolvedValue(STUDENT);
  config.plaidConfig.mockReturnValue({ clientId: "c", secret: "s", baseUrl: "https://sandbox.plaid.com", environment: "sandbox" as const, tokenKey: Buffer.alloc(32) });
  plaidStore.linkStatus.mockResolvedValue({ ok: true, value: "active" });
  store.loadLineTransactions.mockResolvedValue({ ok: true, value: LIST });
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const group of [auth, config, plaidStore, store]) for (const fn of Object.values(group)) fn.mockReset();
});

describe("GET /budget/lines/{line}/transactions/{month}", () => {
  it("answers the student's own rows for the line and month, never cached", async () => {
    const response = await GET(get(), params("groceries", "2026-11-01"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual(LIST);
    expect(store.loadLineTransactions).toHaveBeenCalledWith(STUDENT, "2026-11-01", "groceries");
  });

  it("answers 401 signed out, and reads nothing", async () => {
    auth.authenticatedStudent.mockResolvedValue(null);
    const response = await GET(get(), params("income", "2026-11-01"));
    expect(response.status).toBe(401);
    expect(store.loadLineTransactions).not.toHaveBeenCalled();
  });

  it("refuses an unknown line, saving, and a month that is not a first day", async () => {
    for (const [line, month] of [["rent", "2026-11-01"], ["saving", "2026-11-01"], ["income", "2026-11-15"], ["income", "2026-13-01"], ["income", "november"]]) {
      const response = await GET(get(), params(line, month));
      expect(response.status).toBe(400);
    }
    expect(store.loadLineTransactions).not.toHaveBeenCalled();
  });

  it("answers 404 not_linked without a bank", async () => {
    plaidStore.linkStatus.mockResolvedValue({ ok: true, value: null });
    const response = await GET(get(), params("income", "2026-11-01"));
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("not_linked");
    expect(store.loadLineTransactions).not.toHaveBeenCalled();
  });

  it("answers 503 when the database cannot be read, such as before the migration is pasted", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    store.loadLineTransactions.mockResolvedValue({ ok: false, error: { code: "PGRST202", message: "not found" } });
    const response = await GET(get(), params("income", "2026-11-01"));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("data_unavailable");
  });

  it("answers 503 safe_to_spend_unavailable when safe to spend is off", async () => {
    config.plaidConfig.mockReturnValue(null);
    const response = await GET(get(), params("income", "2026-11-01"));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("safe_to_spend_unavailable");
  });
});
