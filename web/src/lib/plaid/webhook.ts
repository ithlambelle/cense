import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { decodeProtectedHeader, importJWK, jwtVerify } from "jose";
import { webhookVerificationKey } from "./client";
import type { PlaidConfig } from "./config";

// https://plaid.com/docs/api/webhooks/webhook-verification/
// Verify the signature, age and exact raw-body digest before trusting any ID.
export async function verifyBankWebhook(config: PlaidConfig, token: string | null, body: string): Promise<boolean> {
  if (!token || token.length > 4096) return false;
  try {
    const header = decodeProtectedHeader(token);
    if (header.alg !== "ES256" || typeof header.kid !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(header.kid)) return false;
    const fetched = await webhookVerificationKey(config, header.kid);
    if (!fetched.ok || fetched.data.key.kid !== header.kid || fetched.data.key.expired_at !== null) return false;
    const key = await importJWK(fetched.data.key, "ES256");
    const { payload } = await jwtVerify(token, key, { algorithms: ["ES256"], maxTokenAge: "5 min" });
    const digest = payload.request_body_sha256;
    if (typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)) return false;
    return timingSafeEqual(createHash("sha256").update(body).digest(), Buffer.from(digest, "hex"));
  } catch { return false; }
}

export type BankNotice = "updates" | "reconnect" | "relink";
export function bankNotice(payload: { webhook_type: string; webhook_code: string; error?: { error_code: string } | null }): BankNotice | null {
  if (payload.webhook_type === "TRANSACTIONS" && payload.webhook_code === "SYNC_UPDATES_AVAILABLE") return "updates";
  if (payload.webhook_type !== "ITEM") return null;
  if (payload.webhook_code === "USER_PERMISSION_REVOKED") return "reconnect";
  if (["PENDING_DISCONNECT", "PENDING_EXPIRATION", "NEW_ACCOUNTS_AVAILABLE"].includes(payload.webhook_code)) return "reconnect";
  if (payload.webhook_code === "ERROR" && payload.error?.error_code === "ITEM_LOGIN_REQUIRED") return "reconnect";
  if (payload.webhook_code === "USER_ACCOUNT_REVOKED") return "updates";
  return null;
}
