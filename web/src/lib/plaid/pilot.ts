import "server-only";

import type { Student } from "@/lib/api/auth";

import type { PlaidConfig } from "./config";
import type { StoreResult } from "./store";

// Created with Claude Code (2026-11-25). The production pilot's limits
// (supabase/migrations/20261125120000_plaid_pilot.sql): only students on the
// allowlist may link a real bank, each within their own allowance, and the
// app never makes more production Items than the budget the team set. Every
// number lives in the database, set by hand, so nothing the browser sends can
// change them. In the sandbox everything is open without asking the
// database: everyone may link a test bank, and test Items are free. Every
// call uses the student's own session, like the rest of lib/plaid.

// "open": may link a new bank. "full": in the pilot, but no new bank (their
// allowance or the budget is used; signing in to a bank already linked still
// works). "none": not in the pilot, so no Link at all.
export type LinkAccess = "open" | "full" | "none";

export async function linkAccess(student: Student, config: PlaidConfig): Promise<StoreResult<LinkAccess>> {
  if (config.environment === "sandbox") return { ok: true, value: "open" };
  const { data, error } = await student.supabase.rpc("plaid_pilot_access");
  if (error) return { ok: false, error };
  return { ok: true, value: data === "open" || data === "full" ? data : "none" };
}

// Takes one slot right before a public token exchange, for the bank Link
// says the student picked (null when it named none). "full": the student's
// allowance or the budget is used up. The database also refuses, taking
// nothing, a bank the student already has or is linking in another Link
// session at the same moment ("already_linked"), and a student at 10 banks
// ("bank_limit"), under the same lock as saving a link
// (claim_plaid_bank_slot, 20261204150000). A slot is never given back, even
// when the exchange then fails: Plaid counts every production access token,
// so losing a slot is the safe mistake and going over the limit is not.
export type SlotClaim = "claimed" | "full" | "already_linked" | "bank_limit";

export async function claimItemSlot(student: Student, config: PlaidConfig, institutionId: string | null): Promise<StoreResult<SlotClaim>> {
  if (config.environment === "sandbox") return { ok: true, value: "claimed" };
  const { data, error } = await student.supabase.rpc("claim_plaid_bank_slot", { p_institution_id: institutionId });
  if (error) return { ok: false, error };
  return { ok: true, value: data === "claimed" || data === "already_linked" || data === "bank_limit" ? data : "full" };
}
