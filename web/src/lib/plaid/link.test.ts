// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLink, pendingOAuth } from "./link";
beforeEach(() => sessionStorage.clear());
afterEach(() => { delete window.Plaid; vi.restoreAllMocks(); });
const options = { mode:"create" as const,studentId:"student-1",expiration:"2099-01-01T00:00:00Z" };
describe("OAuth Link continuity", () => {
  it("stores only the Link session and clears it on completion", async () => {
    const destroy=vi.fn();
    window.Plaid={create: config => ({open:()=>config.onSuccess("public-once",{}),destroy})};
    expect(await openLink("link-original",options)).toEqual({kind:"connected",publicToken:"public-once"});
    expect(sessionStorage.getItem("cense.plaid.oauth")).toBeNull();
  });
  it("resumes the original Link token and the full received redirect URI", async () => {
    const create=vi.fn(config => ({open:()=>config.onSuccess("public-once",{}),destroy:vi.fn()}));
    window.Plaid={create};
    const redirect="https://cense.example/safe-to-spend/oauth?oauth_state_id=abc";
    await openLink("link-original",{...options,receivedRedirectUri:redirect});
    expect(create.mock.calls[0][0]).toMatchObject({token:"link-original",receivedRedirectUri:redirect});
  });
  it("rejects missing, expired and malformed saved sessions", () => {
    expect(pendingOAuth()).toBeNull();
    for (const saved of [{token:"x",...options,expiration:"2000-01-01"},{token:"x",...options,mode:"other"},{token:"x",...options,expiration:"not a date"}]) {
      sessionStorage.setItem("cense.plaid.oauth",JSON.stringify(saved));expect(pendingOAuth()).toBeNull();
    }
  });
  it("preserves create/update mode and owner across navigation", () => {
    sessionStorage.setItem("cense.plaid.oauth",JSON.stringify({token:"link-original",...options,mode:"update"}));
    expect(pendingOAuth()).toEqual({token:"link-original",...options,mode:"update"});
  });
});
