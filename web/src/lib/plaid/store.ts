import "server-only";

import type { Student } from "@/lib/api/auth";
import {
  BANK_ACCOUNT_FIELDS,
  BANK_ITEM_FIELDS,
  BANK_LINK_FIELDS,
  BILL_COVERAGE_FIELDS,
  safeToSpendFromRows,
  type BankAccountRow,
  type BankItemRow,
  type BankLinkRow,
  todayDate,
  type BillCoverageRow,
  type SafeToSpend,
} from "@/lib/api/safe-to-spend";
import { NO_CORRECTIONS, withoutLeftOut } from "@/lib/budget/corrections";
import type { MonthTransactionRow } from "@/lib/budget/line-transactions";
import { addDays } from "@/lib/reminders/schedule";
import type { BalanceRow, BillAnswer } from "@/lib/safe-to-spend/compute";
import { safeToSpendModel } from "@/lib/safe-to-spend/model";
import { NEED_LINES, monthSpending, type FoundBill, type IncomeStream, type LongBill, type Payment, type TypedAmounts } from "@/lib/safe-to-spend/plan";
import { answeredIncome, countedAccountIds, incomeFromTransactions, monthIncomeFromTransactions, monthTransactions, withCountedFrom, type AnsweredPayer, type IncomeQuestions } from "@/lib/safe-to-spend/plan-inputs";
import { createServiceClient } from "@/lib/supabase/service";

import type { PlaidConfig } from "./config";
import { readCorrections, type MonthRead } from "./corrections";
import { readIncomeAnswers } from "./income-answers";
import { readLongBills } from "./long-bills";
import { monthTransactionRows, recentTransactions } from "./pages";
import { openToken, sealToken } from "./token-box";

// Every read and write of a student's bank link, with their own session
// (row level security, and functions that act on auth.uid() only;
// supabase/migrations/20261025210000_bank_link_safe_to_spend.sql). A student
// may link more than one bank (20261204150000_multi_bank.sql): each is one
// Plaid Item, named here by its bank id (bank_items.id), never its item id.
// The one exception is saving a new link, which only the server may do
// (saveBankLink).

type DatabaseError = { code?: string; message: string };
export type StoreResult<T> = { ok: true; value: T } | { ok: false; error: DatabaseError };

// Every linked bank with its balances, and the student's answers, or null
// when no bank is linked.
export async function loadSafeToSpend(student: Student): Promise<StoreResult<SafeToSpend | null>> {
  const read = await readSafeToSpend(student);
  return read.ok ? { ok: true, value: read.value.safeToSpend } : read;
}

// The same, with what only the server uses (Dec 8), never sent to the
// browser: the payers the student answered about, named from today's
// reading, and the bank the payer asked about now is paid into (bankId:
// bank_items.id, from the account its pay lands in; null when it cannot be
// told, an account saved before account ids were kept, unless the student
// has one bank). month: this month's payments and what each is to its
// spending (Dec 23); null when they were not read.
export type SafeToSpendRead = { safeToSpend: SafeToSpend | null; answered: (AnsweredPayer & { bankId: string | null })[]; askedBankId: string | null; month: MonthRead | null };

export async function readSafeToSpend(student: Student): Promise<StoreResult<SafeToSpendRead>> {
  const { supabase, studentId } = student;
  const [link, banks, accounts, coverage] = await Promise.all([
    supabase.from("bank_links").select(BANK_LINK_FIELDS).eq("student_id", studentId).maybeSingle(),
    supabase.from("bank_items").select(BANK_ITEM_FIELDS).eq("student_id", studentId).order("linked_at"),
    supabase.from("bank_accounts").select(BANK_ACCOUNT_FIELDS).eq("student_id", studentId).order("position"),
    supabase.from("bill_coverage").select(BILL_COVERAGE_FIELDS).eq("student_id", studentId),
  ]);
  const error = link.error ?? banks.error ?? accounts.error ?? coverage.error;
  if (error) return { ok: false, error };
  const bankRows = (banks.data ?? []) as BankItemRow[];
  if (!link.data || bankRows.length === 0) return { ok: true, value: { safeToSpend: null, answered: [], askedBankId: null, month: null } };
  const linkRow = link.data as BankLinkRow;
  const accountRows = (accounts.data ?? []) as BankAccountRow[];
  const coverageRows = (coverage.data ?? []) as BillCoverageRow[];
  const today = todayDate();
  const v1 = safeToSpendFromRows(linkRow, bankRows, accountRows, coverageRows, today);
  if (safeToSpendModel() !== "v2" || !v1.answered) return { ok: true, value: { safeToSpend: v1, answered: [], askedBankId: null, month: null } };
  const { questions, answered, askedAccountId, month, ...v2 } = await planInputs(student, today, v1.bills, countedAccountIds(v1.accounts));
  const value = safeToSpendFromRows(linkRow, bankRows, accountRows, coverageRows, today, v2);
  const bankOf = (accountId: string | null) => (accountId === null ? null : (value.accounts.find((account) => account.accountId === accountId)?.bankId ?? null)) ?? (value.banks.length === 1 ? value.banks[0].id : null);
  return {
    ok: true,
    value: {
      safeToSpend: questions ? { ...value, income: questions } : value,
      answered: answered.map((payer) => ({ ...payer, bankId: bankOf(payer.accountId) })),
      askedBankId: questions?.paycheckQuestion ? bankOf(askedAccountId) : null,
      month,
    },
  };
}

// How far back v2 reads for pay schedules: the detector needs three sightings
// of a monthly paycheck, as the bank findings do (findings.ts). The read
// reaches that far before the 1st as well (up to 30 days more at the month's
// end), so the pay found as of the 1st, which sets this month's pace (plan.ts,
// step 8), is read from the same rows every day of the month.
const V2_READ_DAYS = 124;

// What safe to spend v2 needs beyond the stored balances and answers: the
// income streams and monthly bills the detector finds in the student's own
// transactions, their payments from the last few days (a bill already paid),
// spending since the 1st by This month's rule (my_transactions()), and the
// bills every few months saved after the last sync (one small row,
// long_cycle_bills; Dec 7: 2 years are never read here), and the student's
// income answers (income_answers and paycheck_answers, Dec 7: a payer they
// said No to is never counted, one they said Yes to is, and with no paycheck
// on a schedule the least they are sure to make is the income). A failed
// transactions read is income unknown ("We couldn't read your latest pay"),
// never a fall back to today's model, which counts savings. A failed
// spending read only leaves out the rollover: the number is the pace.
async function planInputs(
  student: Student,
  today: string,
  bills: BillAnswer[],
  // Only pay into these accounts counts (countedAccountIds); null: all pay.
  countedAccounts: ReadonlySet<string> | null,
): Promise<{
  income: IncomeStream[];
  foundBills: FoundBill[];
  payments: Payment[];
  incomeRead: "ok" | "failed" | "too_new";
  spentThisMonthCents: number | null;
  monthIncome: IncomeStream[];
  longBills: LongBill[];
  leastMonthlyCents: number | null;
  typed: TypedAmounts;
  questions: IncomeQuestions | null;
  answered: AnsweredPayer[];
  askedAccountId: string | null;
  month: MonthRead | null;
}> {
  const [rows, month, long, answers, typedRows, corrected] = await Promise.all([
    recentTransactions(student, V2_READ_DAYS + Number(today.slice(8)) - 1),
    monthTransactionRows(student, `${today.slice(0, 7)}-01`),
    readLongBills(student),
    readIncomeAnswers(student),
    student.supabase.from("budget_amounts").select("line, amount_cents, updated_at").eq("student_id", student.studentId),
    readCorrections(student),
  ]);
  // What the student left out (Dec 23). Not read: nothing is, the lower number.
  if (!corrected.ok) console.warn(JSON.stringify({ event: "safe_to_spend_v2_read_failed", read: "corrections" }));
  const { corrections, available } = corrected.ok ? corrected.value : { corrections: NO_CORRECTIONS, available: false };
  // A failed read of the typed numbers leaves them out: the bank's, as before.
  if (typedRows.error) console.warn(JSON.stringify({ event: "safe_to_spend_v2_read_failed", read: "budget_amounts" }));
  const typed = typedAmounts((typedRows.error ? [] : (typedRows.data ?? [])) as TypedRow[]);
  // Not applied yet (missing): no answers and nothing asked, as before.
  if (!answers.ok && !answers.missing) console.warn(JSON.stringify({ event: "safe_to_spend_v2_read_failed", read: "income_answers" }));
  // Not applied yet (missing) or not read: no bills every few months, as before.
  if (!long.ok && !long.missing) console.warn(JSON.stringify({ event: "safe_to_spend_v2_read_failed", read: "long_bills" }));
  const longBills = long.ok ? long.value.bills : [];
  if (!rows.ok) console.warn(JSON.stringify({ event: "safe_to_spend_v2_read_failed", read: "transactions" }));
  if (rows.ok && rows.partial) console.warn(JSON.stringify({ event: "safe_to_spend_v2_read_partial", read: "transactions" }));
  if (!month.ok) console.warn(JSON.stringify({ event: "safe_to_spend_v2_read_failed", read: "month" }));
  // This month's spending cut at the page cap would be too little spent: not read, so the pace (Dec 8).
  if (month.ok && month.partial) console.warn(JSON.stringify({ event: "safe_to_spend_v2_read_partial", read: "month" }));
  const monthRead = month.ok && !month.partial;
  // A deposit that paid the student back is never pay. Payments keep their
  // full amount here: a bill is paid whoever chipped in after.
  const allRows = rows.ok ? rows.value.flatMap((row) => (row.amount_cents < 0 ? withoutLeftOut([row], corrections) : [row])) : [];
  // Today's reading sees the last V2_READ_DAYS only, as before.
  const recent = rows.ok ? allRows.filter((row) => row.posted_on >= addDays(today, -V2_READ_DAYS)) : [];
  const read = rows.ok ? incomeFromTransactions(recent, today, countedAccounts) : { income: [], foundBills: [], payments: [], incomeRead: "failed" as const };
  const answered = answeredIncome(recent, today, read, answers.ok ? answers.value : null, countedAccounts);
  // A payer the student said No to never sets this month's pace either.
  const monthIncome = rows.ok ? monthIncomeFromTransactions(allRows, today, V2_READ_DAYS, countedAccounts).filter((stream) => !(stream.key && answered.rejected.has(stream.key))) : [];
  const spending = monthRead ? monthSpending(monthTransactions(month.value, corrections), bills, read.foundBills, longBills) : null;
  return {
    ...read,
    // Pay not found as of the 1st counts in this month's pace from the day it
    // was counted (Dec 8: a Yes, or the detector finding a new job).
    income: withCountedFrom(answered.income, monthIncome, recent, today, answers.ok ? answers.value.answeredOn : undefined, countedAccounts),
    spentThisMonthCents: spending?.cents ?? null,
    monthIncome,
    longBills,
    // Only while money with no schedule still comes in, at most its average now (Dec 8).
    leastMonthlyCents: answered.leastCountedCents,
    typed,
    questions: answered.questions,
    answered: answered.answered,
    askedAccountId: answered.askedAccountId,
    month: monthRead && spending ? { month: `${today.slice(0, 7)}-01`, rows: month.value as MonthTransactionRow[], ...spending, corrections, available } : null,
  };
}

type TypedRow = { line: string; amount_cents: number | string; updated_at: string | null };

// The numbers typed on This month that safe to spend counts (option 2, Dec
// 8): income, with the day it was typed, and the need lines. Wants are left out.
export function typedAmounts(rows: readonly TypedRow[]): TypedAmounts {
  const cents = (row: TypedRow) => Number(row.amount_cents);
  const ok = (row: TypedRow) => Number.isSafeInteger(cents(row)) && cents(row) >= 0;
  const income = rows.find((row) => row.line === "income" && ok(row));
  const at = income?.updated_at ? new Date(income.updated_at) : null;
  const needs: TypedAmounts["needs"] = {};
  for (const row of rows) if ((NEED_LINES as string[]).includes(row.line) && ok(row)) needs[row.line as keyof TypedAmounts["needs"]] = cents(row);
  return {
    income: income && at && Number.isFinite(at.getTime()) ? { monthlyCents: cents(income), typedOn: todayDate(at) } : null,
    needs,
  };
}

export type LinkedBank = { id: string; status: string };

// The student's linked banks, oldest first, with each one's status.
export async function linkedBanks(student: Student): Promise<StoreResult<LinkedBank[]>> {
  const { data, error } = await student.supabase.from("bank_items").select("id, status").eq("student_id", student.studentId).order("linked_at");
  if (error) return { ok: false, error };
  return { ok: true, value: (data ?? []) as LinkedBank[] };
}

// Whether the student has a linked bank, and the worst of their banks'
// statuses (relink_needed, then reconnect_needed, then active).
export async function linkStatus(student: Student): Promise<StoreResult<string | null>> {
  const banks = await linkedBanks(student);
  if (!banks.ok) return banks;
  const statuses = banks.value.map((bank) => bank.status);
  if (statuses.length === 0) return { ok: true, value: null };
  const worst = ["relink_needed", "reconnect_needed"].find((status) => statuses.includes(status));
  return { ok: true, value: worst ?? "active" };
}

type BankIds = { bankId: string; itemId: string; institutionId: string | null };

export type StoredItem =
  // The ciphertext does not open: the key changed, the row was not written by
  // the app, or there is no key to open it with.
  | ({ kind: "unreadable" } & BankIds)
  | ({ kind: "token"; accessToken: string } & BankIds);

type SecretRow = { bank_id: string; item_id: string; token_ciphertext: string; institution_id: string | null };

// Every bank the student has linked, oldest first, with its Item's access
// token decrypted here and never returned to the browser. With no config
// there is no key, so each comes back unreadable.
export async function readAccessTokens(student: Student, config: PlaidConfig | null): Promise<StoreResult<StoredItem[]>> {
  const { data, error } = await student.supabase.rpc("bank_link_secret");
  if (error) return { ok: false, error };
  const rows = (data as SecretRow[] | null) ?? [];
  return {
    ok: true,
    value: rows.map((row): StoredItem => {
      const ids = { bankId: row.bank_id, itemId: row.item_id, institutionId: row.institution_id };
      const accessToken = config
        ? openToken(row.token_ciphertext, config.tokenKey, { studentId: student.studentId, itemId: row.item_id })
        : null;
      if (accessToken === null) {
        if (config) console.error(JSON.stringify({ event: "plaid_token_unreadable" }));
        return { kind: "unreadable", ...ids };
      }
      return { kind: "token", accessToken, ...ids };
    }),
  };
}

// Only the server saves a link (save_bank_link_as, 20261204150000): it runs
// with the service role, for the student whose session the route already
// checked, so no student can save made-up Items with the public key. As the
// transactions sync (lib/plaid/transactions.ts): without the service key the
// student's own save_bank_link is tried, which the database refuses once that
// migration is in.
type Saver = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DatabaseError | null }> };
const FUNCTION_MISSING = "PGRST202";

function serverSaver(serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()): Saver | null {
  return serviceRoleKey ? (createServiceClient(serviceRoleKey) as unknown as Saver) : null;
}

// Saves a new bank with its token sealed and answers its id. "conflict" when
// that Item or that bank (Plaid's institution) is already the student's
// (unique_violation); "too_many" past 10 banks (54000).
export async function saveBankLink(
  student: Student,
  config: PlaidConfig,
  link: { itemId: string; accessToken: string; institutionName: string; institutionId: string | null },
  server: Saver | null = serverSaver(),
): Promise<StoreResult<{ kind: "saved"; bankId: string } | { kind: "conflict" } | { kind: "too_many" }>> {
  const tokenCiphertext = sealToken(link.accessToken, config.tokenKey, { studentId: student.studentId, itemId: link.itemId });
  const args = {
    p_item_id: link.itemId,
    p_token_ciphertext: tokenCiphertext,
    p_institution_name: link.institutionName,
    p_institution_id: link.institutionId,
  };
  let result = server ? await server.rpc("save_bank_link_as", { p_student_id: student.studentId, ...args }) : null;
  if (!result || result.error?.code === FUNCTION_MISSING) result = await student.supabase.rpc("save_bank_link", args);
  const { data, error } = result;
  if (error?.code === "23505") return { ok: true, value: { kind: "conflict" } };
  if (error?.code === "54000") return { ok: true, value: { kind: "too_many" } };
  if (error) return { ok: false, error };
  return { ok: true, value: { kind: "saved", bankId: data as string } };
}

// Replaces one bank's balances and marks it active, and keeps Plaid's
// institution id for an Item linked before Dec 4. False when the bank was
// disconnected in the meantime (or is not the student's).
export async function saveBalances(student: Student, bankId: string, rows: BalanceRow[], institutionId: string | null = null): Promise<StoreResult<boolean>> {
  const { data, error } = await student.supabase.rpc("save_bank_balances", {
    p_bank_id: bankId,
    p_accounts: rows.map((row, position) => ({
      position,
      account_id: row.accountId ?? null,
      name: row.name,
      mask: row.mask,
      kind: row.kind,
      subtype: row.subtype ?? null,
      balance_cents: row.balanceCents,
    })),
    p_institution_id: institutionId,
  });
  if (error) return { ok: false, error };
  return { ok: true, value: data === true };
}

// One bank needs the student to sign in again (reconnect_needed), or its
// Item is gone and only a new link helps (relink_needed).
export async function markLinkStatus(student: Student, bankId: string, status: "reconnect_needed" | "relink_needed"): Promise<StoreResult<null>> {
  const { error } = await student.supabase.rpc("mark_bank_link_status", { p_bank_id: bankId, p_status: status });
  return error ? { ok: false, error } : { ok: true, value: null };
}

// "Count this account in safe to spend": the student's choice for one of
// their accounts that is not a card. False when there is no such account.
export async function setAccountCounted(student: Student, accountId: string, counted: boolean): Promise<StoreResult<boolean>> {
  const { data, error } = await student.supabase.rpc("set_account_counted", { p_account_id: accountId, p_counted: counted });
  if (error) return { ok: false, error };
  return { ok: true, value: data === true };
}

// Deletes the token, the link, its balances and the answers. False when there
// was nothing to delete. The old disconnect, kept for the fallback in
// unlink.ts until disconnect_bank_link is applied everywhere.
export async function deleteBankLink(student: Student): Promise<StoreResult<boolean>> {
  const { data, error } = await student.supabase.rpc("delete_bank_link");
  if (error) return { ok: false, error };
  return { ok: true, value: data === true };
}

// Disconnect (Figma E3): deletes everything deleteBankLink deletes, in one
// step, after copying the encrypted token of each of the student's own Items
// NOT in doneItemIds into the cleanup queue, where the daily cron removes
// them at Plaid (20261118200000_disconnect_never_blocked.sql). doneItemIds
// are the Items Plaid confirmed removed (or already gone) and those whose
// token cannot be opened. Ids that are not the student's change nothing.
// False when there was nothing to delete. Error 54000 when an Item would be
// queued and the student already has 3 or more waiting; nothing changed.
export async function disconnectBankLink(student: Student, doneItemIds: string[]): Promise<StoreResult<boolean>> {
  const { data, error } = await student.supabase.rpc("disconnect_bank_link", { p_done_item_ids: doneItemIds });
  if (error) return { ok: false, error };
  return { ok: true, value: data === true };
}

// Disconnects one bank the same way (disconnect_bank, 20261204150000): its
// token, balances, transactions and its accounts' choices. The last bank
// takes the answers with it. False when the bank is not the student's.
export async function disconnectOneBank(student: Student, bankId: string, doneItemIds: string[]): Promise<StoreResult<boolean>> {
  const { data, error } = await student.supabase.rpc("disconnect_bank", { p_bank_id: bankId, p_done_item_ids: doneItemIds });
  if (error) return { ok: false, error };
  return { ok: true, value: data === true };
}

export async function saveAnswers(
  student: Student,
  answers: { bills: { bill: string; coveredBy: string; monthlyCents: number | null; dueDay: number | null }[]; setAsideCents: number },
): Promise<StoreResult<boolean>> {
  const { data, error } = await student.supabase.rpc("save_safe_to_spend_answers", {
    p_bills: answers.bills.map((answer) => ({ bill: answer.bill, covered_by: answer.coveredBy, monthly_cents: answer.monthlyCents, due_day: answer.dueDay })),
    p_set_aside_cents: answers.setAsideCents,
  });
  if (error) return { ok: false, error };
  return { ok: true, value: data === true };
}

// First bank inference only. The database locks the same bank_links row as
// manual saves, checks answered_at and the link generation, then writes.
export async function initializeAnswers(
  student: Student,
  answers: { bills: { bill: string; coveredBy: string; monthlyCents: number | null; dueDay: number | null }[]; setAsideCents: number },
  linkedAt: string,
): Promise<StoreResult<boolean>> {
  const { data, error } = await student.supabase.rpc("initialize_safe_to_spend_answers", {
    p_bills: answers.bills.map((answer) => ({ bill: answer.bill, covered_by: answer.coveredBy, monthly_cents: answer.monthlyCents, due_day: answer.dueDay })),
    p_set_aside_cents: answers.setAsideCents,
    p_linked_at: linkedAt,
  });
  return error ? { ok: false, error } : { ok: true, value: data === true };
}

// The transaction reads live beside their pager (pages.ts); findings.ts reads them from here.
export { recentTransactions } from "./pages";
