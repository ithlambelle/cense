import "server-only";

import type { Student } from "@/lib/api/auth";
import { reportServerError } from "@/lib/server-errors";
import { createServiceClient } from "@/lib/supabase/service";

import { syncTransactionsPage, type PlaidFailure, type PlaidTransaction } from "./client";
import type { PlaidConfig } from "./config";
import type { StoreResult } from "./store";

// A student's transactions for budgeting (US-14, the US-09 spec in #87):
// Plaid's Transactions Sync, saved through apply_plaid_transactions_sync()
// (supabase/migrations/20261106210000_plaid_transactions.sql), which keeps
// them in the private plaid schema for as long as the bank stays linked
// (20261119000000; Plaid sends up to 2 years at link). Students only ever get
// monthly totals back. Logs carry kinds and counts, never an amount, a merchant or a
// transaction id. Merchant names are kept for our own recurring-bill
// detector; account ids tell card spending from debit spending. The bank's
// description and the payment app tell a person's payment from the student
// moving their own money (Ben, Nov 15; 20261116000000).

// Abuse guards, not storage limits (Ben, Dec 3). Sync pages are up to 500
// transactions, and a student makes about 2 to 5 a day, so two years is a few
// pages and a few thousand rows. 200 pages (100,000 transactions) and the
// database's 100,000 rows kept per student (errcode 54000,
// 20261203120000_plaid_transactions_cap_100k.sql) are far past any real
// student, so a real sync never stops at either. If one ever is reached, the
// sync saves nothing and the team is told (reportCapReached), never silently.
export const MAX_SYNC_PAGES = 200;
const CAP_REACHED = "54000";

// Only the server saves transactions (bank data hardening, Dec 4,
// 20261204120000_bank_data_hardening.sql): the save runs with the service
// role, for the student whose session the route already checked, so no
// student can write rows into their own history with the public key. Until
// that migration is pasted the new function does not exist yet (PostgREST
// PGRST202), so the save falls back to the old one; once it is pasted the
// database refuses the old one to students, whatever the app does.
type Saver = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string } | null }> };
const FUNCTION_MISSING = "PGRST202";

function serverSaver(serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()): Saver | null {
  return serviceRoleKey ? (createServiceClient(serviceRoleKey) as unknown as Saver) : null;
}

const CATEGORY = /^[A-Z_]{1,64}$/;
const CATEGORY_DETAILED = /^[A-Z_]{1,100}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// One row as the database function takes it. Only these fields are kept.
export type StoredTransaction = {
  transaction_id: string;
  account_id: string;
  posted_on: string;
  amount_cents: number;
  pending: boolean;
  category: string | null;
  category_detailed: string | null;
  merchant_name: string | null;
  // The bank's description (the database keeps up to 200 characters) and the
  // payment app that carried the money, if any.
  description: string | null;
  payment_app: PaymentApp | null;
  counterparty_name: string | null;
  location_city: string | null;
  location_state: string | null;
};

export const PAYMENT_APPS = ["venmo", "zelle", "cash_app", "paypal", "apple_cash"] as const;
export type PaymentApp = (typeof PAYMENT_APPS)[number];

// Which payment app a name means, or null: "Venmo", "ZELLE PAYMENT TO ...",
// "Square Cash", "PayPal". The same words the database reads.
export function paymentAppIn(text: string | null | undefined): PaymentApp | null {
  if (!text) return null;
  if (/\bzelle\b/i.test(text)) return "zelle";
  if (/\bvenmo\b/i.test(text)) return "venmo";
  if (/\b(cash ?app|square cash)\b/i.test(text)) return "cash_app";
  if (/\bpay ?pal\b/i.test(text)) return "paypal";
  if (/\bapple cash\b/i.test(text)) return "apple_cash";
  return null;
}

// By character, not UTF-16 unit, so a cut never splits an emoji into a lone
// surrogate (Postgres refuses it and the whole sync would fail).
function clip(text: string | null | undefined, max: number): string | null {
  const kept = Array.from(text?.trim() ?? "").slice(0, max).join("");
  return kept === "" ? null : kept;
}

// Plaid's transaction as Cense keeps it, or null for one it does not keep: in
// a currency other than dollars, or without a usable date. Any age is kept:
// rows stay while the bank is linked (20261119000000).
// The merchant name, description and other party are sent a little past their
// column's length (100, 200, 100): the database masks long numbers first and
// then cuts (plaid.mask_digit_runs, 20261204120000_bank_data_hardening.sql),
// so a cut here never leaves the first digits of a number at the edge.
const MASK_MARGIN = 40;

export function toStoredTransaction(transaction: PlaidTransaction): StoredTransaction | null {
  if (transaction.iso_currency_code !== "USD" || !DATE.test(transaction.date)) return null;
  const category = transaction.personal_finance_category ?? null;
  const merchant = clip(transaction.merchant_name, 100 + MASK_MARGIN);
  const description = clip(transaction.name, 200 + MASK_MARGIN);
  // Plaid's counterparty marked as a payment app first, then the names.
  const app =
    (transaction.counterparties ?? [])
      .filter((party) => party.type === "payment_app")
      .map((party) => paymentAppIn(party.name))
      .find((found) => found !== null) ?? paymentAppIn(merchant) ?? paymentAppIn(description);
  return {
    transaction_id: transaction.transaction_id,
    account_id: transaction.account_id,
    posted_on: transaction.date,
    // Plaid's sign: positive is money out, negative is money in
    amount_cents: Math.round(transaction.amount * 100),
    pending: transaction.pending,
    category: category && CATEGORY.test(category.primary) ? category.primary : null,
    category_detailed: category && CATEGORY_DETAILED.test(category.detailed) ? category.detailed : null,
    merchant_name: merchant,
    description,
    payment_app: app,
    counterparty_name: (transaction.counterparties ?? [])
      .filter((party) => party.type !== "payment_app" && party.type !== "financial_institution")
      .map((party) => clip(party.name, 100 + MASK_MARGIN))
      .find((name) => name !== null) ?? null,
    location_city: clip(transaction.location?.city, 100),
    location_state: clip(transaction.location?.region, 50),
  };
}

export type SyncOutcome =
  | { kind: "synced"; saved: number; removed: number }
  // Saved nothing: the bank was disconnected or relinked while Plaid
  // answered, or another sync for this Item saved first.
  | { kind: "not_applied" }
  | { kind: "plaid"; failure: PlaidFailure }
  | { kind: "too_many_pages" }
  | { kind: "too_many_rows" }
  | { kind: "database"; code: string | null };

const MUTATION = "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION";

// Reads every page since the Item's saved cursor, then saves them all at
// once with the new cursor, so a half-read sync is never saved. If Plaid's
// data changes mid-way, it starts again from the saved cursor (once). The
// save names the Item and the cursor it started from, and the database
// refuses it if either changed meanwhile (a relink, or another refresh).
export async function syncStudentTransactions(
  student: Student,
  config: PlaidConfig,
  item: { itemId: string; accessToken: string },
  server: Saver | null = serverSaver(),
): Promise<SyncOutcome> {
  const { itemId, accessToken } = item;
  const saved = await student.supabase.rpc("plaid_transactions_cursor", { p_item_id: itemId });
  if (saved.error) return { kind: "database", code: saved.error.code ?? null };
  const start = (saved.data as string | null) || null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const added: PlaidTransaction[] = [];
    const modified: PlaidTransaction[] = [];
    const removed: string[] = [];
    let cursor = start;
    let restart = false;

    for (let page = 0; ; page += 1) {
      if (page === MAX_SYNC_PAGES) {
        await reportCapReached("pages");
        return { kind: "too_many_pages" };
      }
      const result = await syncTransactionsPage(config, accessToken, cursor);
      if (!result.ok) {
        if (result.kind === "plaid" && result.code === MUTATION) {
          restart = true;
          break;
        }
        return { kind: "plaid", failure: result };
      }
      added.push(...result.data.added);
      modified.push(...result.data.modified);
      removed.push(...result.data.removed.map((entry) => entry.transaction_id));
      cursor = result.data.next_cursor;
      if (!result.data.has_more) break;
    }
    if (restart) continue;

    const keep = (list: PlaidTransaction[]) => list.map(toStoredTransaction).filter((row) => row !== null);
    const rows = { added: keep(added), modified: keep(modified) };
    const args = {
      p_item_id: itemId,
      p_start_cursor: start ?? "",
      p_added: rows.added,
      p_modified: rows.modified,
      p_removed: removed,
      p_cursor: cursor ?? "",
    };
    // Without the key the save can only go through the student's client,
    // which the migration refuses (42501): say why, or every link and
    // refresh would save nothing with only a bare database failure logged.
    if (!server) console.error(JSON.stringify({ event: "plaid_transactions_not_configured", missing: ["SUPABASE_SERVICE_ROLE_KEY"] }));
    let result = server ? await server.rpc("apply_plaid_transactions_sync_as", { p_student_id: student.studentId, ...args }) : null;
    if (!result || result.error?.code === FUNCTION_MISSING) {
      result = await student.supabase.rpc("apply_plaid_transactions_sync", args);
    }
    const { data, error } = result;
    if (error?.code === CAP_REACHED) {
      await reportCapReached("rows");
      return { kind: "too_many_rows" };
    }
    if (error) return { kind: "database", code: error.code ?? null };
    if (data !== true) return { kind: "not_applied" };
    return { kind: "synced", saved: rows.added.length + rows.modified.length, removed: removed.length };
  }
  return { kind: "plaid", failure: { ok: false, kind: "plaid", code: MUTATION } };
}

// A cap was reached: no real student should get near one, so it goes to the
// log and to error tracking, whose alerts reach the team. Which cap only,
// never the student or the bank.
async function reportCapReached(cap: "pages" | "rows") {
  console.error(JSON.stringify({ event: "plaid_transactions_cap_reached", cap }));
  await reportServerError(new Error(`plaid_transactions_cap_reached: ${cap}`), { where: "plaid_transactions_sync", cap });
}

export type CategorySpending = { month: string; category: string; spentCents: number; transactionCount: number };
export type MonthIncome = { month: string; incomeCents: number; transactionCount: number };
export type Spending = { byCategory: CategorySpending[]; income: MonthIncome[] };

// The student's posted spending by Plaid category and income by month, for
// this month and up to two before it. Totals only.
export async function loadSpending(student: Student, months = 3): Promise<StoreResult<Spending>> {
  const [spending, income] = await Promise.all([
    student.supabase.rpc("spending_by_category", { p_months: months }),
    student.supabase.rpc("income_by_month", { p_months: months }),
  ]);
  const error = spending.error ?? income.error;
  if (error) return { ok: false, error };
  type SpendingRow = { month: string; category: string; spent_cents: number | string; transaction_count: number };
  type IncomeRow = { month: string; income_cents: number | string; transaction_count: number };
  return {
    ok: true,
    value: {
      byCategory: ((spending.data ?? []) as SpendingRow[]).map((row) => ({
        month: row.month,
        category: row.category,
        spentCents: Number(row.spent_cents),
        transactionCount: row.transaction_count,
      })),
      income: ((income.data ?? []) as IncomeRow[]).map((row) => ({
        month: row.month,
        incomeCents: Number(row.income_cents),
        transactionCount: row.transaction_count,
      })),
    },
  };
}
