import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const auth = vi.hoisted(() => ({ authenticatedStudent: vi.fn() }));
vi.mock("@/lib/api/auth", () => auth);

const config = vi.hoisted(() => ({ plaidConfig: vi.fn() }));
vi.mock("@/lib/plaid/config", () => config);

const plaid = vi.hoisted(() => ({ getAccounts: vi.fn() }));
vi.mock("@/lib/plaid/client", async (importOriginal) => ({ ...(await importOriginal<object>()), ...plaid }));

const store = vi.hoisted(() => ({ readAccessTokens: vi.fn(), saveBalances: vi.fn(), markLinkStatus: vi.fn(), loadSafeToSpend: vi.fn() }));
vi.mock("@/lib/plaid/store", () => store);

const transactions = vi.hoisted(() => ({ syncStudentTransactions: vi.fn() }));
vi.mock("@/lib/plaid/transactions", () => transactions);

const liabilities = vi.hoisted(() => ({ fillCardDueDays: vi.fn() }));
vi.mock("@/lib/plaid/liabilities", () => liabilities);

import { POST as post } from "./route";

const BANK = "11111111-1111-4111-8111-111111111111";
const BANK_2 = "22222222-2222-4222-8222-222222222222";
const ITEM = { kind: "token", bankId: BANK, itemId: "item-1", institutionId: null, accessToken: "access-sandbox-1" };
const ITEM_2 = { kind: "token", bankId: BANK_2, itemId: "item-2", institutionId: "ins_2", accessToken: "access-sandbox-2" };
const TOKEN = { ok: true, value: [ITEM] };
// No body: every bank. { bankId }: that one.
const POST = (body?: object) =>
  post(new Request("http://localhost/api/v1/bank-link/refresh", body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { method: "POST" }));

beforeEach(() => {
  auth.authenticatedStudent.mockResolvedValue({ supabase: {}, studentId: "student-1", email: null });
  config.plaidConfig.mockReturnValue({ clientId: "c", secret: "s", baseUrl: "https://sandbox.plaid.com", environment: "sandbox" as const, tokenKey: Buffer.alloc(32) });
  store.readAccessTokens.mockResolvedValue(TOKEN);
  store.saveBalances.mockResolvedValue({ ok: true, value: true });
  store.markLinkStatus.mockResolvedValue({ ok: true, value: null });
  store.loadSafeToSpend.mockResolvedValue({ ok: true, value: { dailyCents: 633 } });
  plaid.getAccounts.mockResolvedValue({ ok: true, data: { accounts: [], item: { institution_name: "Chase", institution_id: "ins_3" } } });
  transactions.syncStudentTransactions.mockResolvedValue({ kind: "synced", saved: 0, removed: 0 });
  liabilities.fillCardDueDays.mockResolvedValue({ kind: "skipped", reason: "not_one_card" });
});

afterEach(() => {
  for (const group of [auth, config, plaid, store, transactions, liabilities]) for (const fn of Object.values(group)) fn.mockReset();
});

describe("POST /bank-link/refresh", () => {
  it("brings transactions up to date after the balances, and still answers when that fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    transactions.syncStudentTransactions.mockResolvedValue({ kind: "plaid", failure: { ok: false, kind: "network" } });
    const response = await POST();
    expect(response.status).toBe(200);
    expect(transactions.syncStudentTransactions).toHaveBeenCalledWith(expect.anything(), expect.anything(), { itemId: "item-1", accessToken: "access-sandbox-1" });
    expect(logged).toHaveBeenCalledWith(JSON.stringify({ event: "plaid_transactions_sync_failed", kind: "plaid" }));
  });

  it("logs the database's error code when the sync's save fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    transactions.syncStudentTransactions.mockResolvedValue({ kind: "database", code: "42501" });
    expect((await POST()).status).toBe(200);
    expect(logged).toHaveBeenCalledWith(JSON.stringify({ event: "plaid_transactions_sync_failed", kind: "database", code: "42501" }));
  });

  it("fills in the card's dates from the bank, and still answers when that fails, logging only the kind and code", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await POST()).status).toBe(200);
    expect(liabilities.fillCardDueDays).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      accessToken: "access-sandbox-1",
      institutionName: "Chase",
    });
    expect(logged).not.toHaveBeenCalled();

    liabilities.fillCardDueDays.mockResolvedValue({ kind: "plaid", code: "INTERNAL_SERVER_ERROR" });
    expect((await POST()).status).toBe(200);
    expect(logged).toHaveBeenCalledWith(JSON.stringify({ event: "plaid_card_dates_failed", kind: "plaid", code: "INTERNAL_SERVER_ERROR" }));
  });

  it("saves the balances read again and answers safe to spend", async () => {
    const response = await POST();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ dailyCents: 633 });
    expect(store.saveBalances).toHaveBeenCalledWith(expect.anything(), BANK, [], "ins_3");
  });

  it("marks the bank as needing a new sign-in when Plaid says so", async () => {
    plaid.getAccounts.mockResolvedValue({ ok: false, kind: "plaid", code: "ITEM_LOGIN_REQUIRED" });
    const response = await POST();
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("reconnect_needed");
    expect(store.markLinkStatus).toHaveBeenCalledWith(expect.anything(), BANK, "reconnect_needed");
    expect(store.saveBalances).not.toHaveBeenCalled();
  });

  it("saves that the link must be made again when the Item is gone at Plaid or the token cannot be opened", async () => {
    plaid.getAccounts.mockResolvedValue({ ok: false, kind: "plaid", code: "INVALID_ACCESS_TOKEN" });
    expect((await (await POST()).json()).error.code).toBe("relink_needed");
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [{ kind: "unreadable", bankId: BANK, itemId: "item-1", institutionId: null }] });
    expect((await (await POST()).json()).error.code).toBe("relink_needed");
    expect(store.markLinkStatus.mock.calls.map((call) => call[2])).toEqual(["relink_needed", "relink_needed"]);
    expect(store.saveBalances).not.toHaveBeenCalled();
  });

  it("saves that the link must be made again when its token is from the other Plaid environment", async () => {
    plaid.getAccounts.mockResolvedValue({ ok: false, kind: "wrong_environment" });
    expect((await (await POST()).json()).error.code).toBe("relink_needed");
    expect(store.markLinkStatus).toHaveBeenCalledWith(expect.anything(), BANK, "relink_needed");
  });

  it("keeps the old numbers when the bank is down", async () => {
    plaid.getAccounts.mockResolvedValue({ ok: false, kind: "plaid", code: "INSTITUTION_DOWN" });
    expect((await POST()).status).toBe(502);
    expect(store.saveBalances).not.toHaveBeenCalled();
  });

  it("clears only the observed update notice after a successful transaction sync", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    auth.authenticatedStudent.mockResolvedValue({ studentId: "student-1", email: null, supabase: { rpc } });
    store.loadSafeToSpend.mockResolvedValueOnce({ ok: true, value: { dailyCents: 633, banks: [{ id: BANK, bankUpdateAt: "2026-11-30T10:00:00Z" }] } });
    expect((await POST()).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("clear_bank_update_notice", { p_bank_id: BANK, p_seen_at: "2026-11-30T10:00:00Z" });
  });

  it("retains the update notice when transaction sync fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const rpc = vi.fn();
    auth.authenticatedStudent.mockResolvedValue({ studentId: "student-1", email: null, supabase: { rpc } });
    store.loadSafeToSpend.mockResolvedValue({ ok: true, value: { dailyCents: 633, banks: [{ id: BANK, bankUpdateAt: "2026-11-30T10:00:00Z" }] } });
    transactions.syncStudentTransactions.mockResolvedValue({ kind: "plaid", failure: { ok: false, kind: "network" } });
    expect((await POST()).status).toBe(200);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("answers 404 when there is no bank, or it was disconnected meanwhile", async () => {
    store.readAccessTokens.mockResolvedValueOnce({ ok: true, value: [] });
    expect((await POST()).status).toBe(404);
    store.saveBalances.mockResolvedValueOnce({ ok: true, value: false });
    expect((await POST()).status).toBe(404);
  });
  it("reads every bank, each into its own bank, and answers when one of them is down", async () => {
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [ITEM, ITEM_2] });
    plaid.getAccounts.mockImplementation(async (_config: unknown, token: string) =>
      token === "access-sandbox-2" ? { ok: false, kind: "plaid", code: "ITEM_LOGIN_REQUIRED" } : { ok: true, data: { accounts: [], item: { institution_name: "Chase" } } });
    const response = await POST();
    expect(response.status).toBe(200);
    expect(store.saveBalances).toHaveBeenCalledTimes(1);
    expect(store.saveBalances).toHaveBeenCalledWith(expect.anything(), BANK, [], null);
    expect(store.markLinkStatus).toHaveBeenCalledWith(expect.anything(), BANK_2, "reconnect_needed");
    expect(transactions.syncStudentTransactions).toHaveBeenCalledWith(expect.anything(), expect.anything(), { itemId: "item-1", accessToken: "access-sandbox-1" });
    expect(transactions.syncStudentTransactions).not.toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ itemId: "item-2" }));
  });

  it("answers 502 when no bank could be read and every one is down", async () => {
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [ITEM, ITEM_2] });
    plaid.getAccounts.mockResolvedValue({ ok: false, kind: "plaid", code: "INSTITUTION_DOWN" });
    expect((await POST()).status).toBe(502);
  });

  it("answers the trouble the student can act on when no bank could be read, whatever order the banks are in", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [ITEM, ITEM_2] });
    // The oldest bank is down for a moment; the second needs a new sign-in.
    plaid.getAccounts.mockImplementation(async (_config: unknown, token: string) =>
      token === "access-sandbox-1" ? { ok: false, kind: "network" } : { ok: false, kind: "plaid", code: "ITEM_LOGIN_REQUIRED" });
    let response = await POST();
    expect(store.markLinkStatus).toHaveBeenCalledWith(expect.anything(), BANK_2, "reconnect_needed");
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("reconnect_needed");
    // A bank that must be linked again comes before one that needs a sign-in.
    plaid.getAccounts.mockImplementation(async (_config: unknown, token: string) =>
      token === "access-sandbox-1" ? { ok: false, kind: "plaid", code: "ITEM_LOGIN_REQUIRED" } : { ok: false, kind: "plaid", code: "ITEM_NOT_FOUND" });
    response = await POST();
    expect((await response.json()).error.code).toBe("relink_needed");
  });

  it("answers 200 when one bank was read though another bank's save failed, and logs it", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [ITEM, ITEM_2] });
    store.saveBalances.mockImplementation(async (_student: unknown, bankId: string) =>
      bankId === BANK ? { ok: true, value: true } : { ok: false, error: { code: "57014", message: "timeout" } });
    expect((await POST()).status).toBe(200);
    expect(logged).toHaveBeenCalledWith(JSON.stringify({ event: "database_error", operation: "bank_balances_save", code: "57014" }));
  });

  it("answers 503 when no bank was read and a save failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    store.saveBalances.mockResolvedValue({ ok: false, error: { code: "57014", message: "timeout" } });
    expect((await POST()).status).toBe(503);
  });

  it("reads only the named bank, and answers 404 for a bank that is not the student's", async () => {
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [ITEM, ITEM_2] });
    expect((await POST({ bankId: BANK_2 })).status).toBe(200);
    expect(plaid.getAccounts).toHaveBeenCalledTimes(1);
    expect(plaid.getAccounts).toHaveBeenCalledWith(expect.anything(), "access-sandbox-2");
    expect((await POST({ bankId: "33333333-3333-4333-8333-333333333333" })).status).toBe(404);
    expect((await POST({ bankId: "nope" })).status).toBe(400);
  });
});
