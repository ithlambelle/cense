import { authenticatedStudent } from "@/lib/api/auth";
import { databaseError } from "@/lib/api/database";
import { apiError, parseJson, validationError } from "@/lib/api/errors";
import { createBankLinkSchema } from "@/lib/api/safe-to-spend";
import { exchangePublicToken, getAccounts, getItem, itemAlreadyGone, removeItem } from "@/lib/plaid/client";
import { plaidConfig, type PlaidConfig } from "@/lib/plaid/config";
import { claimItemSlot, linkAccess } from "@/lib/plaid/pilot";
import {
  alreadyLinked,
  bankLimit,
  bankUnreachable,
  disconnectAnswer,
  itemBudgetFull,
  MAX_BANKS,
  NO_STORE,
  notLinked,
  pilotLinkFailed,
  pilotOnly,
  relinkNeeded,
  safeToSpendOff,
} from "@/lib/plaid/responses";
import { loadSafeToSpend, readAccessTokens, saveBalances, saveBankLink } from "@/lib/plaid/store";
import { refreshLongBills } from "@/lib/plaid/long-bills";
import { syncStudentTransactions } from "@/lib/plaid/transactions";
import { removeBankLinksForStudent } from "@/lib/plaid/unlink";
import { balanceRows } from "@/lib/safe-to-spend/compute";

// Room for Plaid. Disconnect waits for /item/remove, up to 10 seconds an Item
// (TIMEOUT_MS in lib/plaid/client.ts), before it deletes anything, and Link
// makes three Plaid calls in a row. Without Fluid compute Vercel's default
// limit can be 10 seconds, which would end a Disconnect while Plaid hangs
// before the delete runs. Link also reads every page of the first
// transactions sync (up to two years). 60 is the most Vercel's Hobby plan
// allows without Fluid compute, as for Penny and the daily job.
export const maxDuration = 60;

// Removes an Item this request made but could not keep, so it is not left
// at Plaid (outside the sandbox, an Item bills until removed).
async function discard(config: PlaidConfig, accessToken: string) {
  const removed = await removeItem(config, accessToken);
  if (!removed.ok) console.error(JSON.stringify({ event: "plaid_item_orphaned" }));
}

// Plaid's institution id, as the database keeps it.
function institutionOf(item: { institution_id?: string | null }): string | null {
  return item.institution_id?.trim().slice(0, 100) || null;
}

// Link a bank (US-12): exchanges the public token Plaid Link handed the
// browser for an access token, seals it, and reads the balances once. The
// access token never leaves the server. In production only pilot students
// may link, and each exchange first takes one slot of their allowance and of
// the pilot's Item budget (lib/plaid/pilot.ts). A student may link more than
// one bank (Ben, Dec 4), each its own Item and its own slot, but never the
// same bank twice: Plaid asks apps not to make duplicate Items, and an
// exchange costs a Trial slot even for a duplicate, so the bank Link says the
// student picked is checked before the exchange, Plaid's own answer after it,
// and the database refuses a third time.
export async function POST(request: Request): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");
  const config = plaidConfig();
  if (!config) return safeToSpendOff();

  const parsed = createBankLinkSchema.safeParse(await parseJson(request));
  if (!parsed.success) return validationError(parsed.error);

  const access = await linkAccess(student, config);
  if (!access.ok) return databaseError("plaid_pilot_read", access.error);
  if (access.value === "none") return pilotOnly();

  // Before the slot and the exchange: the same bank again, or too many.
  const linked = await readAccessTokens(student, config);
  if (!linked.ok) return databaseError("bank_link_read", linked.error);
  if (linked.value.length >= MAX_BANKS) return bankLimit();
  const institutionIds = new Set(linked.value.map((item) => item.institutionId).filter((id) => id !== null));
  // A bank linked before Dec 4 has no institution id until it is read again,
  // and the database's duplicate check skips it, so it is read now: otherwise
  // the same bank could be linked twice and its money counted twice. A bank
  // that is never named refuses every new bank, before the slot: a student
  // most often adds the same bank again exactly when it wants a new sign-in.
  for (const item of linked.value) {
    if (item.institutionId !== null) continue;
    // A token that cannot be opened can never be named: only linking that
    // bank again helps.
    if (item.kind !== "token") return relinkNeeded();
    const read = await getAccounts(config, item.accessToken);
    const found = read.ok ? institutionOf(read.data.item) : null;
    if (read.ok && found) {
      institutionIds.add(found);
      const kept = await saveBalances(student, item.bankId, balanceRows(read.data.accounts), found);
      if (!kept.ok) return databaseError("bank_balances_save", kept.error);
      continue;
    }
    // /item/get still answers when the bank wants a new sign-in.
    const named = await getItem(config, item.accessToken);
    if (!named.ok && (itemAlreadyGone(named) || named.kind === "wrong_environment")) return relinkNeeded();
    const institution = named.ok ? institutionOf(named.data.item) : null;
    // Plaid down for a moment: trying again soon works.
    if (!institution) return bankUnreachable();
    institutionIds.add(institution);
  }
  if (parsed.data.institutionId && institutionIds.has(parsed.data.institutionId)) return alreadyLinked();

  // Last step before Plaid makes an access token, which counts against the
  // budget. A failed exchange keeps the slot taken (the safe mistake).
  const slot = await claimItemSlot(student, config, parsed.data.institutionId ?? null);
  if (!slot.ok) return databaseError("plaid_item_slot_claim", slot.error);
  if (slot.value === "already_linked") return alreadyLinked();
  if (slot.value === "bank_limit") return bankLimit();
  if (slot.value !== "claimed") return itemBudgetFull();

  const exchanged = await exchangePublicToken(config, parsed.data.publicToken);
  if (!exchanged.ok) {
    if (config.environment === "production") return pilotLinkFailed();
    if (exchanged.kind === "plaid" && exchanged.code === "INVALID_PUBLIC_TOKEN") {
      return apiError(400, "link_expired", "That connection expired. Please connect again.");
    }
    return bankUnreachable();
  }
  const { access_token: accessToken, item_id: itemId } = exchanged.data;

  // Read once now, so the bank's name and the first numbers are there. A
  // failed read still keeps the link; Home reads again later.
  const accounts = await getAccounts(config, accessToken);
  let plaidName = accounts.ok ? accounts.data.item.institution_name : null;
  let plaidInstitution = accounts.ok ? institutionOf(accounts.data.item) : null;
  if (!plaidInstitution) {
    const named = await getItem(config, accessToken);
    if (named.ok) {
      plaidInstitution = institutionOf(named.data.item);
      plaidName ||= named.data.item.institution_name;
    }
  }
  const institutionName = plaidName?.trim().slice(0, 100) || "Your bank";
  // Only Plaid's own id is kept: the id Link sent comes from the browser, and
  // a wrong one saved here would stick (a refresh fills only an empty id) and
  // defeat the same-bank check for every later link (Mabelle, Dec 4). With no
  // id from Plaid the bank is saved without one, and the next refresh fills
  // it. Link's id served only for the checks before the exchange.
  const institutionId = plaidInstitution;
  // Plaid says it is a bank the student already linked: the new Item goes.
  if (institutionId && institutionIds.has(institutionId)) {
    await discard(config, accessToken);
    return alreadyLinked();
  }
  // Nothing names the new bank, and it may be one already linked: once saved
  // with no institution nothing could catch it, so it goes and the student
  // tries again. The pilot slot is spent; this guards the number, not the slot.
  if (!institutionId && linked.value.length > 0) {
    await discard(config, accessToken);
    return bankUnreachable();
  }

  const saved = await saveBankLink(student, config, { itemId, accessToken, institutionName, institutionId });
  if (!saved.ok) {
    await discard(config, accessToken);
    return databaseError("bank_link_save", saved.error);
  }
  if (saved.value.kind !== "saved") {
    // The same bank linked at the same moment, or the 11th bank.
    await discard(config, accessToken);
    return saved.value.kind === "conflict" ? alreadyLinked() : bankLimit();
  }
  if (accounts.ok) {
    // The bank is linked by now, so a failed save is like a failed read:
    // logged, and the next refresh writes the balances.
    const balances = await saveBalances(student, saved.value.bankId, balanceRows(accounts.data.accounts));
    if (!balances.ok) console.error(JSON.stringify({ event: "database_error", operation: "bank_balances_save", code: balances.error.code }));
  }
  // Transactions are pulled right after linking (Ben, Nov 11, with D34), so
  // Your money's This month has the month to show. Best effort, as on
  // refresh: a failed sync never stops the link, and the next refresh retries.
  const synced = await syncStudentTransactions(student, config, { itemId, accessToken });
  if (synced.kind !== "synced") console.error(JSON.stringify({ event: "plaid_transactions_sync_failed", kind: synced.kind, code: synced.kind === "database" ? synced.code : undefined }));
  // A new bank's history has just arrived: find its bills every 3, 6 or 12
  // months now, not tomorrow (Dec 7). Best effort, as the sync is.
  if (synced.kind === "synced") await refreshLongBills(student, { force: true });

  const loaded = await loadSafeToSpend(student);
  if (!loaded.ok) return databaseError("safe_to_spend_read", loaded.error);
  if (!loaded.value) return notLinked();
  return Response.json(loaded.value, { status: 201, headers: NO_STORE });
}

// Disconnect every bank (US-12, Figma E3): never blocked by Plaid (Ben, Nov
// 18). One bank is DELETE /bank-link/banks/{bankId} (Dec 4). Each Item is
// removed at Plaid first, waiting up to the Plaid timeout (10 seconds); then
// the token, balances, transactions and answers are deleted whatever Plaid
// answered, and any Item Plaid did not confirm removed is queued, with its
// encrypted token, for the daily cleanup job to remove at Plaid
// (removeBankLinksForStudent). So a Plaid outage, or a Plaid that never
// answers, still answers 204. The answers for each outcome are in
// disconnectAnswer (lib/plaid/responses.ts).
export async function DELETE(): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");
  const config = plaidConfig();
  if (!config) return safeToSpendOff();
  return disconnectAnswer(await removeBankLinksForStudent(student, config));
}
