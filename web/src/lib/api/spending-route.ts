// Created with Claude Code (2026-12-23). What the spending routes share: the
// signed-in student with a linked bank, and the month's list with safe to
// spend as they are now.
import "server-only";

import { loadMonthSpending, type MonthSpending } from "@/lib/plaid/corrections";
import { plaidConfig } from "@/lib/plaid/config";
import { NO_STORE, notLinked, safeToSpendOff } from "@/lib/plaid/responses";
import { readSafeToSpend } from "@/lib/plaid/store";

import { authenticatedStudent, type Student } from "./auth";
import { databaseError } from "./database";
import { apiError } from "./errors";

export type OpenedSpending = { student: Student; spending: MonthSpending; dailyCents: number | null; leftCents: number | null };

export async function spendingRequest(month: string): Promise<OpenedSpending | Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");
  if (!plaidConfig()) return safeToSpendOff();
  const read = await readSafeToSpend(student);
  if (!read.ok) return databaseError("safe_to_spend_read", read.error);
  if (!read.value.safeToSpend) return notLinked();
  const spending = await loadMonthSpending(student, month, read.value.month);
  if (!spending.ok) return databaseError("month_spending_read", spending.error);
  const plan = read.value.month?.month === month ? read.value.safeToSpend.plan : null;
  return { student, spending: spending.value, dailyCents: plan?.dailyCents ?? null, leftCents: plan?.rollover ? plan.rollover.monthSpendingCents - plan.rollover.spentCents : null };
}

export function spendingResponse({ spending, dailyCents, leftCents }: OpenedSpending): Response {
  const { month, totalCents, available, hasBills, counted, notCounted, moneyIn } = spending;
  const listed = counted.reduce((sum, item) => sum + item.amountCents - item.leftOutCents, 0);
  return Response.json({ month, totalCents, dailyCents, refundsOverCents: Math.max(0, totalCents - listed), leftCents, available, hasBills, counted, notCounted, moneyIn }, { headers: NO_STORE });
}
