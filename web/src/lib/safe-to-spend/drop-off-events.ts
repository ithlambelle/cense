// Created with Claude Code (2026-12-09). The fixed words behind the drop-off
// events (tracking plan 11): where a student stops between opening Plaid Link
// and using the number on Home. Ben, Dec 9: analytics events are "extremely
// important when we are piloting and onwards", and the bank pilot starts with
// 7 students. Each function here turns what a screen holds into one word from
// a short list, so an event can never carry an amount, a date, a payee, a
// bank's name or an id. Pure, so the catalog, the screens and the tests agree.
import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import { noneCounted } from "@/lib/safe-to-spend/compute";

// What Plaid Link was opened for. reconnect is Plaid's update mode: the same
// bank, signed in again.
export const LINK_PURPOSES = ["first_bank", "another_bank", "reconnect"] as const;
export type LinkPurposeName = (typeof LINK_PURPOSES)[number];

export function linkPurposeOf(options?: { mode: "create" | "update"; another?: boolean }): LinkPurposeName {
  if (options?.mode === "update") return "reconnect";
  return options?.another ? "another_bank" : "first_bank";
}

// Plaid's own exit statuses: the Link screen the student was on when Link
// closed without connecting (https://plaid.com/docs/link/web/#onexit). A word
// Plaid adds later is "other"; no status at all is "none".
const PLAID_EXIT_STATUSES = [
  "requires_questions",
  "requires_selections",
  "requires_code",
  "choose_device",
  "requires_credentials",
  "requires_account_selection",
  "requires_oauth",
  "institution_not_found",
  "institution_not_supported",
] as const;
export const LINK_EXIT_STATUSES = [...PLAID_EXIT_STATUSES, "other", "none"] as const;
export type LinkExitStatus = (typeof LINK_EXIT_STATUSES)[number];

// From Link's onExit metadata. Only the status is read: never the bank the
// student picked, the search they typed or an error's message.
export function linkExitStatus(metadata: unknown): LinkExitStatus {
  const status = (metadata as { status?: unknown } | null | undefined)?.status;
  if (typeof status !== "string" || status === "") return "none";
  return (PLAID_EXIT_STATUSES as readonly string[]).includes(status) ? (status as LinkExitStatus) : "other";
}

// What Home's safe to spend card shows. number is any number: whether it is
// $0, and why, is the student's money and is never sent (students are
// identified by their account id).
export const SAFE_TO_SPEND_STATES = ["number", "none_counted", "setup_unfinished", "reconnect_needed", "relink_needed", "not_linked"] as const;
export type SafeToSpendState = (typeof SAFE_TO_SPEND_STATES)[number];

// The same order as the card's own branches (components/safe-to-spend/home-card.tsx).
export function safeToSpendState(
  safeToSpend: (Pick<SafeToSpend, "status" | "answered"> & { accounts: Parameters<typeof noneCounted>[0] }) | null,
): SafeToSpendState {
  if (safeToSpend === null) return "not_linked";
  if (safeToSpend.status !== "active") return safeToSpend.status;
  if (!safeToSpend.answered) return "setup_unfinished";
  return noneCounted(safeToSpend.accounts) ? "none_counted" : "number";
}

// Where the bank was read again: home is the automatic read when Home's
// numbers are over an hour old; the other two are a tap on Refresh, or the
// read right after the student signed in to their bank again.
export const REFRESH_PLACES = ["home", "your_money", "accounts"] as const;

// Why reading the bank again failed: the API's own error code when it is one
// of these, no_answer when no answer came (offline, timed out), else other.
const REFRESH_API_CODES = ["reconnect_needed", "relink_needed", "bank_unavailable", "not_linked"] as const;
export const REFRESH_FAILURE_REASONS = [...REFRESH_API_CODES, "no_answer", "other"] as const;
export type RefreshFailureReason = (typeof REFRESH_FAILURE_REASONS)[number];

export function refreshFailureReason(code: string | null): RefreshFailureReason {
  if (code === null) return "no_answer";
  return (REFRESH_API_CODES as readonly string[]).includes(code) ? (code as RefreshFailureReason) : "other";
}

// The kind of a Coming up row, from the start of its key (comingUpRow in
// lib/home/coming-up.ts): the rest of a key holds a date, and can hold an
// amount or a name, so only the start is read. A kind of row this list does
// not know yet is "other", so its taps are still counted.
export const COMING_UP_KINDS = ["bill", "payday", "card_statement", "card_due", "other"] as const;
export type ComingUpKind = (typeof COMING_UP_KINDS)[number];

const KIND_BY_KEY_START: readonly (readonly [string, ComingUpKind])[] = [
  ["paycheck-", "payday"],
  ["close-", "card_statement"],
  ["due-", "card_due"],
  ["bill-", "bill"],
];

export function comingUpKind(rowKey: string): ComingUpKind {
  return KIND_BY_KEY_START.find(([start]) => rowKey.startsWith(start))?.[1] ?? "other";
}
