// Created with Claude Code (2026-12-08). Undo an answer about one payer
// (Profile, "Paychecks you answered"; audit, Dec 8: a No was forever). The
// payer may then be asked about and counted again. Answers the payers still
// answered, each named from today's reading (names are never stored).
import { authenticatedStudent } from "@/lib/api/auth";
import { databaseError } from "@/lib/api/database";
import { apiError } from "@/lib/api/errors";
import { payerKeySchema } from "@/lib/api/safe-to-spend";
import { plaidConfig } from "@/lib/plaid/config";
import { deletePaycheckAnswer } from "@/lib/plaid/income-answers";
import { NO_STORE, notLinked, safeToSpendOff } from "@/lib/plaid/responses";
import { readSafeToSpend } from "@/lib/plaid/store";

// 404 not_answered when the student has no answer about that payer; 503
// when the answers cannot be read yet (the migration is not applied).
export async function DELETE(_request: Request, context: { params: Promise<{ key: string }> }): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");
  if (!plaidConfig()) return safeToSpendOff();
  const { key } = await context.params;
  if (!payerKeySchema.safeParse(key).success) return apiError(400, "invalid_request", "Invalid payer key.");

  const before = await readSafeToSpend(student);
  if (!before.ok) return databaseError("safe_to_spend_read", before.error);
  if (!before.value.safeToSpend) return notLinked();
  if (!before.value.safeToSpend.income) return apiError(503, "income_answers_unavailable", "This isn’t available yet.");
  if (!before.value.answered.some((payer) => payer.key === key)) return apiError(404, "not_answered", "That answer is already gone.");

  const deleted = await deletePaycheckAnswer(student, key);
  if (!deleted.ok) return databaseError("paycheck_answer_delete", deleted.error);
  if (deleted.value === "missing") return apiError(503, "income_answers_unavailable", "This isn’t available yet.");

  const after = await readSafeToSpend(student);
  if (!after.ok) return databaseError("safe_to_spend_read", after.error);
  return Response.json({ paychecks: after.value.answered.map(({ key: payer, name, answer }) => ({ key: payer, name, answer })) }, { headers: NO_STORE });
}
