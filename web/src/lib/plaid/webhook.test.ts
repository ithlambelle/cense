import { createHash } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const client = vi.hoisted(() => ({ webhookVerificationKey: vi.fn() }));
vi.mock("./client", () => client);
import { bankNotice, verifyBankWebhook } from "./webhook";
import type { PlaidConfig } from "./config";
const config = {} as PlaidConfig;
const body = '{"webhook_type":"ITEM","webhook_code":"PENDING_DISCONNECT"}';
const pair = await generateKeyPair("ES256");
const key = { ...await exportJWK(pair.publicKey), alg: "ES256", kid: "test-key", use: "sig", expired_at: null };
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
async function sign(age = 0, digest = hash(body)) {
  return new SignJWT({ request_body_sha256: digest }).setProtectedHeader({ alg: "ES256", kid: "test-key" })
    .setIssuedAt(Math.floor(Date.now()/1000)-age).sign(pair.privateKey);
}
beforeEach(() => client.webhookVerificationKey.mockResolvedValue({ ok: true, data: { key } }));
describe("Plaid webhook verification", () => {
  it("accepts the real ES256 signature and exact raw-body digest", async () => {
    expect(await verifyBankWebhook(config, await sign(), body)).toBe(true);
  });
  it("rejects changed bodies, old/future tokens, bad digests and missing signatures", async () => {
    expect(await verifyBankWebhook(config, await sign(), body+' ')).toBe(false);
    expect(await verifyBankWebhook(config, await sign(301), body)).toBe(false);
    expect(await verifyBankWebhook(config, await sign(-60), body)).toBe(false);
    expect(await verifyBankWebhook(config, await sign(0,"bad"), body)).toBe(false);
    expect(await verifyBankWebhook(config, null, body)).toBe(false);
  });
  it("rejects a valid signature under the wrong key and expired keys", async () => {
    const other = await generateKeyPair("ES256");
    client.webhookVerificationKey.mockResolvedValueOnce({ ok: true, data: { key: { ...key, ...await exportJWK(other.publicKey) } } });
    expect(await verifyBankWebhook(config, await sign(), body)).toBe(false);
    client.webhookVerificationKey.mockResolvedValueOnce({ ok: true, data: { key: { ...key, expired_at: 1 } } });
    expect(await verifyBankWebhook(config, await sign(), body)).toBe(false);
  });
  it("does not fetch a key for unsigned or wrong-algorithm tokens", async () => {
    client.webhookVerificationKey.mockClear();
    const unsigned=Buffer.from(JSON.stringify({alg:"none",kid:"test-key"})).toString("base64url")+'.e30.';
    expect(await verifyBankWebhook(config,unsigned,body)).toBe(false);
    expect(client.webhookVerificationKey).not.toHaveBeenCalled();
  });
  it.each(["PENDING_DISCONNECT","PENDING_EXPIRATION","NEW_ACCOUNTS_AVAILABLE"])("asks for update mode on %s", webhook_code => {
    expect(bankNotice({webhook_type:"ITEM",webhook_code})).toBe("reconnect");
  });
  it("handles revoked access and ready transactions without accepting unrelated events", () => {
    expect(bankNotice({webhook_type:"ITEM",webhook_code:"USER_PERMISSION_REVOKED"})).toBe("reconnect");
    expect(bankNotice({webhook_type:"TRANSACTIONS",webhook_code:"SYNC_UPDATES_AVAILABLE"})).toBe("updates");
    expect(bankNotice({webhook_type:"ITEM",webhook_code:"ERROR",error:{error_code:"ITEM_LOGIN_REQUIRED"}})).toBe("reconnect");
    expect(bankNotice({webhook_type:"ITEM",webhook_code:"UNRECOGNIZED"})).toBeNull();
  });
});
