import { authenticatedStudent } from "@/lib/api/auth";
import { databaseError } from "@/lib/api/database";
import { apiError } from "@/lib/api/errors";
import { getAccounts, updateItemWebhook, itemAlreadyGone, needsReconnect } from "@/lib/plaid/client";
import { plaidConfig } from "@/lib/plaid/config";
import { fillCardDueDays } from "@/lib/plaid/liabilities";
import { bankUnreachable, NO_STORE, notLinked, reconnectNeeded, relinkNeeded, safeToSpendOff } from "@/lib/plaid/responses";
import { loadSafeToSpend, markLinkStatus, readAccessToken, saveBalances } from "@/lib/plaid/store";
import { syncStudentTransactions } from "@/lib/plaid/transactions";
import { balanceRows } from "@/lib/safe-to-spend/compute";

// Room for Plaid: balances, then every page of the transactions sync since
// the last one, which for a bank linked before the sync existed is up to two
// years. Without Fluid compute Vercel's default limit can be 10 seconds; 60
// is the most its Hobby plan allows, as for Link, Penny and the daily job.
export const maxDuration = 60;

// Reads the balances from Plaid again and answers safe to spend (US-12).
// Home calls it when the numbers are over an hour old, Your money and Accounts when
// the student taps Refresh, and both after the student signs in to their
// bank again. It also brings the student's transactions up to date for
// budgeting (US-14) and fills in the student's card dates from the bank
// (US-15), both best effort: neither ever stops safe to spend.
export async function POST(): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");
  const config = plaidConfig();
  if (!config) return safeToSpendOff();

  const noticeBefore = await loadSafeToSpend(student);
  const stored = await readAccessToken(student, config);
  if (!stored.ok) return databaseError("bank_link_secret_read", stored.error);
  if (stored.value.kind === "none") return notLinked();
  // Saved on the link, so Home shows the notice instead of the last number.
  const relink = async () => {
    const marked = await markLinkStatus(student, "relink_needed");
    return marked.ok ? relinkNeeded() : databaseError("bank_link_mark_status", marked.error);
  };
  if (stored.value.kind === "unreadable") return relink();

  const [accounts, registered] = await Promise.all([
    getAccounts(config, stored.value.accessToken),
    config.webhookUrl ? updateItemWebhook(config, stored.value.accessToken, config.webhookUrl) : null,
  ]);
  if (registered && !registered.ok) console.warn(JSON.stringify({ event: "plaid_webhook_registration_failed" }));
  if (!accounts.ok) {
    if (needsReconnect(accounts)) {
      const marked = await markLinkStatus(student, "reconnect_needed");
      if (!marked.ok) return databaseError("bank_link_mark_status", marked.error);
      return reconnectNeeded();
    }
    // Gone at Plaid, or made in the other environment (a sandbox link after
    // the switch to production): only linking again helps.
    if (itemAlreadyGone(accounts) || accounts.kind === "wrong_environment") return relink();
    return bankUnreachable();
  }

  const saved = await saveBalances(student, balanceRows(accounts.data.accounts));
  if (!saved.ok) return databaseError("bank_balances_save", saved.error);
  // Disconnected while Plaid answered.
  if (!saved.value) return notLinked();

  const synced = await syncStudentTransactions(student, config, { itemId: stored.value.itemId, accessToken: stored.value.accessToken });
  if (synced.kind !== "synced") {
    // The kind only: never an amount, a merchant or an id.
    console.error(JSON.stringify({ event: "plaid_transactions_sync_failed", kind: synced.kind, code: synced.kind === "database" ? synced.code : undefined }));
  }
  const filled = await fillCardDueDays(student, config, {
    accessToken: stored.value.accessToken,
    institutionName: accounts.data.item.institution_name ?? null,
  });
  if (filled.kind === "plaid" || filled.kind === "database") {
    // The kind and code only: never a date or an account.
    console.error(JSON.stringify({ event: "plaid_card_dates_failed", kind: filled.kind, code: filled.code }));
  }

  if (synced.kind === "synced" && noticeBefore.ok && noticeBefore.value?.bankUpdateAt) {
    const { error } = await student.supabase.rpc("clear_bank_update_notice", { p_seen_at: noticeBefore.value.bankUpdateAt });
    if (error) console.warn(JSON.stringify({ event: "bank_update_notice_clear_failed" }));
  }

  const loaded = await loadSafeToSpend(student);
  if (!loaded.ok) return databaseError("safe_to_spend_read", loaded.error);
  if (!loaded.value) return notLinked();
  return Response.json(loaded.value, { headers: NO_STORE });
}
