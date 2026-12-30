// Created with Claude Code (2026-12-23). What the student says about one of
// their payments: how much of it does not count, or which deposits paid it
// back (PUT), and Undo (DELETE). Both answer the month's list and the new
// safe to spend, so the screen never works either out itself.
import { databaseError } from "@/lib/api/database";
import { apiError, parseJson, validationError } from "@/lib/api/errors";
import { budgetMonthSchema } from "@/lib/api/budget";
import { spendingKeySchema, saveCorrectionSchema } from "@/lib/api/spending";
import { spendingRequest, spendingResponse } from "@/lib/api/spending-route";
import { saveCorrection, undoCorrection, type CorrectionOutcome } from "@/lib/plaid/corrections";

type Params = { params: Promise<{ month: string; key: string }> };

const unavailable = () => apiError(503, "corrections_unavailable", "This isn’t available yet.");
const notFound = () => apiError(404, "payment_not_found", "That payment changed. Close this and open it again.");

async function open(context: Params) {
  const params = await context.params;
  const month = budgetMonthSchema.safeParse(params.month);
  const key = spendingKeySchema.safeParse(params.key);
  if (!month.success || !key.success) return apiError(400, "invalid_request", "Unknown month or payment.");
  const opened = await spendingRequest(month.data);
  if (opened instanceof Response) return opened;
  if (!opened.spending.available) return unavailable();
  return { ...opened, key: key.data };
}

async function answer(outcome: CorrectionOutcome, month: string): Promise<Response> {
  if (!outcome.ok) return databaseError("transaction_correction_save", outcome.error);
  if (outcome.value === "missing") return unavailable();
  if (outcome.value === "not_found") return notFound();
  const after = await spendingRequest(month);
  return after instanceof Response ? after : spendingResponse(after);
}

export async function PUT(request: Request, context: Params): Promise<Response> {
  const opened = await open(context);
  if (opened instanceof Response) return opened;
  const parsed = saveCorrectionSchema.safeParse(await parseJson(request));
  if (!parsed.success) return validationError(parsed.error);
  const { student, spending, key } = opened;
  const item = [...spending.counted, ...spending.notCounted].find((row) => row.key === key);
  const id = spending.ids.get(key);
  if (!item || !id || item.amountCents <= 0) return notFound();
  // A refund already took the rest off.
  const mostCents = item.amountCents - item.refundedCents;
  if (mostCents < 1) return apiError(400, "invalid_request", "That was already refunded.");
  if ("leftOutCents" in parsed.data) {
    if (parsed.data.leftOutCents > mostCents) return apiError(400, "invalid_request", "That’s more than the payment.");
    return answer(await saveCorrection(student, id, { leftOutCents: parsed.data.leftOutCents }), spending.month);
  }
  // Only deposits this list offered: not one already used for another payment.
  const offered = new Set(spending.moneyIn.map((row) => row.key));
  const paidBackBy = [...new Set(parsed.data.paidBackBy)];
  if (paidBackBy.some((deposit) => !offered.has(deposit))) return notFound();
  return answer(await saveCorrection(student, id, { paidBackBy: paidBackBy.map((deposit) => spending.ids.get(deposit)!), mostCents }), spending.month);
}

export async function DELETE(_request: Request, context: Params): Promise<Response> {
  const opened = await open(context);
  if (opened instanceof Response) return opened;
  const id = opened.spending.ids.get(opened.key);
  if (!id) return notFound();
  return answer(await undoCorrection(opened.student, id), opened.spending.month);
}
