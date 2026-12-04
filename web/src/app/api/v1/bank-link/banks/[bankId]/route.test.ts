// Created with Claude Code (2026-12-04).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const auth = vi.hoisted(() => ({ authenticatedStudent: vi.fn() }));
vi.mock("@/lib/api/auth", () => auth);

const config = vi.hoisted(() => ({ plaidConfig: vi.fn() }));
vi.mock("@/lib/plaid/config", () => config);

const unlink = vi.hoisted(() => ({ removeBankLinksForStudent: vi.fn() }));
vi.mock("@/lib/plaid/unlink", () => unlink);

import { DELETE } from "./route";

const BANK = "11111111-1111-4111-8111-111111111111";
const CONFIG = { clientId: "c", secret: "s", baseUrl: "https://sandbox.plaid.com", environment: "sandbox" as const, tokenKey: Buffer.alloc(32) };
const STUDENT = { supabase: {}, studentId: "student-1", email: null };
const remove = (bankId: string) => DELETE(new Request(`http://localhost/api/v1/bank-link/banks/${bankId}`, { method: "DELETE" }), { params: Promise.resolve({ bankId }) });

beforeEach(() => {
  auth.authenticatedStudent.mockResolvedValue(STUDENT);
  config.plaidConfig.mockReturnValue(CONFIG);
  unlink.removeBankLinksForStudent.mockResolvedValue({ kind: "removed" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const group of [auth, config, unlink]) for (const fn of Object.values(group)) fn.mockReset();
});

describe("DELETE /bank-link/banks/{bankId}", () => {
  it("disconnects only the named bank", async () => {
    const response = await remove(BANK);
    expect(response.status).toBe(204);
    expect(unlink.removeBankLinksForStudent).toHaveBeenCalledWith(STUDENT, CONFIG, BANK);
  });

  it("answers 404 for a bank that is not the student's, and 429 when removals are already waiting", async () => {
    unlink.removeBankLinksForStudent.mockResolvedValueOnce({ kind: "none" });
    expect((await remove(BANK)).status).toBe(404);
    unlink.removeBankLinksForStudent.mockResolvedValueOnce({ kind: "queue_full" });
    expect((await (await remove(BANK)).json()).error.code).toBe("disconnect_limit");
  });

  it("refuses a bank id that is not one, a signed-out caller, and no Plaid settings, before anything is removed", async () => {
    expect((await remove("item-1")).status).toBe(400);
    auth.authenticatedStudent.mockResolvedValueOnce(null);
    expect((await remove(BANK)).status).toBe(401);
    config.plaidConfig.mockReturnValueOnce(null);
    expect((await remove(BANK)).status).toBe(503);
    expect(unlink.removeBankLinksForStudent).not.toHaveBeenCalled();
  });
});
