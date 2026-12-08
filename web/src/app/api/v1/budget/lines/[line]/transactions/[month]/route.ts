// Created with Claude Code (2026-12-04). The student's own posted transactions
// behind one line of Your money, This month (US-14): opened only by tapping
// the line (D44). Read with the student's own session; never calls Plaid.
import { authenticatedStudent } from "@/lib/api/auth";
import { budgetLineKeySchema, budgetMonthSchema } from "@/lib/api/budget";
import { databaseError } from "@/lib/api/database";
import { apiError } from "@/lib/api/errors";
import type { LineKey } from "@/lib/budget/lines";
import { loadLineTransactions } from "@/lib/budget/store";
import { plaidConfig } from "@/lib/plaid/config";
import { NO_STORE, notLinked, safeToSpendOff } from "@/lib/plaid/responses";
import { linkStatus } from "@/lib/plaid/store";

type Params = { params: Promise<{ line: string; month: string }> };

export async function GET(_request: Request, context: Params): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");
  if (!plaidConfig()) return safeToSpendOff();

  const { line, month } = await context.params;
  const key = budgetLineKeySchema.safeParse(line);
  if (!key.success) return apiError(400, "invalid_request", "Unknown budget line.");
  const first = budgetMonthSchema.safeParse(month);
  if (!first.success) return apiError(400, "invalid_request", "Use the month's first day, like 2026-11-01.");

  const link = await linkStatus(student);
  if (!link.ok) return databaseError("safe_to_spend_read", link.error);
  if (link.value === null) return notLinked();
  const read = await loadLineTransactions(student, first.data, key.data as LineKey);
  if (!read.ok) return databaseError("line_transactions_read", read.error);
  return Response.json(read.value, { headers: NO_STORE });
}
