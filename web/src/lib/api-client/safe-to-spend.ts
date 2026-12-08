// Types come from the generated API contract.
import type { paths } from "../../../../api/openapi";
import { dollarsToCents } from "../money";
import { apiRequest, failureMessage, isUnauthorized, type ApiData, type ApiFailure } from "./client";

// The browser's side of safe to spend (US-12). Every call goes through the
// app's own API; the browser only ever holds Link's short-lived tokens.

export type SafeToSpendData = ApiData<"/safe-to-spend", "get">;
export type SaveAnswersBody = NonNullable<paths["/safe-to-spend/answers"]["put"]["requestBody"]>["content"]["application/json"];
export type BillAnswer = SaveAnswersBody["bills"][number];

// What a screen does with a failed call.
export type Outcome<T> =
  | { kind: "ok"; data: T }
  | { kind: "signed-out" }
  // The API's error code (already_linked, reconnect_needed ...) and the line to show.
  | { kind: "failed"; code: string | null; message: string };

function failed(failure: ApiFailure): Outcome<never> {
  if (isUnauthorized(failure)) return { kind: "signed-out" };
  return { kind: "failed", code: failure.kind === "api" ? failure.code : null, message: failureMessage(failure) };
}

// Shared with the other money screens' calls (budget.ts).
export async function runOutcome<T>(request: Promise<{ ok: true; data: T } | ApiFailure>): Promise<Outcome<T>> {
  const result = await request;
  return result.ok ? { kind: "ok", data: result.data } : failed(result);
}

// A Link token: a new bank, or with bankId update mode for that bank.
export function createLinkToken(bankId?: string) {
  return runOutcome(apiRequest("post", "/bank-link/link-token", { body: bankId ? { bankId } : {} }));
}

// institutionId: the bank Link says the student picked, so one already linked
// is refused before Plaid makes a new Item.
export function linkBank(publicToken: string, institutionId: string | null = null) {
  return runOutcome(apiRequest("post", "/bank-link", { body: { publicToken, ...(institutionId ? { institutionId } : {}) } }));
}

export type BankFindingsData = ApiData<"/bank-link/findings", "post">;

export function readBankFindings() {
  return runOutcome(apiRequest("post", "/bank-link/findings"));
}

// "Looks right" on the reading screen (step 3): the student checked last
// month's budget.
export function markBudgetChecked() {
  return runOutcome(apiRequest("put", "/me/budget-check"));
}

// Every bank, or with bankId one.
export function refreshBank(bankId?: string) {
  return runOutcome(apiRequest("post", "/bank-link/refresh", { body: bankId ? { bankId } : {} }));
}

// Every bank, or with bankId one.
export function disconnectBank(bankId?: string) {
  return bankId
    ? runOutcome(apiRequest("delete", "/bank-link/banks/{bankId}", { pathParams: { bankId } }))
    : runOutcome(apiRequest("delete", "/bank-link"));
}

// "Count this account in safe to spend".
export function saveAccountCounted(accountId: string, counted: boolean) {
  return runOutcome(apiRequest("put", "/safe-to-spend/accounts", { body: { accountId, counted } }));
}

export function saveSafeToSpendAnswers(body: SaveAnswersBody) {
  return runOutcome(apiRequest("put", "/safe-to-spend/answers", { body }));
}

// "The least you're sure you'll make in a month" (Dec 7).
export function saveLeastIncome(leastMonthlyCents: number) {
  return runOutcome(apiRequest("put", "/safe-to-spend/income", { body: { leastMonthlyCents } }));
}

// An answer about one payer: "Is this your paycheck?", or how often a new job pays (Dec 7).
export type PaycheckAnswerBody = NonNullable<paths["/safe-to-spend/paychecks"]["put"]["requestBody"]>["content"]["application/json"];
export function savePaycheckAnswer(body: PaycheckAnswerBody) {
  return runOutcome(apiRequest("put", "/safe-to-spend/paychecks", { body }));
}

// Undo an answer about one payer (Profile, "Paychecks you answered", Dec 8).
export type AnsweredPaychecks = ApiData<"/safe-to-spend/paychecks/{key}", "delete">;
export function deletePaycheckAnswer(key: string) {
  return runOutcome(apiRequest("delete", "/safe-to-spend/paychecks/{key}", { pathParams: { key } }));
}

// An amount a student typed, in whole cents: "650", "$1,200.50", "40.5".
// Null for anything else, or more than $100,000.
export function parseAmount(value: string): number | null {
  return dollarsToCents(value, { minCents: 0, maxCents: 10_000_000 });
}
