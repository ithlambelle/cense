// Created with Claude Code (2026-12-04). What safe to spend v2 reads from the
// student's own transactions, as pure functions the server calls
// (loadSafeToSpend) and the tests check.
import "server-only";

import { countableLeftOut, NO_CORRECTIONS, type Corrections } from "@/lib/budget/corrections";
import { detectRecurringTransactions, incomeGroups, type RecurringTransaction } from "@/lib/budget/recurring";

import { isCounted, type BalanceRow } from "./compute";
import { irregularIncome, paycheckQuestion, probableStreams, type IncomeAnswers, type IrregularIncome, type PaycheckAnswer, type PaycheckQuestion } from "./income-questions";
import { foundBillsFrom, incomeStreams, isSameStream, withPendingPaychecks, type FoundBill, type IncomeStream, type MonthTransaction, type Payment } from "./plan";

// Less history than this (right after linking, before Plaid's first full
// sync) is too little to say there is no paycheck: income is unknown, not
// none. The same three weeks the bank findings wait for (findings.ts).
export const MIN_HISTORY_DAYS = 21;

const DAY_MS = 86_400_000;

// Money in that is never pay, by Plaid's detailed category: a savings
// account's monthly interest (12 cents is not a paycheck), dividends and a
// tax refund. Left out before detection, so safe to spend alone is affected.
export const NOT_PAY = new Set(["INCOME_INTEREST_EARNED", "INCOME_DIVIDENDS", "INCOME_TAX_REFUND"]);

// How far back recentPayments looks: a bill every few months paid up to 10
// days before a due date that is up to 30 days past (plan.ts, RENT_EARLY_DAYS
// and LONG_LATE_DAYS; audit, Dec 8: with 17 days, one paid on its due date
// would look unpaid again 18 days later). Rent's 10 early and 7 late fit
// inside; each bill only looks at payments near its own date.
const PAYMENT_DAYS = 40;

export type IncomeRead = { income: IncomeStream[]; foundBills: FoundBill[]; payments: Payment[]; incomeRead: "ok" | "too_new" };

// The student's posted payments (money out) from the last 40 days, for the
// planner to see a bill already paid.
export function recentPayments(rows: readonly RecurringTransaction[], today: string): Payment[] {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - PAYMENT_DAYS * DAY_MS).toISOString().slice(0, 10);
  return rows
    .filter((row) => !row.pending && row.amount_cents > 0 && row.posted_on >= from && row.posted_on <= today)
    .map((row) => ({ postedOn: row.posted_on, amountCents: row.amount_cents, category: row.category, categoryDetailed: row.category_detailed ?? null }));
}

// The income streams on a schedule, with any paycheck already pending moved
// past, the monthly bills found, and the recent payments, or "too_new" when
// the bank has not sent three weeks yet. Pay is read with the detector's
// lenientIncome, so a late, holiday-shifted, skipped or varying paycheck is
// still pay; interest and dividends never are.
//
// countedAccounts: the Plaid account ids that count toward safe to spend
// (countedAccountIds). Pay into any other account is left out: a direct
// deposit split between checking and savings counted the savings part as
// spending money (audit, Dec 6). Bills are read from every account. Left
// out (null): every account's pay counts.
export function incomeFromTransactions(rows: readonly RecurringTransaction[], today: string, countedAccounts: ReadonlySet<string> | null = null): IncomeRead {
  const payments = recentPayments(rows, today);
  const posted = rows.filter((row) => !row.pending);
  const oldest = posted.reduce<string | null>((min, row) => (min === null || row.posted_on < min ? row.posted_on : min), null);
  if (oldest === null || (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${oldest}T00:00:00Z`)) / DAY_MS < MIN_HISTORY_DAYS) {
    return { income: [], foundBills: [], payments, incomeRead: "too_new" };
  }
  const read = rows.filter((row) => !(row.amount_cents < 0 && NOT_PAY.has(row.category_detailed ?? "")));
  const counts = (accountId: string) => countedAccounts === null || countedAccounts.has(accountId);
  const pending = read.filter((row) => row.pending && row.amount_cents < 0 && (row.category === "INCOME" || row.category === "TRANSFER_IN") && counts(row.account_id));
  // Every row goes to the detector, so a transfer between the student's own
  // accounts is still matched and left out; only the pay it finds is filtered.
  const candidates = detectRecurringTransactions(read, today, { lenientIncome: true });
  const pay = candidates.filter((candidate) => candidate.kind !== "income" || counts(candidate.accountId));
  return { income: withPendingPaychecks(incomeStreams(pay), pending), foundBills: foundBillsFrom(candidates), payments, incomeRead: "ok" };
}

// A payer the student answered about (Profile, "Paychecks you answered",
// Dec 8): the name from today's reading, never stored (null when today's
// reading no longer has the payer), and the account their pay lands in.
export type AnsweredPayer = { key: string; name: string | null; answer: PaycheckAnswer; accountId: string | null };

// What the student's income answers add to the reading (safe to spend v2.1,
// phase 3, income-questions.ts), and the questions to ask.
export type IncomeQuestions = {
  // Money in with no schedule over the last full months: asked about only
  // when no paycheck on a schedule is counted. Null otherwise.
  irregular: IrregularIncome | null;
  // The saved answer to "the least you're sure you'll make in a month".
  leastMonthlyCents: number | null;
  // The one question to ask about a payer now, or null.
  paycheckQuestion: PaycheckQuestion | null;
};

// The income streams with the student's answers applied: a payer they said
// No to is never counted (today, or in the pay found as of the 1st, which the
// caller filters with `rejected`), and the probable streams they said Yes to,
// or told us how often they pay, are counted from their next payday. Also the
// questions to ask. `answers` null: the answers could not be read (the
// migration is not applied yet), so the reading is used as it is and nothing
// is asked. The rows are the same ones incomeFromTransactions read.
//
// leastCountedCents is what the planner counts of "the least you're sure
// you'll make in a month" (audit, Dec 8: an answer saved once counted
// forever, so a student who stopped driving in November was still budgeted
// $980 a month in March). It counts only while money with no schedule is
// still found (irregular), and never above its average now: a slower season
// lowers it at once, and the "No set payday?" card asks the student to update
// the answer (questions keeps the saved answer, for the form). With no money
// in left, nothing: $0, and the usual next step.
export function answeredIncome(
  rows: readonly RecurringTransaction[],
  today: string,
  read: Pick<IncomeRead, "income"> & { incomeRead: IncomeRead["incomeRead"] | "failed" },
  answers: IncomeAnswers | null,
  countedAccounts: ReadonlySet<string> | null = null,
): { income: IncomeStream[]; rejected: ReadonlySet<string>; questions: IncomeQuestions | null; leastCountedCents: number | null; answered: AnsweredPayer[]; askedAccountId: string | null } {
  if (answers === null) return { income: read.income, rejected: new Set(), questions: null, leastCountedCents: null, answered: [], askedAccountId: null };
  const rejected = new Set([...answers.paychecks].filter(([, answer]) => answer === "no").map(([key]) => key));
  const named = (all: readonly { key: string | null; name: string; accountId: string }[]): AnsweredPayer[] =>
    [...answers.paychecks].map(([key, answer]) => {
      const group = all.find((candidate) => candidate.key === key);
      return { key, answer, name: group?.name ?? null, accountId: group?.accountId ?? null };
    });
  // Income not read: nothing is counted (the planner ignores it too).
  if (read.incomeRead !== "ok") return { income: read.income, rejected, questions: { irregular: null, leastMonthlyCents: answers.leastMonthlyCents, paycheckQuestion: null }, leastCountedCents: null, answered: named([]), askedAccountId: null };
  const posted = rows.filter((row) => !row.pending);
  const oldest = posted.reduce<string | null>((min, row) => (min === null || row.posted_on < min ? row.posted_on : min), null);
  const counts = (accountId: string) => countedAccounts === null || countedAccounts.has(accountId);
  const groups = incomeGroups(rows.filter((row) => !(row.amount_cents < 0 && NOT_PAY.has(row.category_detailed ?? ""))), today).filter((group) => counts(group.accountId));
  const detected = new Set(read.income.flatMap((stream) => (stream.key ? [stream.key] : [])));
  const income = [...read.income.filter((stream) => !(stream.key && rejected.has(stream.key))), ...probableStreams(groups, detected, answers.paychecks, today)];
  const irregular = income.length === 0 ? irregularIncome(groups.filter((group) => !(group.key && rejected.has(group.key))), today, oldest) : null;
  const asked = paycheckQuestion(groups, detected, answers.paychecks, today);
  return {
    income,
    rejected,
    questions: {
      irregular,
      leastMonthlyCents: answers.leastMonthlyCents,
      paycheckQuestion: asked,
    },
    leastCountedCents: irregular !== null && answers.leastMonthlyCents !== null ? Math.min(answers.leastMonthlyCents, irregular.averageMonthlyCents) : null,
    answered: named(groups),
    askedAccountId: asked === null ? null : (groups.find((group) => group.key === asked.key)?.accountId ?? null),
  };
}

// The income streams the detector found as of the 1st of today's month
// (plan.ts, step 8): the same reading as incomeFromTransactions, run on the
// rows posted before the 1st, as if it were the 1st. `days` is how far back
// today's reading looks (V2_READ_DAYS): the rows given must reach that far
// before the 1st, so this reading sees the same rows on every day of the
// month and gives the same pace all month. Empty when there was too little
// history then, or no paycheck: today's pace prices the month instead.
export function monthIncomeFromTransactions(rows: readonly RecurringTransaction[], today: string, days: number, countedAccounts: ReadonlySet<string> | null = null): IncomeStream[] {
  const first = `${today.slice(0, 7)}-01`;
  const from = new Date(Date.parse(`${first}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);
  const before = rows.filter((row) => !row.pending && row.posted_on < first && row.posted_on >= from);
  const read = incomeFromTransactions(before, first, countedAccounts);
  return read.incomeRead === "ok" ? read.income : [];
}

// The day each stream counted today began to be counted, when it is not in
// the pay found as of the 1st (plan.ts, step 8, countedFrom; audit, Dec 8):
// the day the student answered about the payer, else the first of the
// payer's deposits this month with which the detector finds it, read again
// as of that day (a new job's third paycheck). Unknown: today, so the days
// already gone are never priced at pay that had not been counted. Streams
// found as of the 1st are left as they are. `rows`: the rows today's reading
// used.
export function withCountedFrom(
  income: readonly IncomeStream[],
  monthIncome: readonly IncomeStream[],
  rows: readonly RecurringTransaction[],
  today: string,
  answeredOn: ReadonlyMap<string, string> = new Map(),
  countedAccounts: ReadonlySet<string> | null = null,
): IncomeStream[] {
  const first = `${today.slice(0, 7)}-01`;
  let groups: ReturnType<typeof incomeGroups> | null = null;
  return income.map((stream) => {
    if (monthIncome.some((then) => isSameStream(then, stream))) return stream;
    const answered = stream.key === undefined ? undefined : answeredOn.get(stream.key);
    if (answered !== undefined) return { ...stream, countedFrom: answered };
    groups ??= incomeGroups(rows.filter((row) => !(row.amount_cents < 0 && NOT_PAY.has(row.category_detailed ?? ""))), today);
    const deposits = groups.find((group) => group.key !== null && group.key === stream.key)?.deposits ?? [];
    const days = [...new Set(deposits.map((deposit) => deposit.date).filter((date) => date >= first && date <= today))].sort();
    const found = days.find((day) => incomeFromTransactions(rows.filter((row) => !row.pending && row.posted_on <= day), day, countedAccounts).income.some((then) => isSameStream(then, stream)));
    return { ...stream, countedFrom: found ?? today };
  });
}

// The Plaid account ids of the accounts that count toward safe to spend, or
// null when an account's id is unknown (a row saved before account ids were
// kept): then which account a paycheck lands in cannot be told, and all pay
// counts, as before.
export function countedAccountIds(accounts: readonly (Pick<BalanceRow, "kind" | "counted"> & { accountId: string | null })[]): ReadonlySet<string> | null {
  if (accounts.some((account) => account.kind !== "card" && !account.accountId)) return null;
  return new Set(accounts.filter((account) => isCounted(account) && account.accountId).map((account) => account.accountId!));
}

// my_transactions() rows (bigint amounts may arrive as strings).
export type MyTransactionRow = {
  // Read once by it across pages (pages.ts, Dec 8).
  transaction_id?: string;
  posted_on: string;
  amount_cents: number | string;
  category: string | null;
  category_detailed: string | null;
  in_spending: boolean;
};

export function monthTransactions(rows: readonly MyTransactionRow[], corrections: Corrections = NO_CORRECTIONS): MonthTransaction[] {
  const left = countableLeftOut(rows, corrections);
  return rows.map((row, index) => ({
    postedOn: row.posted_on,
    amountCents: Number(row.amount_cents),
    category: row.category,
    categoryDetailed: row.category_detailed,
    inSpending: row.in_spending,
    ...(left[index] > 0 ? { leftOutCents: left[index] } : {}),
  }));
}
