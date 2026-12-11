import "server-only";

import type { Student } from "@/lib/api/auth";
import { creditLimitCentsSchema } from "@/lib/api/credit-limit";
import { findCard } from "@/lib/cards/catalog";
import type { BankCardDetails } from "@/lib/setup/bank-card-details";

import { getLiabilities, type PlaidCreditLiability, type PlaidLiabilities } from "./client";
import { plaidConfig, type PlaidConfig } from "./config";
import { readAccessTokens } from "./store";

// Card dates from the bank (US-15): a linked credit card's statement closing
// day and payment due day, filled into the student's card so its reminders
// plan themselves (the database re-plans them when the days change).
//
// The simple first version, only when it is clearly the same card: the
// student has exactly one approved card in Cense with no days yet, the linked
// bank is that card's bank (its brand, or for a card added by name, the name),
// and the bank has exactly one credit card. Days a student already entered
// are never overwritten. Nothing from Liabilities is stored except the two
// days. Plaid is only asked once there is a card to fill.

export type DueDays = { statementClosingDay: number; paymentDueDay: number };

export type FillOutcome =
  | { kind: "filled"; applicationId: string }
  // Nothing to do, or not clearly the same card.
  | {
      kind: "skipped";
      reason: "not_one_card" | "already_set" | "different_bank" | "no_liabilities" | "not_one_bank_card" | "no_dates";
    }
  | { kind: "plaid"; code: string | null }
  | { kind: "database"; code: string | null };

// Plaid's codes for an Item with no Liabilities to read.
const NO_LIABILITIES = ["PRODUCTS_NOT_SUPPORTED", "NO_LIABILITY_ACCOUNTS", "PRODUCT_NOT_READY", "ADDITIONAL_CONSENT_REQUIRED"];

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function dayOf(date: string | null | undefined): number | null {
  if (!date || !DATE.test(date)) return null;
  const day = Number(date.slice(8, 10));
  return day >= 1 && day <= 31 ? day : null;
}

// The days of the one credit card, "not_one" when there is not exactly one,
// or null when it lacks either date.
export function dueDaysFrom(credit: PlaidCreditLiability[] | null | undefined): DueDays | null | "not_one" {
  if (!credit || credit.length !== 1) return "not_one";
  const statementClosingDay = dayOf(credit[0].last_statement_issue_date);
  const paymentDueDay = dayOf(credit[0].next_payment_due_date);
  if (statementClosingDay === null || paymentDueDay === null) return null;
  return { statementClosingDay, paymentDueDay };
}

const letters = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

// Words in bank names that say nothing about which bank it is.
const GENERIC = new Set(["bank", "banking", "card", "cards", "credit", "online", "financial", "na", "the", "of", "usa"]);

// A name as whole words, each reduced to letters and digits ("U.S. Bank" is
// us, bank).
const wordsOf = (text: string) => text.split(/\s+/).map(letters).filter((word) => word !== "");

// Whether these words appear in the name as whole words, one after another
// ("Bank of America"), or run together as one word, alone or with "bank"
// ("USBank", Citi as "Citibank"). Whole words only, so Citi is not in
// "Citizens Bank".
function hasWords(name: string[], words: string[]): boolean {
  if (words.length === 0) return false;
  for (let start = 0; start + words.length <= name.length; start++) {
    if (words.every((word, i) => name[start + i] === word)) return true;
  }
  const joined = words.join("");
  return name.some((word) => word === joined || word === `${joined}bank`);
}

// Whether the linked bank is this card's bank: the bank's name has the
// catalog card's brand as whole words ("Citibank Online" and Citi, "U.S. Bank"
// and U.S. Bank, but not "Citizens Bank" and Citi), or, for a card added by
// name, the name has the bank's own words ("First Platypus Bank" and "First
// Platypus Visa").
export function sameBank(institutionName: string, card: { card_id: string | null; card_name: string | null }): boolean {
  const bank = wordsOf(institutionName);
  if (bank.length === 0) return false;
  const brand = card.card_id ? findCard(card.card_id)?.brand : undefined;
  if (brand) return hasWords(bank, wordsOf(brand));
  if (!card.card_name) return false;
  const core = bank.filter((word) => !GENERIC.has(word));
  return core.join("").length >= 3 && hasWords(wordsOf(card.card_name), core);
}

type CardRow = {
  id: string;
  card_id: string | null;
  card_name: string | null;
  statement_closing_day: number | null;
  payment_due_day: number | null;
};

export async function fillCardDueDays(
  student: Student,
  config: PlaidConfig,
  item: { accessToken: string; institutionName: string | null },
): Promise<FillOutcome> {
  const cards = await student.supabase
    .from("card_applications")
    .select("id, card_id, card_name, statement_closing_day, payment_due_day")
    .eq("student_id", student.studentId)
    .eq("status", "approved");
  if (cards.error) return { kind: "database", code: cards.error.code ?? null };
  const rows = (cards.data ?? []) as CardRow[];
  if (rows.length !== 1) return { kind: "skipped", reason: "not_one_card" };
  const card = rows[0];
  if (card.statement_closing_day !== null || card.payment_due_day !== null) return { kind: "skipped", reason: "already_set" };
  if (!item.institutionName || !sameBank(item.institutionName, card)) return { kind: "skipped", reason: "different_bank" };

  const read = await getLiabilities(config, item.accessToken);
  if (!read.ok) {
    if (read.kind === "plaid" && NO_LIABILITIES.includes(read.code)) return { kind: "skipped", reason: "no_liabilities" };
    return { kind: "plaid", code: read.kind === "plaid" ? read.code : null };
  }
  const days = dueDaysFrom(read.data.liabilities.credit);
  if (days === "not_one") return { kind: "skipped", reason: "not_one_bank_card" };
  if (days === null) return { kind: "skipped", reason: "no_dates" };

  // Still empty at write time, so a day the student typed meanwhile wins.
  const saved = await student.supabase
    .from("card_applications")
    .update({ statement_closing_day: days.statementClosingDay, payment_due_day: days.paymentDueDay })
    .eq("id", card.id)
    .eq("student_id", student.studentId)
    .is("statement_closing_day", null)
    .is("payment_due_day", null)
    .select("id");
  if (saved.error) return { kind: "database", code: saved.error.code ?? null };
  if (!saved.data || saved.data.length === 0) return { kind: "skipped", reason: "already_set" };
  return { kind: "filled", applicationId: card.id };
}

// Created with Claude Code (2026-12-09). Card details from the bank, part 2:
// the same card's days read again when the student opens the payment
// reminder screen, so it can show them as coming from the bank and, where the
// student typed a different day, offer the bank's (Figma N2, 821:8640). The
// answer goes to that one screen and is never stored: only what the student
// then saves is, in the columns the card already has. The match is the rule
// above, unchanged: exactly one approved card in Cense, one linked bank that
// is that card's bank, and exactly one credit card there. Days already saved
// do not stop the read, because the offer is for them.

// Off until the privacy policy says the credit limit is read from the bank
// (only Ben changes that page). While off, the limit is not asked for from
// Plaid's answer at all and every answer here has creditLimitCents null.
export const BANK_CREDIT_LIMIT = false;

// The one credit card's days and limit, each on its own (a bank may give a
// due date and no statement date). "not_one" when there is not exactly one
// card, null when it gives none of the three. The limit must be one the API
// would accept from a student ($1 to $100,000).
export function cardDetailsFrom(data: PlaidLiabilities): BankCardDetails | null | "not_one" {
  const credit = data.liabilities.credit;
  if (!credit || credit.length !== 1) return "not_one";
  const statementClosingDay = dayOf(credit[0].last_statement_issue_date);
  const paymentDueDay = dayOf(credit[0].next_payment_due_date);
  const limit = data.accounts?.find((account) => account.account_id === credit[0].account_id)?.balances.limit;
  const cents = typeof limit === "number" && Number.isFinite(limit) ? Math.round(limit * 100) : null;
  const creditLimitCents = cents !== null && creditLimitCentsSchema.safeParse(cents).success ? cents : null;
  if (statementClosingDay === null && paymentDueDay === null && creditLimitCents === null) return null;
  return { statementClosingDay, paymentDueDay, creditLimitCents };
}

export type BankDetailsOutcome =
  | { kind: "found"; details: BankCardDetails }
  // Nothing to show, or not clearly the same card.
  | {
      kind: "skipped";
      reason:
        | "not_one_card"
        | "different_bank"
        | "several_banks"
        | "bank_not_ready"
        | "token_unreadable"
        | "no_liabilities"
        | "not_one_bank_card"
        | "no_dates";
    }
  | { kind: "plaid"; code: string | null }
  | { kind: "database"; code: string | null };

export async function readCardBankDetails(
  student: Student,
  config: PlaidConfig,
  applicationId: string,
  withLimit: boolean = BANK_CREDIT_LIMIT,
): Promise<BankDetailsOutcome> {
  const [cards, banks] = await Promise.all([
    student.supabase.from("card_applications").select("id, card_id, card_name").eq("student_id", student.studentId).eq("status", "approved"),
    student.supabase.from("bank_items").select("id, institution_name, status").eq("student_id", student.studentId),
  ]);
  if (cards.error) return { kind: "database", code: cards.error.code ?? null };
  if (banks.error) return { kind: "database", code: banks.error.code ?? null };
  const rows = (cards.data ?? []) as Pick<CardRow, "id" | "card_id" | "card_name">[];
  if (rows.length !== 1 || rows[0].id !== applicationId) return { kind: "skipped", reason: "not_one_card" };
  const matching = ((banks.data ?? []) as { id: string; institution_name: string | null; status: string }[]).filter(
    (bank) => bank.institution_name && sameBank(bank.institution_name, rows[0]),
  );
  if (matching.length === 0) return { kind: "skipped", reason: "different_bank" };
  if (matching.length > 1) return { kind: "skipped", reason: "several_banks" };
  // The bank wants a new sign-in or a new link: Plaid would only refuse.
  if (matching[0].status !== "active") return { kind: "skipped", reason: "bank_not_ready" };

  const tokens = await readAccessTokens(student, config);
  if (!tokens.ok) return { kind: "database", code: tokens.error.code ?? null };
  const item = tokens.value.find((entry) => entry.bankId === matching[0].id);
  if (!item || item.kind !== "token") return { kind: "skipped", reason: "token_unreadable" };

  const read = await getLiabilities(config, item.accessToken, withLimit);
  if (!read.ok) {
    if (read.kind === "plaid" && NO_LIABILITIES.includes(read.code)) return { kind: "skipped", reason: "no_liabilities" };
    return { kind: "plaid", code: read.kind === "plaid" ? read.code : null };
  }
  const details = cardDetailsFrom(withLimit ? read.data : { liabilities: read.data.liabilities });
  if (details === "not_one") return { kind: "skipped", reason: "not_one_bank_card" };
  if (details === null) return { kind: "skipped", reason: "no_dates" };
  return { kind: "found", details };
}

// How long the screen waits for the bank before opening without it.
const SCREEN_WAIT_MS = 2500;

// For the payment reminder screen: the bank's answer, or null when there is
// none, Plaid is off, or the bank is slow. Best effort: it never fails the
// screen, which then opens as it always has. A failure logs its kind and code
// only, never a day, a limit or an account.
export async function loadCardBankDetails(student: Student, applicationId: string, config: PlaidConfig | null = plaidConfig()): Promise<BankCardDetails | null> {
  if (!config) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const outcome = await Promise.race([
      readCardBankDetails(student, config, applicationId),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), SCREEN_WAIT_MS);
      }),
    ]);
    if (outcome === null) return null;
    if (outcome.kind === "plaid" || outcome.kind === "database") {
      console.error(JSON.stringify({ event: "plaid_card_details_failed", kind: outcome.kind, code: outcome.code }));
    }
    return outcome.kind === "found" ? outcome.details : null;
  } catch {
    console.error(JSON.stringify({ event: "plaid_card_details_failed", kind: "unexpected", code: null }));
    return null;
  } finally {
    clearTimeout(timer);
  }
}
