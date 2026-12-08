import { authenticatedStudent } from "@/lib/api/auth";
import { databaseError } from "@/lib/api/database";
import { apiError, parseJson, validationError } from "@/lib/api/errors";
import { accountCountedSchema } from "@/lib/api/safe-to-spend";
import { plaidConfig } from "@/lib/plaid/config";
import { NO_STORE, notLinked, safeToSpendOff } from "@/lib/plaid/responses";
import { loadSafeToSpend, setAccountCounted } from "@/lib/plaid/store";

// Created with Claude Code (2026-12-04). "Count this account in safe to
// spend" (Settings, Safe to spend; Ben, Dec 4): the student's choice for one
// of their accounts, kept by Plaid's account id so it survives refreshes,
// then safe to spend with it. A card is never a choice (always subtracted):
// 404 not_found, like an account that is not theirs.
export async function PUT(request: Request): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");
  if (!plaidConfig()) return safeToSpendOff();

  const parsed = accountCountedSchema.safeParse(await parseJson(request));
  if (!parsed.success) return validationError(parsed.error);

  const saved = await setAccountCounted(student, parsed.data.accountId, parsed.data.counted);
  if (!saved.ok) return databaseError("account_choice_save", saved.error);
  if (!saved.value) return apiError(404, "not_found", "That account isn’t linked.");

  const loaded = await loadSafeToSpend(student);
  if (!loaded.ok) return databaseError("safe_to_spend_read", loaded.error);
  if (!loaded.value) return notLinked();
  return Response.json(loaded.value, { headers: NO_STORE });
}
