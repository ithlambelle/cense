// Created with Claude Code (2026-12-04).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const auth = vi.hoisted(() => ({ authenticatedStudent: vi.fn() }));
vi.mock("@/lib/api/auth", () => auth);

const config = vi.hoisted(() => ({ plaidConfig: vi.fn() }));
vi.mock("@/lib/plaid/config", () => config);

const store = vi.hoisted(() => ({ setAccountCounted: vi.fn(), loadSafeToSpend: vi.fn() }));
vi.mock("@/lib/plaid/store", () => store);

import { PUT } from "./route";

const STUDENT = { supabase: {}, studentId: "student-1", email: null };
const put = (body: unknown) => PUT(new Request("http://localhost/api/v1/safe-to-spend/accounts", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));

beforeEach(() => {
  auth.authenticatedStudent.mockResolvedValue(STUDENT);
  config.plaidConfig.mockReturnValue({ environment: "sandbox" });
  store.setAccountCounted.mockResolvedValue({ ok: true, value: true });
  store.loadSafeToSpend.mockResolvedValue({ ok: true, value: { dailyCents: 500 } });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const group of [auth, config, store]) for (const fn of Object.values(group)) fn.mockReset();
});

describe("PUT /safe-to-spend/accounts", () => {
  it("saves the student's choice for the account and answers safe to spend with it", async () => {
    const response = await put({ accountId: "acc-savings", counted: false });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ dailyCents: 500 });
    expect(store.setAccountCounted).toHaveBeenCalledWith(STUDENT, "acc-savings", false);
  });

  it("answers 404 for an account that is not theirs, or a card", async () => {
    store.setAccountCounted.mockResolvedValue({ ok: true, value: false });
    const response = await put({ accountId: "acc-card", counted: true });
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("not_found");
  });

  it("refuses anything but an account id and a yes or no", async () => {
    for (const body of [{}, { accountId: "", counted: true }, { accountId: "a", counted: "yes" }, { accountId: "a", counted: true, extra: 1 }, { accountId: "a".repeat(201), counted: true }]) {
      expect((await put(body)).status).toBe(400);
    }
    expect(store.setAccountCounted).not.toHaveBeenCalled();
  });

  it("answers 503 when the database fails, and 401 signed out", async () => {
    store.setAccountCounted.mockResolvedValueOnce({ ok: false, error: { code: "08006", message: "down" } });
    expect((await put({ accountId: "a", counted: true })).status).toBe(503);
    auth.authenticatedStudent.mockResolvedValueOnce(null);
    expect((await put({ accountId: "a", counted: true })).status).toBe(401);
  });
});
