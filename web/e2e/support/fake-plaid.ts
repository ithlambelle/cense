// A stand-in for Plaid's sandbox, so the safe-to-spend journeys never call
// Plaid: no keys in CI, and the same bank every run. Two parts:
//
// 1. An API server. The app reaches it because it is started with
//    PLAID_BASE_URL pointing here (README, "Plaid sandbox"). It answers the
//    six endpoints the app calls, in Plaid's shapes, and records every request
//    so a test can check what left Cense.
// 2. A fake Plaid Link script. Link itself only loads from cdn.plaid.com, so
//    installFakeLink() answers that address with a small Plaid.create() that
//    ends the way the test asks: connected, cancelled, a bank error, or a
//    public token that has expired.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import type { BrowserContext } from "@playwright/test";

export const FAKE_PLAID_PORT = Number(process.env.E2E_FAKE_PLAID_PORT ?? 3597);

// The one bank every linked student gets: $1,240 in checking, $500 in
// savings (not counted) and $310 owed on a card.
export const FAKE_BANK = {
  institution: "First Platypus Bank",
  checkingCents: 124_000,
  savingsCents: 50_000,
  cardCents: 31_000,
};

// A second bank, for "Add another bank" (Dec 4): one cash management
// account, no card, no transactions. Link hands it back for the outcome
// "second" (installFakeLink).
export const SECOND_BANK = {
  institution: "Second Otter Credit Union",
  institutionId: "ins_200002",
  cashCents: 300_000,
};
// Access tokens made for the second bank.
const secondBankTokens = new Set<string>();

// The transactions every linked bank has, all in the last full calendar month
// (Your money, This month). Plaid's sign: positive is money out. Totals:
// income $1,800; needs rent $650, groceries $275, rides $24; wants eating out
// $70, Spotify $12, shopping $50 after a $30 refund. Not spending: a card
// payment and a move to savings.
export const FAKE_MONTH = { incomeCents: 180_000, rentCents: 65_000, groceriesCents: 27_500, ridesCents: 2_400, eatingOutCents: 7_000, entertainmentCents: 1_200, shoppingCents: 5_000 };

// Last month on the app's calendar (Eastern, as lastFullMonth in
// src/lib/budget/lines.ts), so the hours after midnight UTC on the 1st do not
// put the transactions in a month This month does not show.
function lastMonthDay(day: number): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric" }).formatToParts(new Date());
  const year = Number(parts.find((part) => part.type === "year")!.value);
  const month = Number(parts.find((part) => part.type === "month")!.value);
  return new Date(Date.UTC(year, month - 2, day)).toISOString().slice(0, 10);
}

function transaction(id: string, day: number, dollars: number, primary: string, detailed: string, merchant: string | null, name?: string) {
  return {
    transaction_id: `txn-fake-${id}`,
    account_id: "acc-checking",
    amount: dollars,
    iso_currency_code: "USD",
    date: lastMonthDay(day),
    pending: false,
    merchant_name: merchant,
    ...(name === undefined ? {} : { name }),
    personal_finance_category: { primary, detailed },
  };
}

const FAKE_TRANSACTIONS = [
  transaction("pay-1", 5, -900, "INCOME", "INCOME_WAGES", "Campus Dining"),
  transaction("pay-2", 19, -900, "INCOME", "INCOME_WAGES", "Campus Dining"),
  transaction("rent", 6, 650, "RENT_AND_UTILITIES", "RENT_AND_UTILITIES_RENT", null),
  transaction("groc-1", 7, 180, "FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES", "Trader Joe's"),
  transaction("groc-2", 21, 95, "FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES", "Star Market"),
  transaction("ride", 9, 24, "TRANSPORTATION", "TRANSPORTATION_TAXIS_AND_RIDE_SHARES", "Uber"),
  transaction("food", 11, 62, "FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT", "Chipotle"),
  transaction("coffee", 12, 8, "FOOD_AND_DRINK", "FOOD_AND_DRINK_COFFEE", "Pavement"),
  transaction("music", 14, 12, "ENTERTAINMENT", "ENTERTAINMENT_MUSIC_AND_AUDIO", "Spotify"),
  transaction("shoes", 15, 80, "GENERAL_MERCHANDISE", "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES", "Nike"),
  transaction("refund", 22, -30, "GENERAL_MERCHANDISE", "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES", "Nike"),
  transaction("card", 20, 310, "LOAN_PAYMENTS", "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", null),
  transaction("save", 23, 100, "TRANSFER_OUT", "TRANSFER_OUT_SAVINGS", null),
];

// transactions "payback" (Dec 23): the same month, plus a $120 dinner a friend
// paid back by Zelle two days later, which counts as income until the student
// says so, and a $40 move between two savings buckets.
const PAYBACK_TRANSACTIONS = [
  transaction("dinner", 10, 120, "FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT", "Lucia"),
  transaction("friend", 12, -120, "TRANSFER_IN", "TRANSFER_IN_TRANSFER_IN_FROM_APPS", null, "ZELLE PAYMENT FROM MAYA PATEL"),
  transaction("bucket", 13, 40, "TRANSFER_OUT", "TRANSFER_OUT_WITHDRAWAL", null, "Travel Withdrawal CASH_CATEGORY"),
];

// What the next calls answer. Reset before each test.
// "gone": the Item was removed at Plaid (for example from my.plaid.com), so
// every call with its token answers INVALID_ACCESS_TOKEN.
// transactions "none": the bank has no transactions yet (Plaid still
// gathering a new Item's history).
// remove "hang": /item/remove is received and never answered, so the app
// waits for its own Plaid timeout (10 seconds, lib/plaid/client.ts).
export const behavior = {
  accounts: "ok" as "ok" | "login_required" | "down" | "gone",
  remove: "ok" as "ok" | "down" | "hang",
  transactions: "ok" as "ok" | "none" | "payback",
};

// Every request the app sent: the path, the client id and secret headers, and
// the body. Access tokens handed out, so a test can look for them in pages.
export const received: { path: string; clientId: string | null; secret: string | null; body: Record<string, unknown> }[] = [];
export const issuedAccessTokens: string[] = [];
export const removedAccessTokens: string[] = [];

// Requests held open by remove "hang", ended by resetFakePlaid() and when the
// app gives up on them, so the server can always close.
const hanging = new Set<ServerResponse>();

export function resetFakePlaid() {
  for (const response of hanging) response.destroy();
  hanging.clear();
  behavior.accounts = "ok";
  behavior.remove = "ok";
  behavior.transactions = "ok";
  received.length = 0;
}

let counter = 0;
const requestId = () => `req-fake-${++counter}`;

function plaidError(status: number, errorType: string, errorCode: string) {
  return {
    status,
    body: {
      error_type: errorType,
      error_code: errorCode,
      error_message: `fake ${errorCode}`,
      display_message: null,
      request_id: requestId(),
    },
  };
}

function account(id: string, name: string, mask: string, type: string, subtype: string, cents: number) {
  const amount = cents / 100;
  return {
    account_id: id,
    balances: {
      available: type === "credit" ? 2000 - amount : amount,
      current: amount,
      limit: type === "credit" ? 2000 : null,
      iso_currency_code: "USD",
      unofficial_currency_code: null,
    },
    mask,
    name,
    official_name: null,
    type,
    subtype,
  };
}

function answer(path: string, body: Record<string, unknown>): { status: number; body: unknown } {
  switch (path) {
    case "/link/token/create": {
      const update = typeof body.access_token === "string";
      return {
        status: 200,
        body: {
          link_token: `link-sandbox-fake-${update ? "update" : "create"}-${++counter}`,
          expiration: new Date(Date.now() + 4 * 3600_000).toISOString(),
          request_id: requestId(),
        },
      };
    }
    case "/item/public_token/exchange": {
      if (body.public_token === "public-sandbox-expired") return plaidError(400, "INVALID_INPUT", "INVALID_PUBLIC_TOKEN");
      if (body.public_token !== "public-sandbox-good" && body.public_token !== "public-sandbox-second") return plaidError(400, "INVALID_INPUT", "INVALID_PUBLIC_TOKEN");
      // Random parts: the database keeps Items from earlier runs, and a
      // restarted worker starts counting again.
      const unique = `${++counter}-${Math.random().toString(36).slice(2, 10)}`;
      const accessToken = `access-sandbox-fake-${unique}`;
      issuedAccessTokens.push(accessToken);
      if (body.public_token === "public-sandbox-second") secondBankTokens.add(accessToken);
      return { status: 200, body: { access_token: accessToken, item_id: `item-fake-${unique}`, request_id: requestId() } };
    }
    case "/accounts/get": {
      if (!issuedAccessTokens.includes(String(body.access_token)) || removedAccessTokens.includes(String(body.access_token))) {
        return plaidError(400, "INVALID_INPUT", "INVALID_ACCESS_TOKEN");
      }
      if (behavior.accounts === "gone") return plaidError(400, "INVALID_INPUT", "INVALID_ACCESS_TOKEN");
      if (behavior.accounts === "login_required") return plaidError(400, "ITEM_ERROR", "ITEM_LOGIN_REQUIRED");
      if (behavior.accounts === "down") return plaidError(502, "INSTITUTION_ERROR", "INSTITUTION_DOWN");
      if (secondBankTokens.has(String(body.access_token))) {
        return {
          status: 200,
          body: {
            accounts: [account("acc-otter-cash", "Otter Cash", "9921", "depository", "cash management", SECOND_BANK.cashCents)],
            item: { item_id: "item-fake-2", institution_id: SECOND_BANK.institutionId, institution_name: SECOND_BANK.institution },
            request_id: requestId(),
          },
        };
      }
      return {
        status: 200,
        body: {
          accounts: [
            account("acc-checking", "Plaid Checking", "0000", "depository", "checking", FAKE_BANK.checkingCents),
            account("acc-savings", "Plaid Saving", "1111", "depository", "savings", FAKE_BANK.savingsCents),
            account("acc-card", "Plaid Credit Card", "3333", "credit", "credit card", FAKE_BANK.cardCents),
            account("acc-loan", "Plaid Student Loan", "7777", "loan", "student", 6_532_000),
          ],
          item: { item_id: "item-fake", institution_id: "ins_109508", institution_name: FAKE_BANK.institution },
          request_id: requestId(),
        },
      };
    }
    case "/item/get": {
      // Names the bank even when it wants a new sign-in, as Plaid does.
      if (!issuedAccessTokens.includes(String(body.access_token)) || removedAccessTokens.includes(String(body.access_token))) {
        return plaidError(400, "INVALID_INPUT", "INVALID_ACCESS_TOKEN");
      }
      if (behavior.accounts === "gone") return plaidError(400, "INVALID_INPUT", "INVALID_ACCESS_TOKEN");
      if (behavior.accounts === "down") return plaidError(502, "INSTITUTION_ERROR", "INSTITUTION_DOWN");
      const second = secondBankTokens.has(String(body.access_token));
      return {
        status: 200,
        body: {
          item: {
            item_id: second ? "item-fake-2" : "item-fake",
            institution_id: second ? SECOND_BANK.institutionId : "ins_109508",
            institution_name: second ? SECOND_BANK.institution : FAKE_BANK.institution,
          },
          status: null,
          request_id: requestId(),
        },
      };
    }
    case "/transactions/sync": {
      if (!issuedAccessTokens.includes(String(body.access_token)) || removedAccessTokens.includes(String(body.access_token))) {
        return plaidError(400, "INVALID_INPUT", "INVALID_ACCESS_TOKEN");
      }
      // The first sync gets the month; a sync from a cursor gets no changes.
      const first = (typeof body.cursor !== "string" || body.cursor === "") && behavior.transactions !== "none" && !secondBankTokens.has(String(body.access_token));
      return {
        status: 200,
        body: { added: first ? [...FAKE_TRANSACTIONS, ...(behavior.transactions === "payback" ? PAYBACK_TRANSACTIONS : [])] : [], modified: [], removed: [], next_cursor: first ? "fake-cursor-1" : String(body.cursor ?? ""), has_more: false, request_id: requestId() },
      };
    }
    case "/item/remove": {
      if (behavior.remove === "down") return plaidError(500, "API_ERROR", "INTERNAL_SERVER_ERROR");
      if (behavior.accounts === "gone") return plaidError(400, "INVALID_INPUT", "INVALID_ACCESS_TOKEN");
      removedAccessTokens.push(String(body.access_token));
      return { status: 200, body: { request_id: requestId() } };
    }
    default:
      return plaidError(404, "INVALID_REQUEST", "NOT_FOUND");
  }
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    request.on("data", (chunk: Buffer) => (data += chunk.toString("utf8")));
    request.on("end", () => resolve(data));
    request.on("error", reject);
  });
}

export async function startFakePlaid(): Promise<Server> {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url ?? "/", "http://fake").pathname;
    const raw = await readBody(request);
    let body: Record<string, unknown> = {};
    try {
      body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
      // Answered as Plaid answers bad JSON.
    }
    received.push({
      path,
      clientId: request.headers["plaid-client-id"]?.toString() ?? null,
      secret: request.headers["plaid-secret"]?.toString() ?? null,
      body,
    });
    if (request.method === "POST" && path === "/item/remove" && behavior.remove === "hang") {
      hanging.add(response);
      response.on("close", () => hanging.delete(response));
      return;
    }
    const result = request.method === "POST" ? answer(path, body) : plaidError(405, "INVALID_REQUEST", "METHOD_NOT_ALLOWED");
    response.writeHead(result.status, { "content-type": "application/json" });
    response.end(JSON.stringify(result.body));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(FAKE_PLAID_PORT, "127.0.0.1", resolve);
  });
  return server;
}

// How the fake Link ends when opened.
// "second": a second bank (SECOND_BANK), for Add another bank.
export type LinkOutcome = "success" | "cancel" | "bank_error" | "expired" | "second";

// The address the app loads Link from, as Plaid requires.
export const PLAID_LINK_SCRIPT = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";

// Answers the Link script for this browser context. Registered after
// blockExternalRequests, so it runs first. `outcome` is read on every open, so
// a test can change it between attempts with setLinkOutcome().
export async function installFakeLink(context: BrowserContext, outcome: LinkOutcome = "success") {
  await context.addInitScript((initial) => {
    (window as unknown as { __fakePlaidOutcome: string }).__fakePlaidOutcome = initial;
  }, outcome);
  await context.route(PLAID_LINK_SCRIPT, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: `
        window.__fakePlaidOpened = [];
        window.Plaid = {
          create: function (config) {
            return {
              open: function () {
                var outcome = window.__fakePlaidOutcome;
                window.__fakePlaidOpened.push({ token: config.token, outcome: outcome });
                setTimeout(function () {
                  var metadata = { institution: { name: "First Platypus Bank", institution_id: "ins_109508" }, accounts: [], link_session_id: "fake" };
                  if (outcome === "success") config.onSuccess("public-sandbox-good", metadata);
                  else if (outcome === "second") config.onSuccess("public-sandbox-second", { institution: { name: "Second Otter Credit Union", institution_id: "ins_200002" }, accounts: [], link_session_id: "fake" });
                  else if (outcome === "expired") config.onSuccess("public-sandbox-expired", metadata);
                  else if (outcome === "bank_error") config.onExit({ error_type: "INSTITUTION_ERROR", error_code: "INSTITUTION_DOWN", error_message: "fake", display_message: null }, metadata);
                  else config.onExit(null, metadata);
                }, 50);
              },
              exit: function () {},
              destroy: function () {},
            };
          },
        };
      `,
    }),
  );
}
