import type { Student } from "@/lib/api/auth";
import { authenticatedStudent } from "@/lib/api/auth";
import { databaseError } from "@/lib/api/database";
import { apiError, parseJson, validationError } from "@/lib/api/errors";
import { bankChoiceSchema } from "@/lib/api/safe-to-spend";
import { getAccounts, updateItemWebhook, itemAlreadyGone, needsReconnect } from "@/lib/plaid/client";
import { plaidConfig, type PlaidConfig } from "@/lib/plaid/config";
import { fillCardDueDays } from "@/lib/plaid/liabilities";
import { refreshLongBills } from "@/lib/plaid/long-bills";
import { bankUnreachable, NO_STORE, notLinked, reconnectNeeded, relinkNeeded, safeToSpendOff } from "@/lib/plaid/responses";
import { loadSafeToSpend, markLinkStatus, readAccessTokens, saveBalances, type StoredItem } from "@/lib/plaid/store";
import { syncStudentTransactions } from "@/lib/plaid/transactions";
import { balanceRows } from "@/lib/safe-to-spend/compute";

// Room for Plaid: balances, then every page of the transactions sync since
// the last one, which for a bank linked before the sync existed is up to two
// years. Without Fluid compute Vercel's default limit can be 10 seconds; 60
// is the most its Hobby plan allows, as for Link, Penny and the daily job.
export const maxDuration = 60;

type Outcome =
  | { kind: "read" }
  | { kind: "reconnect" | "relink" | "unreachable" | "gone" }
  | { kind: "database"; operation: string; error: { code?: string; message: string } };

// One bank read again: balances, transactions and card dates. Its status is
// saved on the bank, so Home shows the notice instead of the last number.
async function refreshBank(student: Student, config: PlaidConfig, item: StoredItem, noticeSeen: string | null): Promise<Outcome> {
  const mark = async (status: "reconnect_needed" | "relink_needed"): Promise<Outcome> => {
    const marked = await markLinkStatus(student, item.bankId, status);
    if (!marked.ok) return { kind: "database", operation: "bank_link_mark_status", error: marked.error };
    return { kind: status === "reconnect_needed" ? "reconnect" : "relink" };
  };
  if (item.kind === "unreadable") return mark("relink_needed");

  const [accounts, registered] = await Promise.all([
    getAccounts(config, item.accessToken),
    config.webhookUrl ? updateItemWebhook(config, item.accessToken, config.webhookUrl) : null,
  ]);
  if (registered && !registered.ok) console.warn(JSON.stringify({ event: "plaid_webhook_registration_failed" }));
  if (!accounts.ok) {
    if (needsReconnect(accounts)) return mark("reconnect_needed");
    // Gone at Plaid, or made in the other environment (a sandbox link after
    // the switch to production): only linking again helps.
    if (itemAlreadyGone(accounts) || accounts.kind === "wrong_environment") return mark("relink_needed");
    return { kind: "unreachable" };
  }

  const institutionId = accounts.data.item.institution_id?.trim().slice(0, 100) || null;
  const saved = await saveBalances(student, item.bankId, balanceRows(accounts.data.accounts), institutionId);
  if (!saved.ok) return { kind: "database", operation: "bank_balances_save", error: saved.error };
  // Disconnected while Plaid answered.
  if (!saved.value) return { kind: "gone" };

  const synced = await syncStudentTransactions(student, config, { itemId: item.itemId, accessToken: item.accessToken });
  if (synced.kind !== "synced") {
    // The kind only: never an amount, a merchant or an id.
    console.error(JSON.stringify({ event: "plaid_transactions_sync_failed", kind: synced.kind, code: synced.kind === "database" ? synced.code : undefined }));
  }
  const filled = await fillCardDueDays(student, config, {
    accessToken: item.accessToken,
    institutionName: accounts.data.item.institution_name ?? null,
  });
  if (filled.kind === "plaid" || filled.kind === "database") {
    // The kind and code only: never a date or an account.
    console.error(JSON.stringify({ event: "plaid_card_dates_failed", kind: filled.kind, code: filled.code }));
  }
  if (synced.kind === "synced" && noticeSeen) {
    const { error } = await student.supabase.rpc("clear_bank_update_notice", { p_bank_id: item.bankId, p_seen_at: noticeSeen });
    if (error) console.warn(JSON.stringify({ event: "bank_update_notice_clear_failed" }));
  }
  return { kind: "read" };
}

// Reads the balances from Plaid again and answers safe to spend (US-12).
// Home calls it when the numbers are over an hour old, Your money and Accounts when
// the student taps Refresh, and both after the student signs in to their
// bank again. It also brings the student's transactions up to date for
// budgeting (US-14) and fills in the student's card dates from the bank
// (US-15), both best effort: neither ever stops safe to spend.
//
// Every bank the student linked (Dec 4), at the same time, or with
// { bankId } just that one. Each bank's trouble is saved on that bank and the
// others are still read; the answer is safe to spend when at least one bank
// was read (a bank whose save failed then counts as unreachable, and is
// logged), and otherwise the trouble the student can act on first, whichever
// bank has it: 409 relink_needed, 409 reconnect_needed, 404 not_linked, then
// 503 for the database and 502 bank_unavailable. The screens read the page
// again on a 409, so the notice saved on the bank shows.
export async function POST(request: Request): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");
  const config = plaidConfig();
  if (!config) return safeToSpendOff();
  const choice = bankChoiceSchema.safeParse((await parseJson(request)) ?? {});
  if (!choice.success) return validationError(choice.error);

  const before = await loadSafeToSpend(student);
  const stored = await readAccessTokens(student, config);
  if (!stored.ok) return databaseError("bank_link_secret_read", stored.error);
  const { bankId } = choice.data;
  const items = bankId === undefined ? stored.value : stored.value.filter((item) => item.bankId === bankId);
  if (items.length === 0) return notLinked();

  const notices = new Map((before.ok ? (before.value?.banks ?? []) : []).map((bank) => [bank.id, bank.bankUpdateAt]));
  const outcomes = await Promise.all(items.map((item) => refreshBank(student, config, item, notices.get(item.bankId) ?? null)));

  const has = (kind: Outcome["kind"]) => outcomes.some((outcome) => outcome.kind === kind);
  const failed = outcomes.find((outcome) => outcome.kind === "database");
  if (has("read")) {
    // The other banks' numbers are new: one bank's failed save is like that
    // bank being unreachable.
    for (const outcome of outcomes) {
      if (outcome.kind === "database") console.error(JSON.stringify({ event: "database_error", operation: outcome.operation, code: outcome.error.code }));
    }
  } else {
    if (has("relink")) return relinkNeeded();
    if (has("reconnect")) return reconnectNeeded();
    if (has("gone")) return notLinked();
    if (failed?.kind === "database") return databaseError(failed.operation, failed.error);
    return bankUnreachable();
  }

  // Bills every 3, 6 or 12 months from 2 years of history (Dec 7): at most
  // once a day, here after a sync rather than on Home. Best effort.
  await refreshLongBills(student);

  const loaded = await loadSafeToSpend(student);
  if (!loaded.ok) return databaseError("safe_to_spend_read", loaded.error);
  if (!loaded.value) return notLinked();
  return Response.json(loaded.value, { headers: NO_STORE });
}
