import { z } from "zod";

import { authenticatedStudent } from "@/lib/api/auth";
import { apiError } from "@/lib/api/errors";
import { plaidConfig } from "@/lib/plaid/config";
import { disconnectAnswer, safeToSpendOff } from "@/lib/plaid/responses";
import { removeBankLinksForStudent } from "@/lib/plaid/unlink";

// Room for Plaid's /item/remove, as DELETE /bank-link.
export const maxDuration = 60;

// Created with Claude Code (2026-12-04). Disconnect one of the student's
// banks (Ben, Dec 4: a student may link several), exactly as Disconnect does
// for every bank (DELETE /bank-link): removed at Plaid first, our copy always
// deleted, queued for the daily job when Plaid did not confirm. Its
// transactions, balances and its accounts' choices go; the student's answers
// stay while another bank is linked and go with the last one. 404 when the
// bank is not theirs.
export async function DELETE(_request: Request, context: { params: Promise<{ bankId: string }> }): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");
  const config = plaidConfig();
  if (!config) return safeToSpendOff();
  const { bankId } = await context.params;
  if (!z.uuid().safeParse(bankId).success) return apiError(400, "invalid_request", "Invalid bank ID.");
  return disconnectAnswer(await removeBankLinksForStudent(student, config, bankId));
}
