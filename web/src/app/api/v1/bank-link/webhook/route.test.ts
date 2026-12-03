import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only",()=>({}));
const cfg=vi.hoisted(()=>({plaidConfig:vi.fn()}));vi.mock("@/lib/plaid/config",()=>cfg);
const webhook=vi.hoisted(()=>({verifyBankWebhook:vi.fn(),bankNotice:vi.fn()}));vi.mock("@/lib/plaid/webhook",()=>webhook);
const db=vi.hoisted(()=>({rpc:vi.fn(),createServiceClient:vi.fn()}));vi.mock("@/lib/supabase/service",()=>db);
import { POST } from "./route";
const body={webhook_type:"TRANSACTIONS",webhook_code:"SYNC_UPDATES_AVAILABLE",environment:"sandbox",item_id:"owned-item"};
const request=(payload:unknown=body)=>new Request("http://localhost/api/v1/bank-link/webhook",{method:"POST",headers:{"Plaid-Verification":"signed"},body:JSON.stringify(payload)});
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY","test-only");cfg.plaidConfig.mockReturnValue({environment:"sandbox"});webhook.verifyBankWebhook.mockResolvedValue(true);webhook.bankNotice.mockReturnValue("updates");db.createServiceClient.mockReturnValue(db);db.rpc.mockResolvedValue({error:null});});
describe("Plaid webhook route",()=>{
 it("uses only the verified Item ID in the narrow service RPC",async()=>{
  expect((await POST(request({...body,student_id:"attacker-choice"}))).status).toBe(200);
  expect(db.rpc).toHaveBeenCalledWith("apply_plaid_bank_notice",{p_item_id:"owned-item",p_notice:"updates"});
 });
 it("never writes for invalid signatures or a mismatched environment",async()=>{
  webhook.verifyBankWebhook.mockResolvedValueOnce(false);expect((await POST(request())).status).toBe(401);
  expect((await POST(request({...body,environment:"production"}))).status).toBe(400);
  expect(db.rpc).not.toHaveBeenCalled();
 });
 it("bounds bodies before signature-key lookup",async()=>{
  expect((await POST(request({padding:"x".repeat(32769)}))).status).toBe(413);
  expect(webhook.verifyBankWebhook).not.toHaveBeenCalled();expect(db.rpc).not.toHaveBeenCalled();
 });
 it("acknowledges unrelated verified events without a write and retries database failures",async()=>{
  webhook.bankNotice.mockReturnValueOnce(null);expect((await POST(request())).status).toBe(200);expect(db.rpc).not.toHaveBeenCalled();
  db.rpc.mockResolvedValueOnce({error:{code:"08006"}});expect((await POST(request())).status).toBe(503);
 });
});
