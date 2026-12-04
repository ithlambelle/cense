import "server-only";

import { databaseError } from "@/lib/api/database";
import { apiError } from "@/lib/api/errors";
import { SAFE_TO_SPEND_COPY } from "@/lib/safe-to-spend/copy";

import type { UnlinkResult } from "./unlink";

// The answers the bank-link and safe-to-spend routes share. Plaid's own
// messages are never passed on: they can name internals and are not written
// for students.

export const NO_STORE = { "Cache-Control": "no-store" };

// The Plaid settings are missing or not usable (lib/plaid/config.ts).
export function safeToSpendOff(): Response {
  return apiError(503, "safe_to_spend_unavailable", "Safe to spend isn’t available right now.");
}

// Production only: the student is not on the pilot allowlist
// (lib/plaid/pilot.ts). No screen offers Link to them, so only a direct call
// sees this.
export function pilotOnly(): Response {
  return apiError(403, "pilot_only", "Connecting a bank isn’t open to everyone yet.");
}

// Production only: the student's allowance or the pilot's Item budget is used
// up. Nothing was sent to Plaid.
export function itemBudgetFull(): Response {
  return apiError(503, "bank_link_full", "We can’t connect new banks right now. Try again later.");
}

// Production pilot: the exchange failed after it took the student's slot, so
// trying again would only meet bank_link_full. The team sees
// plaid_pilot_slot_lost in the logs and raises the allowance.
export function pilotLinkFailed(): Response {
  console.error(JSON.stringify({ event: "plaid_pilot_slot_lost" }));
  return apiError(502, "pilot_link_failed", SAFE_TO_SPEND_COPY.pilotLinkFailed);
}

export function bankUnreachable(): Response {
  return apiError(502, "bank_unavailable", "We couldn’t reach your bank. Try again in a few minutes.");
}

export function notLinked(): Response {
  return apiError(404, "not_linked", "No bank is connected.");
}

// That bank (Plaid's institution) is already one of the student's: Plaid
// asks apps never to make a second Item for it, and in the pilot it would
// cost a slot.
export function alreadyLinked(): Response {
  return apiError(409, "already_linked", "That bank is already connected.");
}

// The most banks one student may link (save_bank_link, 20261204150000).
export const MAX_BANKS = 10;

export function bankLimit(): Response {
  return apiError(409, "bank_limit", "You can’t add more banks.");
}

export function reconnectNeeded(): Response {
  return apiError(409, "reconnect_needed", "Your bank needs you to sign in again.");
}

// The Item is gone at Plaid (revoked at my.plaid.com, or the token cannot be
// opened): only disconnecting and linking again helps.
export function relinkNeeded(): Response {
  return apiError(409, "relink_needed", "Your bank connection ended. Connect it again to update.");
}

// Disconnect's answers (DELETE /bank-link, every bank, and
// DELETE /bank-link/banks/{bankId}, one).
// 429 when an Item would be queued and the student already has 3 waiting
// (the cap in 20261118200000_disconnect_never_blocked.sql): nothing changed,
// and the copy says when to try again, since the daily job clears the queue.
// A 429 rather than the 503 data_unavailable: the data is fine and an
// immediate retry fails the same way, which is a limit, not an outage.
// The 502 is left only for the database before
// 20261118200000_disconnect_never_blocked.sql, where Plaid down still means
// nothing changes.
export function disconnectAnswer(result: UnlinkResult): Response {
  switch (result.kind) {
    case "removed":
      return new Response(null, { status: 204, headers: NO_STORE });
    case "none":
      return notLinked();
    case "database_error":
      return databaseError("bank_link_delete", result.error);
    case "queue_full":
      return apiError(429, "disconnect_limit", "We’re still removing your earlier bank links at Plaid. Nothing changed. Try again tomorrow.");
    default:
      return apiError(502, "bank_unavailable", "We couldn’t disconnect your bank. Nothing changed. Try again in a few minutes.");
  }
}
