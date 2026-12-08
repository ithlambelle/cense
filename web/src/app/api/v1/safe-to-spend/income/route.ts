// Created with Claude Code (2026-12-07). "What's the least you're sure you'll
// make in a month?" (safe to spend v2.1, phase 3): saved, then safe to spend
// with it.
import { authenticatedStudent } from "@/lib/api/auth";
import { databaseError } from "@/lib/api/database";
import { apiError, parseJson, validationError } from "@/lib/api/errors";
import { saveLeastIncomeSchema } from "@/lib/api/safe-to-spend";
import { plaidConfig } from "@/lib/plaid/config";
import { saveLeastIncome } from "@/lib/plaid/income-answers";
import { NO_STORE, notLinked, safeToSpendOff } from "@/lib/plaid/responses";
import { loadSafeToSpend } from "@/lib/plaid/store";
import { aboveAverageLine } from "@/lib/safe-to-spend/copy";

// Ben, Dec 7: the answer may be lowered freely, never set above the 3-month
// average. The average is worked out here from the bank, as the screen shows
// it: the browser's own copy is never trusted. 409 no_irregular_income when
// there is none to answer about (a paycheck on a schedule is counted, or too
// little money in); 409 above_average past it; 503 when the answers cannot
// be saved yet (the migration is not applied).
export async function PUT(request: Request): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");
  if (!plaidConfig()) return safeToSpendOff();

  const parsed = saveLeastIncomeSchema.safeParse(await parseJson(request));
  if (!parsed.success) return validationError(parsed.error);

  const before = await loadSafeToSpend(student);
  if (!before.ok) return databaseError("safe_to_spend_read", before.error);
  if (!before.value) return notLinked();
  const irregular = before.value.income?.irregular ?? null;
  if (!before.value.income) return apiError(503, "income_answers_unavailable", "This isn’t available yet.");
  if (!irregular) return apiError(409, "no_irregular_income", "We found your paycheck, so we count that.");
  if (parsed.data.leastMonthlyCents > irregular.averageMonthlyCents) {
    return apiError(409, "above_average", aboveAverageLine(irregular.averageMonthlyCents));
  }

  const saved = await saveLeastIncome(student, parsed.data.leastMonthlyCents);
  if (!saved.ok) return databaseError("least_income_save", saved.error);
  if (saved.value === "missing") return apiError(503, "income_answers_unavailable", "This isn’t available yet.");
  if (saved.value === "not_linked") return notLinked();

  const loaded = await loadSafeToSpend(student);
  if (!loaded.ok) return databaseError("safe_to_spend_read", loaded.error);
  if (!loaded.value) return notLinked();
  return Response.json(loaded.value, { headers: NO_STORE });
}
