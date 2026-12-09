import Anthropic from "@anthropic-ai/sdk";

import { authenticatedStudent } from "@/lib/api/auth";
import { databaseError } from "@/lib/api/database";
import { claimQuota } from "@/lib/api/quota";
import { apiError, parseJson, validationError } from "@/lib/api/errors";
import type { Student } from "@/lib/api/auth";
import { askPennySchema, type PennyReply } from "@/lib/api/penny";
import { askPenny, declined, pennyConfigured } from "@/lib/penny/ask";
import { isCrisis } from "@/lib/penny/crisis";
import { scrubPersonalDetails } from "@/lib/penny/guards";
import { asksAboutSafeToSpend, generalSafeToSpend, yourSafeToSpend } from "@/lib/penny/safe-to-spend";
import { plaidConfig } from "@/lib/plaid/config";
import { loadSafeToSpend } from "@/lib/plaid/store";

// A model call can take a while, with one retry: room for the slowest answer.
export const maxDuration = 60;

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

// What the logs may say about a failed model call: its kind and status, never
// the question or the reply.
function failure(error: unknown) {
  if (error instanceof Anthropic.APIConnectionTimeoutError) return { kind: "timeout" };
  if (error instanceof Anthropic.APIConnectionError) return { kind: "connection" };
  if (error instanceof Anthropic.APIError) return { kind: "api", status: error.status };
  return { kind: "unexpected" };
}

// Why safe to spend is what it is (audit M3), from the student's numbers as
// Your money shows them: read only, the same read as Your money (no Plaid
// call, nothing written). How it works in general when Your money would not
// show them: no bank linked, the questions not answered, or a failed read.
async function safeToSpendReply(student: Student): Promise<PennyReply> {
  if (!plaidConfig()) return generalSafeToSpend(false);
  const loaded = await loadSafeToSpend(student);
  if (!loaded.ok) console.warn(JSON.stringify({ event: "penny_safe_to_spend_read_failed", code: loaded.error.code ?? null }));
  if (!loaded.ok || !loaded.value || !loaded.value.answered) return generalSafeToSpend(true);
  return yourSafeToSpend(loaded.value);
}

// One typed question to Penny (S34). Nothing about it is stored: the daily
// count keeps who and when, and the logs keep only failures' kinds.
export async function POST(request: Request): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");

  const parsed = askPennySchema.safeParse(await parseJson(request));
  if (!parsed.success) return validationError(parsed.error);

  // A student in danger is answered at once, with no limit and no model call.
  if (isCrisis(parsed.data.question)) return Response.json(declined("crisis"), NO_STORE);

  // A question about safe to spend is answered here, with no model call, so
  // it never uses up a typed question.
  if (asksAboutSafeToSpend(parsed.data.question)) return Response.json(await safeToSpendReply(student), NO_STORE);

  // Checked before counting, so a missing key never uses up a question.
  if (!pennyConfigured()) {
    return apiError(503, "penny_unavailable", "Penny can’t answer typed questions right now.");
  }

  // 20 typed questions per student and 300 in all, in any 24 hours, claimed
  // by the server with the service role for the student in the session
  // (20261117110000_security_quotas.sql). Without the service role key
  // nothing is counted, so typed questions are off, as without a model key.
  const claim = await claimQuota("claim_penny_ask", student);
  if (!claim.ok && claim.reason === "not_configured") {
    console.error(JSON.stringify({ event: "penny_not_configured", missing: ["SUPABASE_SERVICE_ROLE_KEY"] }));
    return apiError(503, "penny_unavailable", "Penny can’t answer typed questions right now.");
  }
  if (!claim.ok) return databaseError("penny_ask_claim", { code: claim.code, message: "claim failed" });
  if (claim.data !== "ok") {
    return apiError(429, "penny_limit", "That’s all the typed questions Penny can answer today.", { limit: claim.data });
  }

  try {
    return Response.json(await askPenny(scrubPersonalDetails(parsed.data.question)), NO_STORE);
  } catch (caught) {
    console.error(JSON.stringify({ event: "penny_failed", ...failure(caught) }));
    return apiError(503, "penny_unavailable", "Penny can’t answer typed questions right now.");
  }
}
