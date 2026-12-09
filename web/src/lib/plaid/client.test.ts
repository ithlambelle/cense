import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  createLinkToken,
  updateItemWebhook,
  exchangePublicToken,
  getAccounts,
  getLiabilities,
  itemAlreadyGone,
  needsReconnect,
  removeItem,
  syncTransactionsPage,
  tokenEnvironment,
} from "./client";
import type { PlaidConfig } from "./config";
import type { TokenKey } from "./token-box";

const CONFIG: PlaidConfig = { clientId: "client-id", secret: "the-secret", baseUrl: "https://sandbox.plaid.com", environment: "sandbox" as const, tokenKey: Buffer.alloc(32) as TokenKey };

function answer(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const sent = (fetchMock: ReturnType<typeof answer>) => {
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  return { url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) as Record<string, unknown> };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Plaid calls", () => {
  it("send the client id and secret as headers, never in the body", async () => {
    const fetchMock = answer(200, { access_token: "access-sandbox-1", item_id: "item-1", request_id: "r" });
    const result = await exchangePublicToken(CONFIG, "public-sandbox-1");
    // Only the fields Cense uses are kept.
    expect(result).toEqual({ ok: true, data: { access_token: "access-sandbox-1", item_id: "item-1" } });
    const { url, headers, body } = sent(fetchMock);
    expect(url).toBe("https://sandbox.plaid.com/item/public_token/exchange");
    expect(headers["PLAID-CLIENT-ID"]).toBe("client-id");
    expect(headers["PLAID-SECRET"]).toBe("the-secret");
    expect(body).toEqual({ public_token: "public-sandbox-1" });
    expect(JSON.stringify(body)).not.toContain("the-secret");
  });

  it("ask Link for a new bank with only everyday accounts and cards, and only the student's pseudonymous id", async () => {
    const fetchMock = answer(200, { link_token: "link-sandbox-1", expiration: "2026-10-25T22:00:00Z" });
    await createLinkToken(CONFIG, "student-uuid");
    const { body } = sent(fetchMock);
    expect(body).toMatchObject({
      client_name: "Cense",
      country_codes: ["US"],
      user: { client_user_id: "student-uuid" },
      products: ["transactions"],
      transactions: { days_requested: 730 },
      optional_products: ["liabilities"],
      account_filters: { depository: { account_subtypes: ["all"] }, credit: { account_subtypes: ["credit card"] } },
    });
    expect(Object.keys(body.user as object)).toEqual(["client_user_id"]);
  });

  it("open Link in update mode with the access token and no products", async () => {
    const fetchMock = answer(200, { link_token: "link-sandbox-2", expiration: "2026-10-25T22:00:00Z" });
    await createLinkToken(CONFIG, "student-uuid", "access-sandbox-1");
    const { body } = sent(fetchMock);
    expect(body.access_token).toBe("access-sandbox-1");
    expect(body).not.toHaveProperty("products");
    expect(body).not.toHaveProperty("transactions");
    expect(body).not.toHaveProperty("optional_products");
  });

  it("return Plaid's error code, and log only the code, type and request id", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    answer(400, { error_type: "ITEM_ERROR", error_code: "ITEM_LOGIN_REQUIRED", error_message: "the login details of this item have changed", display_message: null, request_id: "req-9" });
    const result = await getAccounts(CONFIG, "access-sandbox-secret-token");
    expect(result).toEqual({ ok: false, kind: "plaid", code: "ITEM_LOGIN_REQUIRED" });
    expect(result.ok === false && needsReconnect(result)).toBe(true);
    const logged = error.mock.calls.map((call) => String(call[0])).join("\n");
    expect(logged).toContain("ITEM_LOGIN_REQUIRED");
    expect(logged).toContain("req-9");
    expect(logged).not.toContain("access-sandbox-secret-token");
    expect(logged).not.toContain("login details");
  });

  it("say when Plaid cannot be reached, without throwing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    expect(await removeItem(CONFIG, "access-sandbox-1")).toEqual({ ok: false, kind: "network" });
  });

  it("refuse an answer that is not Plaid's documented shape", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer(200, { accounts: "nope" });
    expect(await getAccounts(CONFIG, "access-sandbox-1")).toEqual({ ok: false, kind: "unexpected" });
  });

  it("read accounts and the bank's name", async () => {
    answer(200, {
      accounts: [{ account_id: "a", balances: { available: 100, current: 110, iso_currency_code: "USD", limit: null }, mask: "0000", name: "Plaid Checking", official_name: null, type: "depository", subtype: "checking" }],
      item: { item_id: "i", institution_id: "ins_109508", institution_name: "First Platypus Bank" },
      request_id: "r",
    });
    const result = await getAccounts(CONFIG, "access-sandbox-1");
    expect(result.ok && result.data.item.institution_name).toBe("First Platypus Bank");
    expect(result.ok && result.data.accounts[0].name).toBe("Plaid Checking");
  });
});

describe("itemAlreadyGone", () => {
  it("treats a removed or unknown Item as gone, and nothing else", () => {
    expect(itemAlreadyGone({ ok: false, kind: "plaid", code: "ITEM_NOT_FOUND" })).toBe(true);
    expect(itemAlreadyGone({ ok: false, kind: "plaid", code: "INVALID_ACCESS_TOKEN" })).toBe(true);
    expect(itemAlreadyGone({ ok: false, kind: "plaid", code: "INTERNAL_SERVER_ERROR" })).toBe(false);
    expect(itemAlreadyGone({ ok: false, kind: "network" })).toBe(false);
  });
});

describe("Transactions Sync", () => {
  it("sends the cursor and reads only the fields Cense keeps", async () => {
    const fetchMock = answer(200, {
      added: [
        {
          transaction_id: "t1",
          account_id: "acc-1",
          amount: 12.34,
          iso_currency_code: "USD",
          date: "2026-11-05",
          pending: false,
          merchant_name: "Chipotle",
          name: "CHIPOTLE 1234 BOSTON MA",
          location: { city: "Boston" },
          personal_finance_category: { primary: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_RESTAURANT" },
        },
      ],
      modified: [],
      removed: [{ transaction_id: "t0", account_id: "acc-1" }],
      next_cursor: "c2",
      has_more: false,
      request_id: "r",
    });
    const result = await syncTransactionsPage(CONFIG, "access-sandbox-1", "c1");
    const { url, body } = sent(fetchMock);
    expect(url).toBe("https://sandbox.plaid.com/transactions/sync");
    expect(body).toEqual({ access_token: "access-sandbox-1", cursor: "c1", count: 500 });
    expect(result.ok).toBe(true);
    const page = result.ok ? result.data : null;
    // The parser keeps only the city and region from location.
    expect(page?.added[0]).toHaveProperty("name", "CHIPOTLE 1234 BOSTON MA");
    expect(page?.added[0].location).toEqual({ city: "Boston" });
    expect(page?.added[0]).toMatchObject({ account_id: "acc-1", merchant_name: "Chipotle" });
    expect(page?.removed).toEqual([{ transaction_id: "t0" }]);
  });

  it("starts from the beginning without a cursor", async () => {
    const fetchMock = answer(200, { added: [], modified: [], removed: [], next_cursor: "c1", has_more: false });
    await syncTransactionsPage(CONFIG, "access-sandbox-1", null);
    expect(sent(fetchMock).body).not.toHaveProperty("cursor");
  });
});

describe("Liabilities", () => {
  it("reads only each credit card's statement and due dates", async () => {
    const fetchMock = answer(200, {
      accounts: [{ account_id: "card-1", balances: { current: 410.5 } }],
      liabilities: {
        credit: [
          {
            account_id: "card-1",
            last_statement_issue_date: "2026-10-24",
            next_payment_due_date: "2026-11-18",
            last_statement_balance: 1708.77,
            minimum_payment_amount: 20,
            aprs: [{ apr_percentage: 15.24 }],
          },
        ],
        mortgage: null,
        student: null,
      },
      item: { item_id: "item-1" },
      request_id: "r",
    });
    const result = await getLiabilities(CONFIG, "access-sandbox-1");
    expect(result).toEqual({
      ok: true,
      data: { liabilities: { credit: [{ account_id: "card-1", last_statement_issue_date: "2026-10-24", next_payment_due_date: "2026-11-18" }] } },
    });
    const { url, body } = sent(fetchMock);
    expect(url).toBe("https://sandbox.plaid.com/liabilities/get");
    expect(body).toEqual({ access_token: "access-sandbox-1" });
  });

  it("reads each account's credit limit too only when asked, and never its balance", async () => {
    const body = {
      accounts: [{ account_id: "card-1", name: "Plaid Credit Card", mask: "3333", balances: { current: 410.5, available: 1589.5, limit: 2000 } }],
      liabilities: { credit: [{ account_id: "card-1", last_statement_issue_date: "2026-10-24", next_payment_due_date: "2026-11-18", last_statement_balance: 1708.77 }] },
      request_id: "r",
    };
    const credit = [{ account_id: "card-1", last_statement_issue_date: "2026-10-24", next_payment_due_date: "2026-11-18" }];
    answer(200, body);
    expect(await getLiabilities(CONFIG, "access-sandbox-1", true)).toEqual({
      ok: true,
      data: { accounts: [{ account_id: "card-1", balances: { limit: 2000 } }], liabilities: { credit } },
    });
    answer(200, body);
    expect(await getLiabilities(CONFIG, "access-sandbox-1", false)).toEqual({ ok: true, data: { liabilities: { credit } } });
  });

  it("passes on Plaid's code when the bank has no Liabilities", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    answer(400, { error_type: "ITEM_ERROR", error_code: "PRODUCTS_NOT_SUPPORTED", request_id: "r" });
    expect(await getLiabilities(CONFIG, "access-sandbox-1")).toEqual({ ok: false, kind: "plaid", code: "PRODUCTS_NOT_SUPPORTED" });
  });
});

// Created with Claude Code (2026-11-25). Switching PLAID_ENV must never turn a
// real Item into "already gone" (review of #144).
describe("a token from the other Plaid environment", () => {
  it("is never sent, and is not read as an Item already gone", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = answer(400, { error_code: "INVALID_ACCESS_TOKEN", error_type: "INVALID_INPUT" });
    const result = await removeItem(CONFIG, "access-production-abc");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, kind: "wrong_environment" });
    expect(itemAlreadyGone(result as never)).toBe(false);
    const production = { ...CONFIG, baseUrl: "https://production.plaid.com", environment: "production" as const };
    expect(await getAccounts(production, "access-sandbox-abc")).toEqual({ ok: false, kind: "wrong_environment" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(expect.stringContaining("plaid_token_wrong_environment"));
    error.mockRestore();
  });

  it("reads the environment from the token, and leaves tokens without one to Plaid", async () => {
    expect(tokenEnvironment("access-sandbox-1")).toBe("sandbox");
    expect(tokenEnvironment("access-production-1")).toBe("production");
    expect(tokenEnvironment("access-development-1")).toBeNull();
    const fetchMock = answer(200, { request_id: "r" });
    expect((await removeItem(CONFIG, "access-sandbox-1")).ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});


it("passes the configured OAuth/webhook addresses when making Link tokens", async () => {
  const fetchMock = answer(200, { link_token: "link-sandbox-1", expiration: "2026-10-25T22:00:00Z" });
  await createLinkToken({ ...CONFIG, redirectUri: "https://cense.example/safe-to-spend/oauth", webhookUrl: "https://cense.example/api/v1/bank-link/webhook" }, "student-uuid");
  expect(sent(fetchMock).body).toMatchObject({ redirect_uri: "https://cense.example/safe-to-spend/oauth", webhook: "https://cense.example/api/v1/bank-link/webhook" });
});
it("registers the same webhook for an already-linked Item without exposing its token to the browser", async () => {
  const fetchMock = answer(200, { request_id: "request-1" });
  expect((await updateItemWebhook(CONFIG, "access-sandbox-1", "https://cense.example/api/v1/bank-link/webhook")).ok).toBe(true);
  expect(sent(fetchMock)).toMatchObject({ url: "https://sandbox.plaid.com/item/webhook/update", body: { access_token: "access-sandbox-1", webhook: "https://cense.example/api/v1/bank-link/webhook" } });
});
