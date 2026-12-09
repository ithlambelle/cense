import "server-only";

import { createClient } from "@supabase/supabase-js";

import { supabaseConfig } from "./config";

// The service role skips row level security, so it is used only in the
// exceptions listed in api/data-contract.md ("Authorization and response
// rules"):
// - the daily cron (app/api/v1/cron/reminders): the reminder, next step
//   email, follow-up, purge and Plaid cleanup functions made for it, and a read of the
//   Analytics switch (profiles.analytics_opted_out_at, withAnalyticsOn in
//   analytics-server.ts) before sending an event; it never reads the private
//   Plaid cleanup table;
// - the signed unsubscribe link (app/api/v1/reminders/unsubscribe):
//   unsubscribe_reminders and the same Analytics switch read;
// - Delete my account (DELETE /api/v1/me): checks the cleanup trigger and
//   deletes only the signed-in student's own sign-in record;
// - the sign-in limits (lib/auth/throttle.ts): claim_auth_attempt_hashed()
//   and auth_code_check() and nothing else, before anyone is signed in, with
//   keys the server makes as HMAC-SHA256 with AUTH_THROTTLE_KEY;
// - the Ask Penny and confirmation email limits (lib/api/quota.ts):
//   claim_penny_ask and claim_confirmation_email, with the id of the student
//   in the verified session.
// - verified Plaid webhooks: apply_plaid_bank_notice resolves a signed Item
//   to its owner and changes only link status / an update notice timestamp.
// - saving transactions after a bank link or refresh (lib/plaid/transactions.ts):
//   apply_plaid_transactions_sync_as, with the id of the student in the
//   verified session, so only the server writes transactions.
// - saving a new bank link after Plaid's exchange (lib/plaid/store.ts):
//   save_bank_link_as, with the id of the student in the verified session,
//   so only the server makes a student's Items.
// - saving the bills every 3, 6 or 12 months found after a bank link or
//   refresh (lib/plaid/long-bills.ts): save_long_cycle_bills, with the id of
//   the student in the verified session.
// Every other student route uses createStudentClient instead.
// "server-only" stops this file, and the key, from reaching the browser.
export function createServiceClient(serviceRoleKey: string) {
  const { url } = supabaseConfig();
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export type ServiceClient = ReturnType<typeof createServiceClient>;
