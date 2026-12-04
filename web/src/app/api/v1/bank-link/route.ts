import { authenticatedStudent } from "@/lib/api/auth";
import { databaseError } from "@/lib/api/database";
import { apiError, parseJson, validationError } from "@/lib/api/errors";
import { createBankLinkSchema } from "@/lib/api/safe-to-spend";
import { exchangePublicToken, getAccounts, removeItem } from "@/lib/plaid/client";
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
  safeToSpendOff,
} from "@/lib/plaid/responses";
import { loadSafeToSpend, readAccessTokens, saveBalances, saveBankLink } from "@/lib/plaid/store";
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
  // the same bank could be linked twice and its money counted twice.
  for (const item of linked.value) {
    if (item.institutionId !== null || item.kind !== "token") continue;
    const read = await getAccounts(config, item.accessToken);
    const found = read.ok ? read.data.item.institution_id?.trim().slice(0, 100) || null : null;
    if (!read.ok || !found) continue;
    institutionIds.add(found);
    const kept = await saveBalances(student, item.bankId, balanceRows(read.data.accounts), found);
    if (!kept.ok) return databaseError("bank_balances_save", kept.error);
  }
  if (parsed.data.institutionId && institutionIds.has(parsed.data.institutionId)) return alreadyLinked();

  // Last step before Plaid makes an access token, which counts against the
  // budget. A failed exchange keeps the slot taken (the safe mistake).
  const slot = await claimItemSlot(student, config);
  if (!slot.ok) return databaseError("plaid_item_slot_claim", slot.error);
  if (!slot.value) return itemBudgetFull();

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
  const institutionName = (accounts.ok ? accounts.data.item.institution_name?.trim().slice(0, 100) : null) || "Your bank";
  const plaidInstitution = accounts.ok ? accounts.data.item.institution_id?.trim().slice(0, 100) || null : null;
  const institutionId = plaidInstitution ?? parsed.data.institutionId ?? null;
  // Plaid says it is a bank the student already linked: the new Item goes.
  if (institutionId && institutionIds.has(institutionId)) {
    await discard(config, accessToken);
    return alreadyLinked();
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
    const balances = await saveBalances(student, saved.value.bankId, balanceRows(accounts.data.accounts));
    if (!balances.ok) return databaseError("bank_balances_save", balances.error);
  }
  // Transactions are pulled right after linking (Ben, Nov 11, with D34), so
  // Your money's This month has the month to show. Best effort, as on
  // refresh: a failed sync never stops the link, and the next refresh retries.
  const synced = await syncStudentTransactions(student, config, { itemId, accessToken });
  if (synced.kind !== "synced") console.error(JSON.stringify({ event: "plaid_transactions_sync_failed", kind: synced.kind }));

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
