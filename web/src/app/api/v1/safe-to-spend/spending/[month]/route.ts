// Created with Claude Code (2026-12-23). The student's own payments behind
// "Spent so far" for one month, opened only by tapping it (D44): what counts,
// what they left out, and the deposits that could have paid something back.
import { apiError } from "@/lib/api/errors";
import { budgetMonthSchema } from "@/lib/api/budget";
import { spendingRequest, spendingResponse } from "@/lib/api/spending-route";

export async function GET(_request: Request, context: { params: Promise<{ month: string }> }): Promise<Response> {
  const month = budgetMonthSchema.safeParse((await context.params).month);
  if (!month.success) return apiError(400, "invalid_request", "Use the month's first day, like 2026-11-01.");
  const opened = await spendingRequest(month.data);
  return opened instanceof Response ? opened : spendingResponse(opened);
}
