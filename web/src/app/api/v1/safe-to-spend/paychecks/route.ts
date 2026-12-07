// Created with Claude Code (2026-12-07). An answer about one payer (safe to
// spend v2.1, phase 3): "Is this your paycheck?" yes or no, or how often a new
// job pays. Saved, then safe to spend with it.
import { authenticatedStudent } from "@/lib/api/auth";
import { databaseError } from "@/lib/api/database";
import { apiError, parseJson, validationError } from "@/lib/api/errors";
import { savePaycheckAnswerSchema } from "@/lib/api/safe-to-spend";
import { plaidConfig } from "@/lib/plaid/config";
import { savePaycheckAnswer } from "@/lib/plaid/income-answers";
import { NO_STORE, notLinked, safeToSpendOff } from "@/lib/plaid/responses";
import { loadSafeToSpend, readSafeToSpend } from "@/lib/plaid/store";

// Only the question the student was shown is answered: the key must be the
// one asked now, and the answer must fit it (yes or no to "Is this your
// paycheck?", a frequency to "How often are you paid?"). 409 not_asked
// otherwise (asked on another device, or the bank changed); 503 when the
// answers cannot be saved yet (the migration is not applied).
export async function PUT(request: Request): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");
  if (!plaidConfig()) return safeToSpendOff();

  const parsed = savePaycheckAnswerSchema.safeParse(await parseJson(request));
  if (!parsed.success) return validationError(parsed.error);

  const before = await readSafeToSpend(student);
  if (!before.ok) return databaseError("safe_to_spend_read", before.error);
  if (!before.value.safeToSpend) return notLinked();
  if (!before.value.safeToSpend.income) return apiError(503, "income_answers_unavailable", "This isn’t available yet.");
  const asked = before.value.safeToSpend.income.paycheckQuestion;
  const { key, answer } = parsed.data;
  const fits = asked !== null && asked.key === key && (asked.kind === "confirm" ? answer === "yes" || answer === "no" : answer !== "yes" && answer !== "no");
  if (!fits) return apiError(409, "not_asked", "That question has changed. Refresh and try again.");

  // With the bank the payer's pay lands in, so only that bank's disconnect takes it (Dec 8).
  const saved = await savePaycheckAnswer(student, key, answer, before.value.askedBankId);
  if (!saved.ok) return databaseError("paycheck_answer_save", saved.error);
  if (saved.value === "missing") return apiError(503, "income_answers_unavailable", "This isn’t available yet.");
  if (saved.value === "not_linked") return notLinked();

  const loaded = await loadSafeToSpend(student);
  if (!loaded.ok) return databaseError("safe_to_spend_read", loaded.error);
  if (!loaded.value) return notLinked();
  return Response.json(loaded.value, { headers: NO_STORE });
}
