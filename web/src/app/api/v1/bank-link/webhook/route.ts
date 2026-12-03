import { z } from "zod";
import { apiError } from "@/lib/api/errors";
import { plaidConfig } from "@/lib/plaid/config";
import { NO_STORE } from "@/lib/plaid/responses";
import { bankNotice, verifyBankWebhook } from "@/lib/plaid/webhook";
import { createServiceClient } from "@/lib/supabase/service";

export const runtime = "nodejs";
const payloadSchema = z.object({
  webhook_type: z.string(), webhook_code: z.string(), item_id: z.string().min(1).max(200),
  environment: z.enum(["sandbox", "production"]), error: z.object({ error_code: z.string() }).nullable().optional(),
});
export async function POST(request: Request) {
  const config = plaidConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!config || !serviceKey) return apiError(503, "webhook_unavailable", "Bank updates are unavailable.");
  // Bounded streaming read, including bodies without Content-Length.
  const reader = request.body?.getReader();
  if (!reader) return apiError(400, "invalid_webhook", "Invalid bank update.");
  const chunks: Uint8Array[] = []; let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 32_768) { await reader.cancel(); return apiError(413, "webhook_too_large", "Bank update is too large."); }
    chunks.push(value);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!await verifyBankWebhook(config, request.headers.get("plaid-verification"), raw)) return apiError(401, "invalid_webhook", "Invalid bank update.");
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return apiError(400, "invalid_webhook", "Invalid bank update."); }
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success || parsed.data.environment !== config.environment) return apiError(400, "invalid_webhook", "Invalid bank update.");
  const notice = bankNotice(parsed.data);
  if (notice) {
    // Only this narrowly scoped function may resolve a verified Item to its
    // student. No student ID or token is accepted from the webhook body.
    const { error } = await createServiceClient(serviceKey).rpc("apply_plaid_bank_notice", { p_item_id: parsed.data.item_id, p_notice: notice });
    if (error) return apiError(503, "webhook_unavailable", "Bank updates are unavailable.");
  }
  return Response.json({ received: true }, { headers: NO_STORE });
}
