// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const router = vi.hoisted(() => ({replace:vi.fn(),refresh:vi.fn()}));
vi.mock("next/navigation",()=>({useRouter:()=>router}));
const plaid=vi.hoisted(()=>({pendingOAuth:vi.fn(),openLink:vi.fn()}));
vi.mock("@/lib/plaid/link",()=>plaid);
const api=vi.hoisted(()=>({linkBank:vi.fn(),refreshBank:vi.fn()}));
vi.mock("@/lib/api-client/safe-to-spend",()=>api);
import { OAuthReturnView } from "./oauth-return-view";
beforeEach(()=>{
  vi.clearAllMocks();window.history.replaceState(null,"","/safe-to-spend/oauth?oauth_state_id=abc");
  plaid.pendingOAuth.mockReturnValue({token:"link-original",mode:"create",studentId:"student-1",expiration:"2099-01-01T00:00:00Z"});
  plaid.openLink.mockResolvedValue({kind:"connected",publicToken:"public-once",institutionId:"ins_1"});
  api.linkBank.mockResolvedValue({kind:"ok"});api.refreshBank.mockResolvedValue({kind:"ok"});
});
describe("OAuth return",()=>{
 it("resumes and exchanges once for a new bank",async()=>{
  render(<OAuthReturnView studentId="student-1"/>);
  await waitFor(()=>expect(api.linkBank).toHaveBeenCalledWith("public-once","ins_1"));
  expect(plaid.openLink).toHaveBeenCalledWith("link-original",expect.objectContaining({receivedRedirectUri:expect.stringContaining("oauth_state_id=abc")}));
  expect(router.replace).toHaveBeenCalledWith("/safe-to-spend/reading");expect(window.location.search).toBe("");
 });
 it("refreshes an update-mode Item without exchanging its token",async()=>{
  plaid.pendingOAuth.mockReturnValue({token:"link-original",mode:"update",studentId:"student-1",expiration:"2099-01-01T00:00:00Z"});
  render(<OAuthReturnView studentId="student-1"/>);
  await waitFor(()=>expect(api.refreshBank).toHaveBeenCalledTimes(1));
  expect(api.linkBank).not.toHaveBeenCalled();expect(router.replace).toHaveBeenCalledWith("/settings/accounts");
 });
 it("goes back to Accounts after another bank, and refreshes only the named bank in update mode",async()=>{
  plaid.pendingOAuth.mockReturnValue({token:"link-original",mode:"create",studentId:"student-1",expiration:"2099-01-01T00:00:00Z",another:true});
  const { unmount } = render(<OAuthReturnView studentId="student-1"/>);
  await waitFor(()=>expect(router.replace).toHaveBeenCalledWith("/settings/accounts"));
  expect(api.linkBank).toHaveBeenCalledTimes(1);
  unmount(); vi.clearAllMocks(); window.history.replaceState(null,"","/safe-to-spend/oauth?oauth_state_id=abc");
  api.refreshBank.mockResolvedValue({kind:"ok"});
  plaid.openLink.mockResolvedValue({kind:"connected",publicToken:"public-once",institutionId:null});
  plaid.pendingOAuth.mockReturnValue({token:"link-original",mode:"update",studentId:"student-1",expiration:"2099-01-01T00:00:00Z",bankId:"11111111-1111-4111-8111-111111111111"});
  render(<OAuthReturnView studentId="student-1"/>);
  await waitFor(()=>expect(api.refreshBank).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111"));
 });
 it("refuses to resume another student's stored session",async()=>{
  render(<OAuthReturnView studentId="other-student"/>);
  expect((await screen.findByRole("alert")).textContent).toContain("expired");
  expect(plaid.openLink).not.toHaveBeenCalled();expect(api.linkBank).not.toHaveBeenCalled();
 });
 it("offers recovery for an expired session",async()=>{
  plaid.pendingOAuth.mockReturnValue(null);render(<OAuthReturnView studentId="student-1"/>);
  expect((await screen.findByRole("link",{name:"Back to Accounts"})).getAttribute("href")).toBe("/settings/accounts");
 });
});
