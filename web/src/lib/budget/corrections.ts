// Created with Claude Code (2026-12-23). What a student said does not count
// as spending, as pure functions (US-14). A bank cannot tell that a friend
// paid back their share of a dinner, so the student says so: a part of one
// payment is left out, and the deposits that paid it back stop counting as
// money in, so neither side is counted twice.
import { isBucketMove } from "./bucket-move";
import { censeCategory, type DetailedTotal } from "./categories";
import { transactionName, type MonthTransactionRow } from "./line-transactions";
import type { SpendingPart } from "@/lib/safe-to-spend/plan";

// By transaction id: how many cents of it do not count, whichever way it
// went, and on a deposit the payment it paid back.
export type Correction = { leftOutCents: number; forId: string | null };
export type Corrections = ReadonlyMap<string, Correction>;
export const NO_CORRECTIONS: Corrections = new Map();

type Row = { transaction_id?: string; amount_cents: number | string };

export function leftOutCents(row: Row, corrections: Corrections): number {
  const left = row.transaction_id === undefined ? 0 : (corrections.get(row.transaction_id)?.leftOutCents ?? 0);
  return Math.min(left, Math.abs(Number(row.amount_cents)));
}

// The rows with what was left out taken off, and those left out in full gone.
// `lefts`: what to take off each row, when not simply what was saved.
export function withoutLeftOut<T extends Row>(rows: readonly T[], corrections: Corrections, lefts?: readonly number[]): T[] {
  if (corrections.size === 0) return [...rows];
  return rows.flatMap((row, index) => {
    const left = lefts?.[index] ?? leftOutCents(row, corrections);
    if (left === 0) return [row];
    const cents = Number(row.amount_cents);
    return left === Math.abs(cents) ? [] : [{ ...row, amount_cents: cents > 0 ? cents - left : cents + left }];
  });
}

type RefundRow = Row & { posted_on: string; merchant_name?: string | null; category: string | null; category_detailed: string | null; in_spending: boolean };

// The first word of a store's name, so "Uniqlo" and "UNIQLO Online" are one.
function storeOf(row: RefundRow): string | null {
  const words = (row.merchant_name ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.find((word) => word !== "the") ?? null;
}

// How much of each payment the month's own refunds already gave back, in the
// rows' order. A refund belongs to earlier purchases in its category: the
// same store's (one of exactly its amount first, then the latest, until it is
// used up), else any store's one purchase of exactly its amount. A move between
// savings buckets is not spending, so it is neither.
export function refundedCents(rows: readonly RefundRow[]): number[] {
  const refunded = rows.map(() => 0);
  const refunds = rows.filter((row) => row.in_spending && Number(row.amount_cents) < 0).sort((a, b) => a.posted_on.localeCompare(b.posted_on));
  for (const refund of refunds) {
    const key = censeCategory(refund.category, refund.category_detailed);
    if (refund.category === null || key === null || refund.category === "INCOME" || refund.category.startsWith("TRANSFER")) continue;
    let back = -Number(refund.amount_cents);
    const store = storeOf(refund);
    const left = (index: number) => Number(rows[index].amount_cents) - refunded[index];
    const open = rows
      .map((_, index) => index)
      .filter((index) => rows[index].in_spending && left(index) > 0 && rows[index].posted_on <= refund.posted_on && censeCategory(rows[index].category, rows[index].category_detailed) === key)
      .sort((a, b) => Number(left(b) === back) - Number(left(a) === back) || rows[b].posted_on.localeCompare(rows[a].posted_on));
    const same = store === null ? [] : open.filter((index) => storeOf(rows[index]) === store);
    for (const index of same.length > 0 ? same : open.filter((index) => left(index) === back).slice(0, 1)) {
      const part = Math.min(back, left(index));
      refunded[index] += part;
      back -= part;
      if (back === 0) break;
    }
  }
  return refunded;
}

// What the student left out of each row, never more than its refunds left of
// it: a jacket returned and also left out comes off once, not twice.
export function countableLeftOut(rows: readonly RefundRow[], corrections: Corrections): number[] {
  if (corrections.size === 0) return rows.map(() => 0);
  const refunded = refundedCents(rows);
  return rows.map((row, index) => Math.min(leftOutCents(row, corrections), Math.max(0, Math.abs(Number(row.amount_cents)) - refunded[index])));
}

// spending_by_detailed_category() takes off all that was saved. What refunds
// had already given back of it is put back here, so a line, the payments
// behind it and the list all say the same.
export function refundedTwice(rows: readonly RefundRow[], corrections: Corrections): DetailedTotal[] {
  const lefts = countableLeftOut(rows, corrections);
  return rows.flatMap((row, index) => {
    const twice = row.in_spending && Number(row.amount_cents) > 0 ? leftOutCents(row, corrections) - lefts[index] : 0;
    return twice > 0 ? [{ category: row.category, categoryDetailed: row.category_detailed, outCents: twice, inCents: 0 }] : [];
  });
}

// What was taken off the totals, to add back when asking what the bank showed.
// A $1,200 rent payment half paid back still shows that the rent was paid.
export function takenOff(rows: readonly RefundRow[], corrections: Corrections): DetailedTotal[] {
  const lefts = countableLeftOut(rows, corrections);
  return rows.flatMap((row, index) =>
    row.in_spending && Number(row.amount_cents) > 0 && lefts[index] > 0 ? [{ category: row.category, categoryDetailed: row.category_detailed, outCents: lefts[index], inCents: 0 }] : [],
  );
}

// corrected: the student left some of it out, so it can be undone, even when a
// refund has since given it all back.
// refundedCents: what a refund in the list already gave back of it, so the
// most a student can leave out is the rest.
export type SpendingItem = { key: string; postedOn: string; name: string; amountCents: number; leftOutCents: number; refundedCents: number; corrected: boolean };
// likely: it came by a payment app or counts as income, so it may be a
// friend's. Any other is offered but never ticked for the student.
export type MoneyIn = { key: string; postedOn: string; name: string; amountCents: number; likely: boolean };
export type SpendingLists = { counted: SpendingItem[]; notCounted: SpendingItem[]; moneyIn: MoneyIn[] };

// Money in that never pays a friend's share back: the student's own savings
// and investments, and borrowed money.
const NEVER_A_PAYBACK = new Set(["TRANSFER_IN_SAVINGS", "TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS", "TRANSFER_IN_CASH_ADVANCES_AND_LOANS"]);
// A transfer the bank says came from the student's own account: the "from"
// half of plaid.names_own_account (20261116000000), but whole words, so not
// "FROM SAVANNAH".
const OWN_ACCOUNT = /\bfrom\s+(?:my\s+)?(?:(?:chk|checking|sav|savings|acct|account|brokerage)\b|x+\d|\*+\d|#\d)/i;
const PAYMENT_APP = /\b(?:venmo|zelle|cash ?app|paypal|apple cash)\b/i;
const DAY_MS = 86_400_000;

function isOwnTransfer(row: MonthTransactionRow, rows: readonly MonthTransactionRow[]): boolean {
  if (OWN_ACCOUNT.test(row.description ?? "") || OWN_ACCOUNT.test(row.merchant_name ?? "")) return true;
  // A payment app's deposit is a friend's, whatever else moved that week.
  if (PAYMENT_APP.test(`${row.merchant_name ?? ""} ${row.description ?? ""}`)) return false;
  // The same amount out within 3 days that the database says is not spending:
  // the other half of a move between their accounts.
  return rows.some((out) => out.category === "TRANSFER_OUT" && !out.in_spending && Number(out.amount_cents) === -Number(row.amount_cents) && Math.abs(Date.parse(out.posted_on) - Date.parse(row.posted_on)) <= 3 * DAY_MS);
}

// The lists behind "Spent so far": what counts, what the student left out,
// and the deposits that could have paid something back. `parts` is
// monthSpending()'s, one per row; `later` is the next month's rows, whose
// deposits can pay back this month's. `keyOf` never gives out a bank's id.
export function spendingLists(rows: readonly MonthTransactionRow[], parts: readonly SpendingPart[], corrections: Corrections, keyOf: (id: string) => string, later: readonly MonthTransactionRow[] = []): SpendingLists {
  const counted: SpendingItem[] = [];
  const notCounted: SpendingItem[] = [];
  const refunded = refundedCents(rows);
  const left = countableLeftOut(rows, corrections);
  for (const [index, row] of rows.entries()) {
    const amountCents = Number(row.amount_cents);
    if (amountCents < 0 && parts[index] !== "counted") continue;
    // What is left of a bill a roommate paid half of is a bill, so it is not
    // counted here, but the student can still undo their half.
    const list = parts[index] === "counted" ? counted : left[index] > 0 ? notCounted : null;
    list?.push({
      key: keyOf(row.transaction_id),
      postedOn: row.posted_on,
      name: transactionName(row, censeCategory(row.category, row.category_detailed) ?? "other"),
      amountCents,
      leftOutCents: amountCents > 0 ? left[index] : 0,
      refundedCents: refunded[index],
      corrected: amountCents > 0 && leftOutCents(row, corrections) > 0,
    });
  }
  const all = [...later, ...rows];
  const moneyIn = all
    .filter((row) => Number(row.amount_cents) < 0 && row.category === "TRANSFER_IN" && !NEVER_A_PAYBACK.has(row.category_detailed ?? "") && !isBucketMove(row.description) && !corrections.has(row.transaction_id) && !isOwnTransfer(row, all))
    .map((row) => {
      const name = row.merchant_name?.trim() || row.description?.trim() || "Money in";
      return { key: keyOf(row.transaction_id), postedOn: row.posted_on, name, amountCents: -Number(row.amount_cents), likely: row.in_income || PAYMENT_APP.test(`${name} ${row.description ?? ""}`) };
    });
  return { counted, notCounted, moneyIn };
}
