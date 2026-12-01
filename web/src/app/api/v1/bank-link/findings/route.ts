import { authenticatedStudent } from "@/lib/api/auth";
import { databaseError } from "@/lib/api/database";
import { apiError } from "@/lib/api/errors";
import { plaidConfig } from "@/lib/plaid/config";
import { NO_STORE, notLinked, safeToSpendOff } from "@/lib/plaid/responses";
import { loadBankFindings } from "@/lib/safe-to-spend/findings";

export async function POST(): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");
  if (!plaidConfig()) return safeToSpendOff();
  const result = await loadBankFindings(student);
  if (!result.ok) return databaseError("bank_findings_read", result.error);
  if (!result.value) return notLinked();
  return Response.json(result.value, { headers: NO_STORE });
}
