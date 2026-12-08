import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const auth = vi.hoisted(() => ({ authenticatedStudent: vi.fn() }));
vi.mock("@/lib/api/auth", () => auth);

const config = vi.hoisted(() => ({ plaidConfig: vi.fn() }));
vi.mock("@/lib/plaid/config", () => config);

const plaid = vi.hoisted(() => ({ exchangePublicToken: vi.fn(), getAccounts: vi.fn(), getItem: vi.fn(), removeItem: vi.fn() }));
vi.mock("@/lib/plaid/client", async (importOriginal) => ({ ...(await importOriginal<object>()), ...plaid }));

const store = vi.hoisted(() => ({
  readAccessTokens: vi.fn(),
  saveBankLink: vi.fn(),
  saveBalances: vi.fn(),
  deleteBankLink: vi.fn(),
  disconnectBankLink: vi.fn(),
  loadSafeToSpend: vi.fn(),
}));
vi.mock("@/lib/plaid/store", () => store);

const transactions = vi.hoisted(() => ({ syncStudentTransactions: vi.fn() }));
vi.mock("@/lib/plaid/transactions", () => transactions);

import { DELETE, POST } from "./route";

const BANK = "11111111-1111-4111-8111-111111111111";
const LINKED = { kind: "token", bankId: "22222222-2222-4222-8222-222222222222", itemId: "item-old", institutionId: "ins_1", accessToken: "access-old" };
const CONFIG = { clientId: "c", secret: "s", baseUrl: "https://sandbox.plaid.com", environment: "sandbox" as const, tokenKey: Buffer.alloc(32) };
const SAFE_TO_SPEND = { institutionName: "First Platypus Bank", dailyCents: 633 };
const ACCOUNTS = {
  ok: true,
  data: {
    accounts: [{ account_id: "a", balances: { available: 100, current: 110, iso_currency_code: "USD" }, mask: "0000", name: "Plaid Checking", type: "depository", subtype: "checking" }],
    item: { institution_name: "First Platypus Bank" },
  },
};

const post = (body: unknown) => POST(new Request("http://test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

beforeEach(() => {
  auth.authenticatedStudent.mockResolvedValue({ supabase: {}, studentId: "student-1", email: null });
  config.plaidConfig.mockReturnValue(CONFIG);
  store.readAccessTokens.mockResolvedValue({ ok: true, value: [] });
  plaid.exchangePublicToken.mockResolvedValue({ ok: true, data: { access_token: "access-sandbox-new", item_id: "item-new" } });
  plaid.getAccounts.mockResolvedValue(ACCOUNTS);
  // As ACCOUNTS: Plaid names no institution.
  plaid.getItem.mockResolvedValue({ ok: true, data: { item: { institution_id: null } } });
  plaid.removeItem.mockResolvedValue({ ok: true, data: {} });
  store.saveBankLink.mockResolvedValue({ ok: true, value: { kind: "saved", bankId: BANK } });
  store.saveBalances.mockResolvedValue({ ok: true, value: true });
  store.loadSafeToSpend.mockResolvedValue({ ok: true, value: SAFE_TO_SPEND });
  transactions.syncStudentTransactions.mockResolvedValue({ kind: "synced", saved: 0, removed: 0 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const group of [auth, config, plaid, store, transactions]) for (const fn of Object.values(group)) fn.mockReset();
});

describe("POST /bank-link", () => {
  it("exchanges on the server, saves the sealed link and the balances, and never answers with the token", async () => {
    const response = await post({ publicToken: "public-sandbox-good" });
    expect(response.status).toBe(201);
    const text = await response.text();
    expect(text).not.toContain("access-sandbox-new");
    expect(JSON.parse(text)).toEqual(SAFE_TO_SPEND);
    expect(store.saveBankLink).toHaveBeenCalledWith(expect.anything(), CONFIG, {
      itemId: "item-new",
      accessToken: "access-sandbox-new",
      institutionName: "First Platypus Bank",
      institutionId: null,
    });
    expect(store.saveBalances).toHaveBeenCalledWith(expect.anything(), BANK, [
      { name: "Plaid Checking", mask: "0000", kind: "cash", balanceCents: 10_000, accountId: "a", subtype: "checking" },
    ]);
    // Transactions are pulled right after linking, for Your money's This month.
    expect(transactions.syncStudentTransactions).toHaveBeenCalledWith(expect.anything(), CONFIG, { itemId: "item-new", accessToken: "access-sandbox-new" });
  });

  it("keeps the link when the first transactions sync fails", async () => {
    transactions.syncStudentTransactions.mockResolvedValue({ kind: "plaid", failure: { ok: false, kind: "plaid", code: "PRODUCT_NOT_READY" } });
    const response = await post({ publicToken: "public-sandbox-good" });
    expect(response.status).toBe(201);
    expect(console.error).toHaveBeenCalledWith(JSON.stringify({ event: "plaid_transactions_sync_failed", kind: "plaid" }));
  });

  it("logs the database's error code when the first sync's save fails", async () => {
    transactions.syncStudentTransactions.mockResolvedValue({ kind: "database", code: "42501" });
    expect((await post({ publicToken: "public-sandbox-good" })).status).toBe(201);
    expect(console.error).toHaveBeenCalledWith(JSON.stringify({ event: "plaid_transactions_sync_failed", kind: "database", code: "42501" }));
  });

  it("needs a session, then Plaid settings, then a public token", async () => {
    auth.authenticatedStudent.mockResolvedValueOnce(null);
    expect((await post({ publicToken: "x" })).status).toBe(401);
    config.plaidConfig.mockReturnValueOnce(null);
    expect((await post({ publicToken: "x" })).status).toBe(503);
    for (const body of [{}, { publicToken: "" }, { publicToken: "x", extra: 1 }, "x"]) expect((await post(body)).status).toBe(400);
    expect(plaid.exchangePublicToken).not.toHaveBeenCalled();
  });

  it("links a second, different bank (Dec 4: several banks)", async () => {
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [LINKED] });
    plaid.getAccounts.mockResolvedValue({ ...ACCOUNTS, data: { ...ACCOUNTS.data, item: { institution_name: "Second Otter", institution_id: "ins_2" } } });
    const response = await post({ publicToken: "public-sandbox-good", institutionId: "ins_2" });
    expect(response.status).toBe(201);
    expect(store.saveBankLink.mock.calls[0][2]).toMatchObject({ itemId: "item-new", institutionName: "Second Otter", institutionId: "ins_2" });
    expect(plaid.removeItem).not.toHaveBeenCalled();
  });

  it("refuses the same bank again before Plaid makes another Item", async () => {
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [LINKED] });
    const response = await post({ publicToken: "public-sandbox-good", institutionId: "ins_1" });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatchObject({ code: "already_linked", message: "That bank is already connected." });
    expect(plaid.exchangePublicToken).not.toHaveBeenCalled();
  });

  it("reads a bank linked before Dec 4 (no institution id yet) first, so the same bank is refused before a slot or an exchange", async () => {
    const legacy = { ...LINKED, institutionId: null };
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [legacy] });
    plaid.getAccounts.mockResolvedValue({ ok: true, data: { ...ACCOUNTS.data, item: { institution_name: "First Platypus Bank", institution_id: "ins_1" } } });
    const response = await post({ publicToken: "public-sandbox-good", institutionId: "ins_1" });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatchObject({ code: "already_linked" });
    // its institution is saved with its balances, so the database's own check covers it from now on
    expect(store.saveBalances).toHaveBeenCalledWith(expect.anything(), legacy.bankId, expect.any(Array), "ins_1");
    expect(plaid.exchangePublicToken).not.toHaveBeenCalled();
    expect(store.saveBankLink).not.toHaveBeenCalled();
  });

  it("catches the same bank after the exchange too when Link gave no institution, for a bank linked before Dec 4", async () => {
    const legacy = { ...LINKED, institutionId: null };
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [legacy] });
    plaid.getAccounts.mockResolvedValue({ ok: true, data: { ...ACCOUNTS.data, item: { institution_name: "First Platypus Bank", institution_id: "ins_1" } } });
    const response = await post({ publicToken: "public-sandbox-good" });
    expect(response.status).toBe(409);
    expect(plaid.removeItem).toHaveBeenCalledWith(CONFIG, "access-sandbox-new");
    expect(store.saveBankLink).not.toHaveBeenCalled();
  });

  it("removes the new Item when Plaid says it is a bank already linked, though Link said otherwise", async () => {
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [LINKED] });
    plaid.getAccounts.mockResolvedValue({ ...ACCOUNTS, data: { ...ACCOUNTS.data, item: { institution_name: "First Platypus Bank", institution_id: "ins_1" } } });
    const response = await post({ publicToken: "public-sandbox-good" });
    expect(response.status).toBe(409);
    expect(plaid.removeItem).toHaveBeenCalledWith(CONFIG, "access-sandbox-new");
    expect(store.saveBankLink).not.toHaveBeenCalled();
  });

  it("refuses an 11th bank before Plaid makes another Item, and removes one the database refuses as the 11th", async () => {
    store.readAccessTokens.mockResolvedValue({ ok: true, value: Array.from({ length: 10 }, (_, i) => ({ ...LINKED, institutionId: `ins_${i}` })) });
    expect((await (await post({ publicToken: "public-sandbox-good" })).json()).error.code).toBe("bank_limit");
    expect(plaid.exchangePublicToken).not.toHaveBeenCalled();
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [] });
    store.saveBankLink.mockResolvedValue({ ok: true, value: { kind: "too_many" } });
    expect((await (await post({ publicToken: "public-sandbox-good" })).json()).error.code).toBe("bank_limit");
    expect(plaid.removeItem).toHaveBeenCalledWith(CONFIG, "access-sandbox-new");
  });

  it("says an expired public token expired", async () => {
    plaid.exchangePublicToken.mockResolvedValue({ ok: false, kind: "plaid", code: "INVALID_PUBLIC_TOKEN" });
    const response = await post({ publicToken: "public-sandbox-old" });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatchObject({ code: "link_expired", message: "That connection expired. Please connect again." });
  });

  it("removes the new Item at Plaid when a second Link won the race", async () => {
    store.saveBankLink.mockResolvedValue({ ok: true, value: { kind: "conflict" } });
    expect((await post({ publicToken: "public-sandbox-good" })).status).toBe(409);
    expect(plaid.removeItem).toHaveBeenCalledWith(CONFIG, "access-sandbox-new");
    expect(store.saveBalances).not.toHaveBeenCalled();
  });

  it("removes the new Item at Plaid when the link cannot be saved", async () => {
    store.saveBankLink.mockResolvedValue({ ok: false, error: { code: "08006", message: "down" } });
    expect((await post({ publicToken: "public-sandbox-good" })).status).toBe(503);
    expect(plaid.removeItem).toHaveBeenCalledWith(CONFIG, "access-sandbox-new");
  });

  it("keeps the link when the first balance read fails, under a plain bank name", async () => {
    plaid.getAccounts.mockResolvedValue({ ok: false, kind: "plaid", code: "PRODUCT_NOT_READY" });
    expect((await post({ publicToken: "public-sandbox-good" })).status).toBe(201);
    expect(store.saveBankLink.mock.calls[0][2].institutionName).toBe("Your bank");
    expect(store.saveBalances).not.toHaveBeenCalled();
  });
});

describe("POST /bank-link: a bank linked before Dec 4 (no institution id) is never linked twice", () => {
  const legacy = { ...LINKED, institutionId: null };
  const LEGACY_ITEM = { ok: true, data: { item: { institution_id: "ins_1", institution_name: "First Platypus Bank" } } };
  const NEW_ACCOUNTS = { ok: true, data: { ...ACCOUNTS.data, item: { institution_name: "Second Otter", institution_id: "ins_2" } } };
  // The old Item's read fails as given; the new Item's reads fine.
  const legacyRead = (failure: object) =>
    plaid.getAccounts.mockImplementation(async (_config: unknown, token: string) => (token === "access-old" ? failure : NEW_ACCOUNTS));

  beforeEach(() => store.readAccessTokens.mockResolvedValue({ ok: true, value: [legacy] }));

  it("names the old bank with /item/get when it needs a new sign-in, and refuses the same bank before the exchange", async () => {
    legacyRead({ ok: false, kind: "plaid", code: "ITEM_LOGIN_REQUIRED" });
    plaid.getItem.mockResolvedValue(LEGACY_ITEM);
    const response = await post({ publicToken: "public-sandbox-good", institutionId: "ins_1" });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("already_linked");
    expect(plaid.getItem).toHaveBeenCalledWith(CONFIG, "access-old");
    expect(plaid.exchangePublicToken).not.toHaveBeenCalled();
  });

  it("still links a different bank while the old one needs a new sign-in", async () => {
    legacyRead({ ok: false, kind: "plaid", code: "ITEM_LOGIN_REQUIRED" });
    plaid.getItem.mockResolvedValue(LEGACY_ITEM);
    const response = await post({ publicToken: "public-sandbox-good", institutionId: "ins_2" });
    expect(response.status).toBe(201);
    expect(store.saveBankLink.mock.calls[0][2]).toMatchObject({ institutionId: "ins_2" });
  });

  it("refuses with a retryable 502 before the exchange when Plaid cannot name the old bank for a moment", async () => {
    legacyRead({ ok: false, kind: "network" });
    plaid.getItem.mockResolvedValue({ ok: false, kind: "network" });
    const response = await post({ publicToken: "public-sandbox-good", institutionId: "ins_1" });
    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe("bank_unavailable");
    expect(plaid.exchangePublicToken).not.toHaveBeenCalled();
    expect(store.saveBankLink).not.toHaveBeenCalled();
  });

  it("refuses with relink_needed when the old bank's token cannot be opened, or its Item is gone", async () => {
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [{ kind: "unreadable", bankId: LINKED.bankId, itemId: "item-old", institutionId: null }] });
    let response = await post({ publicToken: "public-sandbox-good", institutionId: "ins_1" });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("relink_needed");
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [legacy] });
    legacyRead({ ok: false, kind: "plaid", code: "ITEM_NOT_FOUND" });
    plaid.getItem.mockResolvedValue({ ok: false, kind: "plaid", code: "ITEM_NOT_FOUND" });
    response = await post({ publicToken: "public-sandbox-good", institutionId: "ins_1" });
    expect((await response.json()).error.code).toBe("relink_needed");
    expect(plaid.exchangePublicToken).not.toHaveBeenCalled();
  });
});

describe("POST /bank-link: a new bank Plaid cannot name", () => {
  it("names it with /item/get when the first read fails", async () => {
    plaid.getAccounts.mockResolvedValue({ ok: false, kind: "network" });
    plaid.getItem.mockResolvedValue({ ok: true, data: { item: { institution_id: "ins_2", institution_name: "Second Otter" } } });
    expect((await post({ publicToken: "public-sandbox-good" })).status).toBe(201);
    expect(store.saveBankLink.mock.calls[0][2]).toMatchObject({ institutionName: "Second Otter", institutionId: "ins_2" });
  });

  it("is removed at Plaid, never saved, when another bank is linked (it may be the same one), and the answer is retryable", async () => {
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [LINKED] });
    plaid.getAccounts.mockResolvedValue({ ok: false, kind: "network" });
    plaid.getItem.mockResolvedValue({ ok: false, kind: "network" });
    const response = await post({ publicToken: "public-sandbox-maybe-same" });
    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe("bank_unavailable");
    expect(plaid.removeItem).toHaveBeenCalledWith(CONFIG, "access-sandbox-new");
    expect(store.saveBankLink).not.toHaveBeenCalled();
  });
});

describe("POST /bank-link: the institution id saved is only ever Plaid's", () => {
  // Mabelle's reproduction (#190 review, Dec 4): the first link, both of
  // Plaid's naming reads fail, and the browser sends an id that is not this
  // bank's. Saving that id would keep it for good, since a refresh fills only
  // an empty id, and the same-bank check would compare against the wrong bank.
  it("saves the first bank with no id when Plaid cannot name it, whatever id Link sent", async () => {
    plaid.getAccounts.mockResolvedValue({ ok: false, kind: "network" });
    plaid.getItem.mockResolvedValue({ ok: false, kind: "network" });
    const response = await post({ publicToken: "public-sandbox-good", institutionId: "ins_wrong" });
    expect(response.status).toBe(201);
    expect(store.saveBankLink.mock.calls[0][2]).toMatchObject({ itemId: "item-new", institutionName: "Your bank", institutionId: null });
  });

  it("saves Plaid's id, not Link's, when the two differ", async () => {
    plaid.getAccounts.mockResolvedValue({ ...ACCOUNTS, data: { ...ACCOUNTS.data, item: { institution_name: "Second Otter", institution_id: "ins_2" } } });
    expect((await post({ publicToken: "public-sandbox-good", institutionId: "ins_wrong" })).status).toBe(201);
    expect(store.saveBankLink.mock.calls[0][2]).toMatchObject({ institutionId: "ins_2" });
  });

  it("never saves Link's id beside another bank when Plaid cannot name the new one: the Item is removed and the answer is retryable", async () => {
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [LINKED] });
    plaid.getAccounts.mockResolvedValue({ ok: false, kind: "network" });
    plaid.getItem.mockResolvedValue({ ok: false, kind: "network" });
    const response = await post({ publicToken: "public-sandbox-good", institutionId: "ins_2" });
    expect(response.status).toBe(502);
    expect(plaid.removeItem).toHaveBeenCalledWith(CONFIG, "access-sandbox-new");
    expect(store.saveBankLink).not.toHaveBeenCalled();
  });
});

describe("POST /bank-link: after the bank is saved", () => {
  it("a failed first balance save still answers 201 and pulls transactions: the bank is linked, and the next refresh writes the balances", async () => {
    store.saveBalances.mockResolvedValue({ ok: false, error: { code: "57014", message: "statement timeout" } });
    const response = await post({ publicToken: "public-sandbox-good" });
    expect(response.status).toBe(201);
    expect(transactions.syncStudentTransactions).toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("bank_balances_save"));
  });
});

describe("POST /bank-link: bad bodies", () => {
  it.each([
    ["no body", undefined],
    ["null", null],
    ["an array", []],
    ["publicToken a number", { publicToken: 42 }],
    ["publicToken empty", { publicToken: "" }],
    ["publicToken 301 characters", { publicToken: "x".repeat(301) }],
    ["institutionId 101 characters", { publicToken: "p", institutionId: "i".repeat(101) }],
    ["institutionId empty", { publicToken: "p", institutionId: "" }],
    ["institutionId an object", { publicToken: "p", institutionId: { $ne: null } }],
    ["an extra key", { publicToken: "p", itemId: "item-other-student" }],
  ])("answers 400 before Plaid: %s", async (_label, body) => {
    const response = body === undefined ? await POST(new Request("http://test", { method: "POST" })) : await post(body);
    expect(response.status).toBe(400);
    expect(store.readAccessTokens).not.toHaveBeenCalled();
    expect(plaid.exchangePublicToken).not.toHaveBeenCalled();
  });
});

describe("DELETE /bank-link", () => {
  const ITEM = { kind: "token", itemId: "item-1", accessToken: "access-sandbox-1" };
  beforeEach(() => {
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [ITEM] });
    store.disconnectBankLink.mockResolvedValue({ ok: true, value: true });
    store.deleteBankLink.mockResolvedValue({ ok: true, value: true });
  });

  it("removes the Item at Plaid, then deletes everything, queueing nothing", async () => {
    const response = await DELETE();
    expect(response.status).toBe(204);
    expect(plaid.removeItem).toHaveBeenCalledWith(CONFIG, "access-sandbox-1");
    expect(plaid.removeItem.mock.invocationCallOrder[0]).toBeLessThan(store.disconnectBankLink.mock.invocationCallOrder[0]);
    expect(store.disconnectBankLink).toHaveBeenCalledWith(expect.anything(), ["item-1"]);
  });

  // Figma E3 (Ben, Nov 18): deletion is never blocked by Plaid.
  it("Plaid down: answers 204, deletes our copy and queues the Item for the daily cleanup", async () => {
    plaid.removeItem.mockResolvedValue({ ok: false, kind: "network" });
    const response = await DELETE();
    expect(response.status).toBe(204);
    expect(store.disconnectBankLink).toHaveBeenCalledWith(expect.anything(), []);
    expect(store.deleteBankLink).not.toHaveBeenCalled();
  });

  it("still deletes, without queueing, when Plaid says the Item is already gone", async () => {
    plaid.removeItem.mockResolvedValue({ ok: false, kind: "plaid", code: "ITEM_NOT_FOUND" });
    expect((await DELETE()).status).toBe(204);
    expect(store.disconnectBankLink).toHaveBeenCalledWith(expect.anything(), ["item-1"]);
  });

  it("deletes the local copy of a token that cannot be opened, without queueing it", async () => {
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [{ kind: "unreadable", itemId: "item-1" }] });
    expect((await DELETE()).status).toBe(204);
    expect(plaid.removeItem).not.toHaveBeenCalled();
    expect(store.disconnectBankLink).toHaveBeenCalledWith(expect.anything(), ["item-1"]);
  });

  it("mixed: queues only the Item Plaid could not remove", async () => {
    store.readAccessTokens.mockResolvedValue({
      ok: true,
      value: [ITEM, { kind: "token", itemId: "item-2", accessToken: "access-sandbox-2" }, { kind: "token", itemId: "item-3", accessToken: "access-sandbox-3" }],
    });
    plaid.removeItem.mockImplementation(async (_config: unknown, accessToken: string) =>
      accessToken === "access-sandbox-2" ? { ok: false, kind: "network" } : accessToken === "access-sandbox-3" ? { ok: false, kind: "plaid", code: "INVALID_ACCESS_TOKEN" } : { ok: true, data: {} },
    );
    expect((await DELETE()).status).toBe(204);
    expect(store.disconnectBankLink).toHaveBeenCalledWith(expect.anything(), ["item-1", "item-3"]);
  });

  it("before the migration (no disconnect_bank_link), Plaid down still changes nothing and answers 502", async () => {
    store.disconnectBankLink.mockResolvedValue({ ok: false, error: { code: "PGRST202", message: "no such function" } });
    plaid.removeItem.mockResolvedValue({ ok: false, kind: "network" });
    const response = await DELETE();
    expect(response.status).toBe(502);
    expect((await response.json()).error.message).toContain("Nothing changed");
    expect(store.deleteBankLink).not.toHaveBeenCalled();
  });

  it("before the migration, a removed Item is deleted with delete_bank_link as before", async () => {
    store.disconnectBankLink.mockResolvedValue({ ok: false, error: { code: "42883", message: "function does not exist" } });
    expect((await DELETE()).status).toBe(204);
    expect(store.deleteBankLink).toHaveBeenCalled();
  });

  it("answers 429 with nothing changed when 3 Items already wait for removal at Plaid", async () => {
    plaid.removeItem.mockResolvedValue({ ok: false, kind: "network" });
    store.disconnectBankLink.mockResolvedValue({ ok: false, error: { code: "54000", message: "too many bank removals waiting" } });
    const response = await DELETE();
    expect(response.status).toBe(429);
    const body = await response.json();
    expect(body.error.code).toBe("disconnect_limit");
    expect(body.error.message).toContain("Nothing changed");
    expect(store.deleteBankLink).not.toHaveBeenCalled();
  });

  it("answers 503 when the delete fails in the database", async () => {
    store.disconnectBankLink.mockResolvedValue({ ok: false, error: { code: "08006", message: "down" } });
    expect((await DELETE()).status).toBe(503);
  });

  it("answers 404 with no bank, and 401 signed out", async () => {
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [] });
    expect((await DELETE()).status).toBe(404);
    auth.authenticatedStudent.mockResolvedValueOnce(null);
    expect((await DELETE()).status).toBe(401);
  });
});

// Created with Claude Code (2026-11-25). The production pilot
// (lib/plaid/pilot.ts runs for real against these database answers).
describe("POST /bank-link in production", () => {
  const PRODUCTION = { ...CONFIG, baseUrl: "https://production.plaid.com", environment: "production" as const };
  const rpc = vi.fn();
  const pilot = (answers: { access?: string; claim?: boolean; slot?: string }) =>
    rpc.mockImplementation(async (name: string) => {
      if (name === "plaid_pilot_access") return { data: answers.access ?? "open", error: null };
      if (name === "claim_plaid_bank_slot") return { data: answers.slot ?? (answers.claim === false ? "full" : "claimed"), error: null };
      return { data: null, error: { message: `unexpected ${name}` } };
    });

  beforeEach(() => {
    config.plaidConfig.mockReturnValue(PRODUCTION);
    auth.authenticatedStudent.mockResolvedValue({ supabase: { rpc }, studentId: "student-1", email: null });
  });
  afterEach(() => rpc.mockReset());

  it("links a pilot student's bank after taking a slot, before the exchange", async () => {
    pilot({ access: "open", claim: true });
    const response = await post({ publicToken: "public-production-1" });
    expect(response.status).toBe(201);
    expect(rpc).toHaveBeenCalledWith("claim_plaid_bank_slot", { p_institution_id: null });
    expect(rpc.mock.invocationCallOrder[1]).toBeLessThan(plaid.exchangePublicToken.mock.invocationCallOrder[0]);
    expect(plaid.exchangePublicToken).toHaveBeenCalledWith(PRODUCTION, "public-production-1");
  });

  it("refuses a student outside the pilot without taking a slot or calling Plaid", async () => {
    pilot({ access: "none" });
    const response = await post({ publicToken: "public-production-1" });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("pilot_only");
    expect(rpc).not.toHaveBeenCalledWith("claim_plaid_bank_slot");
    expect(plaid.exchangePublicToken).not.toHaveBeenCalled();
  });

  it("refuses when no slot is left, and never exchanges the public token", async () => {
    pilot({ access: "open", claim: false });
    const response = await post({ publicToken: "public-production-1" });
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("bank_link_full");
    expect(plaid.exchangePublicToken).not.toHaveBeenCalled();
  });

  it("refuses the same bank again before taking a slot", async () => {
    pilot({ access: "open" });
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [LINKED] });
    const response = await post({ publicToken: "public-production-1", institutionId: "ins_1" });
    expect(response.status).toBe(409);
    expect(rpc).not.toHaveBeenCalledWith("claim_plaid_bank_slot");
  });

  it("names the bank to the claim, which refuses one being linked in another tab, or an 11th, taking nothing", async () => {
    pilot({ access: "open", slot: "already_linked" });
    let response = await post({ publicToken: "public-production-1", institutionId: "ins_9" });
    expect(rpc).toHaveBeenCalledWith("claim_plaid_bank_slot", { p_institution_id: "ins_9" });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("already_linked");
    pilot({ access: "open", slot: "bank_limit" });
    response = await post({ publicToken: "public-production-1" });
    expect(rpc).toHaveBeenCalledWith("claim_plaid_bank_slot", { p_institution_id: null });
    expect((await response.json()).error.code).toBe("bank_limit");
    expect(plaid.exchangePublicToken).not.toHaveBeenCalled();
  });

  it("refuses the same bank as an old one that needs a new sign-in before taking a slot", async () => {
    pilot({ access: "open" });
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [{ ...LINKED, institutionId: null }] });
    plaid.getAccounts.mockResolvedValue({ ok: false, kind: "plaid", code: "ITEM_LOGIN_REQUIRED" });
    plaid.getItem.mockResolvedValue({ ok: true, data: { item: { institution_id: "ins_1" } } });
    const response = await post({ publicToken: "public-production-1", institutionId: "ins_1" });
    expect(response.status).toBe(409);
    expect(rpc).not.toHaveBeenCalledWith("claim_plaid_bank_slot");
  });

  it("refuses before taking a slot while an old bank cannot be named", async () => {
    pilot({ access: "open" });
    store.readAccessTokens.mockResolvedValue({ ok: true, value: [{ ...LINKED, institutionId: null }] });
    plaid.getAccounts.mockResolvedValue({ ok: false, kind: "network" });
    plaid.getItem.mockResolvedValue({ ok: false, kind: "network" });
    expect((await post({ publicToken: "public-production-1", institutionId: "ins_1" })).status).toBe(502);
    expect(rpc).not.toHaveBeenCalledWith("claim_plaid_bank_slot");
  });

  it("keeps the slot taken when the exchange fails, and says so instead of 'try again', which would only meet bank_link_full", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    pilot({ access: "open", claim: true });
    for (const failure of [{ ok: false, kind: "network" }, { ok: false, kind: "plaid", code: "INVALID_PUBLIC_TOKEN" }]) {
      plaid.exchangePublicToken.mockResolvedValueOnce(failure);
      const response = await post({ publicToken: "public-production-1" });
      expect(response.status).toBe(502);
      const body = await response.json();
      expect(body.error.code).toBe("pilot_link_failed");
      expect(body.error.message).not.toMatch(/try again/i);
    }
    expect(rpc.mock.calls.filter(([name]) => name === "claim_plaid_bank_slot")).toHaveLength(2);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("plaid_pilot_slot_lost"));
  });

  it("refuses when the pilot cannot be read, before Plaid is called", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42883", message: "function does not exist" } });
    const response = await post({ publicToken: "public-production-1" });
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("data_unavailable");
    expect(plaid.exchangePublicToken).not.toHaveBeenCalled();
  });

  it("never asks the pilot in the sandbox", async () => {
    config.plaidConfig.mockReturnValue(CONFIG);
    const response = await post({ publicToken: "public-sandbox-1" });
    expect(response.status).toBe(201);
    expect(rpc).not.toHaveBeenCalled();
  });
});
