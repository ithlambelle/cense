// Created with Claude Code (2026-12-23). Leaving a payment out and undoing
// it: only a payment and deposits the month's own list holds, and no bank id
// in or out.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const auth = vi.hoisted(() => ({ authenticatedStudent: vi.fn() }));
vi.mock("@/lib/api/auth", () => auth);
const config = vi.hoisted(() => ({ plaidConfig: vi.fn() }));
vi.mock("@/lib/plaid/config", () => config);
const store = vi.hoisted(() => ({ readSafeToSpend: vi.fn() }));
vi.mock("@/lib/plaid/store", () => store);
const corrections = vi.hoisted(() => ({ loadMonthSpending: vi.fn(), saveCorrection: vi.fn(), undoCorrection: vi.fn() }));
vi.mock("@/lib/plaid/corrections", () => corrections);

import { spendingSchema } from "@/lib/api/spending";

import { GET } from "../route";
import { DELETE, PUT } from "./route";

const STUDENT = { supabase: {}, studentId: "student-1", email: null };
const [DINNER, MAYA, REFUND, OTHER] = ["a", "b", "c", "d"].map((c) => c.repeat(64));
const MONTH = "2026-12-01";
const item = (key: string, amountCents: number) => ({ key, postedOn: "2026-12-10", name: "Lucia", amountCents, leftOutCents: 0, refundedCents: 0, corrected: false });
const spending = (over = {}) => ({
  ok: true,
  value: {
    month: MONTH, totalCents: 11_800, available: true, hasBills: false,
    counted: [item(DINNER, 12_000), item(REFUND, -200)], notCounted: [],
    moneyIn: [{ key: MAYA, postedOn: "2026-12-12", name: "Maya", amountCents: 5_000, likely: true }],
    ids: new Map([[DINNER, "bank-dinner"], [MAYA, "bank-maya"], [REFUND, "bank-refund"]]),
    ...over,
  },
});
const context = (key = DINNER, month = MONTH) => ({ params: Promise.resolve({ month, key }) });
const put = (body: unknown, key?: string, month?: string) => PUT(new Request("http://localhost/x", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), context(key, month));
const undo = (key?: string) => DELETE(new Request("http://localhost/x", { method: "DELETE" }), context(key));

beforeEach(() => {
  auth.authenticatedStudent.mockResolvedValue(STUDENT);
  config.plaidConfig.mockReturnValue({ environment: "sandbox" });
  store.readSafeToSpend.mockResolvedValue({ ok: true, value: { safeToSpend: { plan: { dailyCents: 2_100, rollover: { leftCents: 100, monthSpendingCents: 30_700, spentCents: 11_800 } } }, month: { month: MONTH } } });
  corrections.loadMonthSpending.mockResolvedValue(spending());
  corrections.saveCorrection.mockResolvedValue({ ok: true, value: "saved" });
  corrections.undoCorrection.mockResolvedValue({ ok: true, value: "saved" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const group of [auth, config, store, corrections]) for (const fn of Object.values(group)) fn.mockReset();
});

describe("GET /safe-to-spend/spending/{month}", () => {
  it("answers the list in the contract's shape, with no bank id, never cached", async () => {
    const response = await GET(new Request("http://localhost/x"), { params: Promise.resolve({ month: MONTH }) });
    const body = await response.json();
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(spendingSchema.parse(body)).toMatchObject({ dailyCents: 2_100, leftCents: 18_900 });
    expect(JSON.stringify(body)).not.toContain("bank-");
  });

  it("has no daily number for a month gone by", async () => {
    corrections.loadMonthSpending.mockResolvedValue(spending({ month: "2026-11-01" }));
    const response = await GET(new Request("http://localhost/x"), { params: Promise.resolve({ month: "2026-11-01" }) });
    expect((await response.json()).dailyCents).toBeNull();
  });
});

describe("PUT /safe-to-spend/spending/{month}/{key}", () => {
  it("leaves out an amount, or the deposits that paid it back, by the bank's ids only the server knows", async () => {
    expect((await put({ leftOutCents: 4_000 })).status).toBe(200);
    expect(corrections.saveCorrection).toHaveBeenLastCalledWith(STUDENT, "bank-dinner", { leftOutCents: 4_000 });
    expect((await put({ paidBackBy: [MAYA, MAYA] })).status).toBe(200);
    expect(corrections.saveCorrection).toHaveBeenLastCalledWith(STUDENT, "bank-dinner", { paidBackBy: ["bank-maya"], mostCents: 12_000 });
  });

  it("refuses what the list does not offer, and saves nothing", async () => {
    expect((await put({ leftOutCents: 100 }, OTHER)).status).toBe(404);
    expect((await put({ leftOutCents: 100 }, REFUND)).status).toBe(404);
    expect((await put({ leftOutCents: 100 }, MAYA)).status).toBe(404);
    expect((await put({ paidBackBy: [OTHER] })).status).toBe(404);
    expect((await put({ paidBackBy: [DINNER] })).status).toBe(404);
    expect((await put({ leftOutCents: 12_001 })).status).toBe(400);
    for (const body of [{}, { leftOutCents: 0 }, { leftOutCents: 1.5 }, { leftOutCents: -1 }, { paidBackBy: [] }, { leftOutCents: 1, paidBackBy: [MAYA] }, { paidBackBy: ["bank-maya"] }]) expect((await put(body)).status, JSON.stringify(body)).toBe(400);
    expect((await put({ leftOutCents: 1 }, "nope")).status).toBe(400);
    expect((await put({ leftOutCents: 1 }, DINNER, "2026-12-15")).status).toBe(400);
    expect(corrections.saveCorrection).not.toHaveBeenCalled();
  });

  it("a payment a refund already gave back leaves out only the rest", async () => {
    corrections.loadMonthSpending.mockResolvedValue(spending({ counted: [{ ...item(DINNER, 12_000), refundedCents: 9_000 }] }));
    expect((await put({ leftOutCents: 3_001 })).status).toBe(400);
    expect((await put({ paidBackBy: [MAYA] })).status).toBe(200);
    expect(corrections.saveCorrection).toHaveBeenLastCalledWith(STUDENT, "bank-dinner", { paidBackBy: ["bank-maya"], mostCents: 3_000 });
    corrections.loadMonthSpending.mockResolvedValue(spending({ counted: [{ ...item(DINNER, 12_000), refundedCents: 12_000 }] }));
    expect((await put({ leftOutCents: 1 })).status).toBe(400);
  });

  it("401 signed out, 503 before the migration, 404 when the payment went meanwhile", async () => {
    corrections.saveCorrection.mockResolvedValueOnce({ ok: true, value: "not_found" });
    expect((await put({ leftOutCents: 1 })).status).toBe(404);
    corrections.loadMonthSpending.mockResolvedValueOnce(spending({ available: false }));
    expect((await put({ leftOutCents: 1 })).status).toBe(503);
    auth.authenticatedStudent.mockResolvedValueOnce(null);
    expect((await put({ leftOutCents: 1 })).status).toBe(401);
  });
});

describe("DELETE /safe-to-spend/spending/{month}/{key}", () => {
  it("undoes one payment, and answers the list again", async () => {
    const response = await undo();
    expect(response.status).toBe(200);
    expect(corrections.undoCorrection).toHaveBeenCalledWith(STUDENT, "bank-dinner");
    expect((await undo(OTHER)).status).toBe(404);
  });
});
