import "server-only";

import { z } from "zod";

import type { PlaidConfig } from "./config";

// The Plaid calls safe to spend and budgeting make, over plain fetch (no SDK). Called
// only from route handlers. The client id and secret go in headers, never in
// a body. Nothing Plaid sends back is logged: a failure logs the endpoint,
// Plaid's error type and code, and its request id, which Plaid support needs.
// https://plaid.com/docs/api/

const TIMEOUT_MS = 10_000;
// The API version this code was written against.
const PLAID_VERSION = "2020-09-14";

export type PlaidFailure =
  // Plaid answered with an error, for example ITEM_LOGIN_REQUIRED.
  | { ok: false; kind: "plaid"; code: string }
  // No answer: offline, timed out, refused.
  | { ok: false; kind: "network" }
  // An answer that is not the shape Plaid documents.
  | { ok: false; kind: "unexpected" }
  // Never sent: the access token belongs to the other Plaid environment.
  | { ok: false; kind: "wrong_environment" };

export type PlaidResult<T> = { ok: true; data: T } | PlaidFailure;

const errorSchema = z.object({
  error_type: z.string(),
  error_code: z.string(),
  request_id: z.string().optional(),
});

// Plaid's access tokens name their environment (access-sandbox-...,
// access-production-...). A token from the other one is never sent: Plaid
// would answer INVALID_ACCESS_TOKEN, which reads as "already gone", so
// Disconnect and the cleanup queue would drop a real Item without removing it
// at Plaid, and a sandbox link would pass for a real bank. Instead the call
// fails, Disconnect queues the Item, and the cleanup retries it until the app
// is back in the token's environment (README, "Production pilot").
export function tokenEnvironment(accessToken: string): "sandbox" | "production" | null {
  const match = /^access-(sandbox|production)-/.exec(accessToken);
  return match ? (match[1] as "sandbox" | "production") : null;
}

async function call<T>(config: PlaidConfig, path: string, body: Record<string, unknown>, schema: z.ZodType<T>): Promise<PlaidResult<T>> {
  const token = typeof body.access_token === "string" ? tokenEnvironment(body.access_token) : null;
  if (token !== null && token !== config.environment) {
    console.error(JSON.stringify({ event: "plaid_token_wrong_environment", path, token, app: config.environment }));
    return { ok: false, kind: "wrong_environment" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetch(`${config.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PLAID-CLIENT-ID": config.clientId,
          "PLAID-SECRET": config.secret,
          "Plaid-Version": PLAID_VERSION,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
        cache: "no-store",
      });
    } catch {
      console.error(JSON.stringify({ event: "plaid_unreachable", path }));
      return { ok: false, kind: "network" };
    }

    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      if (controller.signal.aborted) {
        console.error(JSON.stringify({ event: "plaid_unreachable", path }));
        return { ok: false, kind: "network" };
      }
    }

    if (!response.ok) {
      const error = errorSchema.safeParse(payload);
      console.error(
        JSON.stringify({
          event: "plaid_error",
          path,
          status: response.status,
          error_type: error.success ? error.data.error_type : null,
          error_code: error.success ? error.data.error_code : null,
          request_id: error.success ? (error.data.request_id ?? null) : null,
        }),
      );
      return error.success ? { ok: false, kind: "plaid", code: error.data.error_code } : { ok: false, kind: "unexpected" };
    }

    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      console.error(JSON.stringify({ event: "plaid_unexpected_response", path }));
      return { ok: false, kind: "unexpected" };
    }
    return { ok: true, data: parsed.data };
  } finally {
    clearTimeout(timer);
  }
}

// Link for a new bank, or, given the access token, update mode for one that
// needs the student to sign in again (the same Item, no new token).
// Transactions is the product requested: budgeting reads it through
// Transactions Sync (syncTransactionsPage below, US-14), and Link needs one
// product anyway because Balance alone is not allowed. Its history is set
// once, when the Item is created. Request up to two years (730 days), as
// agreed for the bank-history window. Liabilities (US-15:
// a card's statement and due dates) is optional, so a bank without it still
// links. Only everyday accounts and credit cards can be picked: no loans or
// investments.
export async function createLinkToken(config: PlaidConfig, studentId: string, accessToken?: string) {
  const base = {
    client_name: "Cense",
    ...(config.redirectUri ? { redirect_uri: config.redirectUri } : {}),
    ...(config.webhookUrl ? { webhook: config.webhookUrl } : {}),
    language: "en",
    country_codes: ["US"],
    // The student's pseudonymous id: no name, email or phone goes to Plaid.
    user: { client_user_id: studentId },
  };
  const body = accessToken
    ? { ...base, access_token: accessToken }
    : {
        ...base,
        products: ["transactions"],
        transactions: { days_requested: 730 },
        optional_products: ["liabilities"],
        account_filters: {
          depository: { account_subtypes: ["all"] },
          credit: { account_subtypes: ["credit card"] },
        },
      };
  return call(config, "/link/token/create", body, z.object({ link_token: z.string().min(1), expiration: z.string() }));
}

export async function exchangePublicToken(config: PlaidConfig, publicToken: string) {
  return call(
    config,
    "/item/public_token/exchange",
    { public_token: publicToken },
    z.object({ access_token: z.string().min(1), item_id: z.string().min(1) }),
  );
}

const plaidAccountSchema = z.object({
  account_id: z.string(),
  balances: z.object({
    available: z.number().nullable(),
    current: z.number().nullable(),
    iso_currency_code: z.string().nullable(),
  }),
  mask: z.string().nullable(),
  name: z.string(),
  type: z.string(),
  subtype: z.string().nullable(),
});

export type PlaidAccount = z.infer<typeof plaidAccountSchema>;

// Balances as Plaid last read them (free; /accounts/balance/get is the paid
// real-time read, not needed for a daily number).
export async function getAccounts(config: PlaidConfig, accessToken: string) {
  return call(
    config,
    "/accounts/get",
    { access_token: accessToken },
    z.object({
      accounts: z.array(plaidAccountSchema),
      // institution_id: which bank, so the same bank is never linked twice
      // (Plaid's duplicate Item guidance).
      item: z.object({ institution_name: z.string().nullable().optional(), institution_id: z.string().nullable().optional() }),
    }),
  );
}

// Which bank an Item is at, without reading any product. It still answers
// when the bank wants a new sign-in, where /accounts/get does not, so it is
// how the same bank is caught before a second Item is made for it.
// https://plaid.com/docs/api/items/#itemget
export async function getItem(config: PlaidConfig, accessToken: string) {
  return call(
    config,
    "/item/get",
    { access_token: accessToken },
    z.object({ item: z.object({ institution_id: z.string().nullable().optional(), institution_name: z.string().nullable().optional() }) }),
  );
}

// Ends the Item at Plaid: the token stops working and, outside the sandbox,
// billing stops.
export async function removeItem(config: PlaidConfig, accessToken: string) {
  return call(config, "/item/remove", { access_token: accessToken }, z.object({}).loose());
}

// Plaid's codes that mean the Item is already gone, so there is nothing left
// to remove there.
export function itemAlreadyGone(failure: PlaidFailure): boolean {
  return failure.kind === "plaid" && ["ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN"].includes(failure.code);
}

// The bank wants the student to sign in again (Link in update mode fixes it).
export function needsReconnect(failure: PlaidFailure): boolean {
  return failure.kind === "plaid" && failure.code === "ITEM_LOGIN_REQUIRED";
}

// One page of Transactions Sync (US-14): what was added, changed or removed
// since the cursor (none: from the start of the Item's history). Only the
// fields Cense keeps are read; location is limited to city and region.
// Extra response fields are stripped by the schema. https://plaid.com/docs/api/products/transactions/#transactionssync
const syncTransactionSchema = z.object({
  transaction_id: z.string().min(1).max(200),
  account_id: z.string().min(1).max(200),
  amount: z.number(),
  iso_currency_code: z.string().nullable(),
  date: z.string(),
  pending: z.boolean(),
  merchant_name: z.string().nullable().optional(),
  // The bank's own line ("ZELLE PAYMENT FROM DAVID ROSS") and who was on the
  // other side, which marks a payment app. Kept to tell a person's payment
  // from the student moving their own money (20261116000000).
  name: z.string().nullable().optional(),
  counterparties: z
    .array(z.object({ name: z.string().nullable().optional(), type: z.string().nullable().optional() }))
    .nullable()
    .optional(),
  location: z.object({
    city: z.string().nullable().optional(),
    region: z.string().nullable().optional(),
  }).nullable().optional(),
  personal_finance_category: z.object({ primary: z.string(), detailed: z.string() }).nullable().optional(),
});

export type PlaidTransaction = z.infer<typeof syncTransactionSchema>;

const syncPageSchema = z.object({
  added: z.array(syncTransactionSchema),
  modified: z.array(syncTransactionSchema),
  removed: z.array(z.object({ transaction_id: z.string().min(1).max(200) })),
  next_cursor: z.string().max(2000),
  has_more: z.boolean(),
});

export async function syncTransactionsPage(config: PlaidConfig, accessToken: string, cursor: string | null) {
  return call(config, "/transactions/sync", { access_token: accessToken, ...(cursor ? { cursor } : {}), count: 500 }, syncPageSchema);
}

// Each linked credit card's last statement date and next payment due date
// (US-15), from Liabilities, which Link asks for as an optional product. Only
// those two dates are read: balances, minimum payments, APRs and payment
// history are dropped here. A bank without Liabilities answers an error, which
// the caller treats as nothing to fill in.
// https://plaid.com/docs/api/products/liabilities/#liabilitiesget
const liabilitiesSchema = z.object({
  liabilities: z.object({
    credit: z
      .array(
        z.object({
          account_id: z.string().min(1).max(200),
          last_statement_issue_date: z.string().nullable().optional(),
          next_payment_due_date: z.string().nullable().optional(),
        }),
      )
      .nullable()
      .optional(),
  }),
});

// The same answer with each account's credit limit as well, and nothing else
// of its balances (the current and available amounts are dropped). Read only
// when the caller asks (withLimit), which nothing does until the privacy
// policy names the limit: BANK_CREDIT_LIMIT in ./liabilities.
const liabilitiesWithLimitSchema = liabilitiesSchema.extend({
  accounts: z
    .array(z.object({ account_id: z.string().min(1).max(200), balances: z.object({ limit: z.number().nullable().optional() }) }))
    .nullable()
    .optional(),
});

export type PlaidLiabilities = z.infer<typeof liabilitiesWithLimitSchema>;
export type PlaidCreditLiability = NonNullable<PlaidLiabilities["liabilities"]["credit"]>[number];

export async function getLiabilities(config: PlaidConfig, accessToken: string, withLimit = false) {
  const schema: z.ZodType<PlaidLiabilities> = withLimit ? liabilitiesWithLimitSchema : liabilitiesSchema;
  return call(config, "/liabilities/get", { access_token: accessToken }, schema);
}

// Plaid alone supplies the key: a JWT header never selects a remote URL.
export function webhookVerificationKey(config: PlaidConfig, keyId: string) {
  return call(config, "/webhook_verification_key/get", { key_id: keyId }, z.object({ key: z.object({
    alg: z.literal("ES256"), kid: z.string(), kty: z.literal("EC"), crv: z.literal("P-256"),
    use: z.literal("sig"), x: z.string(), y: z.string(), expired_at: z.number().nullable(),
  }) }));
}

// Existing Items also need their webhook URL registered; Link's creation
// settings alone do not update a bank linked before this feature existed.
export function updateItemWebhook(config: PlaidConfig, accessToken: string, webhookUrl: string) {
  return call(config, "/item/webhook/update", { access_token: accessToken, webhook: webhookUrl }, z.object({}));
}
