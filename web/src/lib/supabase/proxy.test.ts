// Created with Claude Code (2026-12-08). The proxy with the real Supabase
// clients, Supabase Auth answered by a stub: when it says the account no
// longer exists, the session is gone for this render and for the browser, so
// the page's local token check (lib/api/auth.ts) finds no student.
import { createServerClient } from "@supabase/ssr";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { updateSession } from "./proxy";

const URL_BASE = "http://127.0.0.1:54321";
const COOKIE = "sb-127-auth-token";

// A session cookie as @supabase/ssr writes it (base64url of the session).
function sessionCookie(): string {
  const now = Math.floor(Date.now() / 1000);
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const accessToken = `${part({ alg: "ES256", typ: "JWT", kid: "k1" })}.${part({ sub: "student-1", exp: now + 3600, role: "authenticated" })}.c2ln`;
  const session = { access_token: accessToken, refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: now + 3600, user: { id: "student-1" } };
  return `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
}

// Supabase Auth's answer to getUser: a status and body, or unreachable.
function answerUser(answer: { status: number; body: object } | "unreachable") {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      calls.push(url.pathname + url.search);
      if (url.pathname !== "/auth/v1/user") return new Response(null, { status: 204 });
      if (answer === "unreachable") throw new TypeError("fetch failed");
      return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

function signedInRequest() {
  const request = new NextRequest(`http://localhost:3000/home`);
  request.cookies.set(COOKIE, sessionCookie());
  return request;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_BASE);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("updateSession with the real Supabase clients", () => {
  it("clears a deleted account's session from the render and the browser", async () => {
    const calls = answerUser({ status: 403, body: { code: "user_not_found", error_code: "user_not_found", msg: "User from sub claim in JWT does not exist" } });
    const request = signedInRequest();
    const response = await updateSession(request);

    expect(calls).toContain("/auth/v1/logout?scope=local");
    // The render: the request the page reads has no session left.
    expect(request.cookies.get(COOKIE)?.value ?? "").toBe("");
    const page = createServerClient(URL_BASE, "sb_publishable_test", { cookies: { getAll: () => request.cookies.getAll(), setAll: () => {} } });
    const { data } = await page.auth.getClaims();
    expect(data).toBeNull();
    // The browser: the cookie is expired.
    const cleared = response.cookies.get(COOKIE);
    expect(cleared?.value).toBe("");
    expect(cleared?.maxAge).toBe(0);
  });

  it("keeps a good session as it is", async () => {
    const calls = answerUser({ status: 200, body: { id: "student-1", aud: "authenticated", role: "authenticated" } });
    const request = signedInRequest();
    const response = await updateSession(request);
    expect(calls).toEqual(["/auth/v1/user"]);
    expect(request.cookies.get(COOKIE)?.value).toMatch(/^base64-/);
    expect(response.cookies.get(COOKIE)).toBeUndefined();
  });

  it("keeps the session when Supabase Auth cannot be reached, and signs nothing out", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const calls = answerUser("unreachable");
    const request = signedInRequest();
    const response = await updateSession(request);
    expect(calls).not.toContain("/auth/v1/logout?scope=local");
    expect(request.cookies.get(COOKIE)?.value).toMatch(/^base64-/);
    expect(response.cookies.get(COOKIE)).toBeUndefined();
  });
});
