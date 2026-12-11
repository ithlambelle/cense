import { readdirSync } from "node:fs";
import { join } from "node:path";

import { unstable_doesMiddlewareMatch, unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const updateSession = vi.hoisted(() => vi.fn(async () => new Response("session")));
vi.mock("@/lib/supabase/proxy", () => ({ updateSession }));

import nextConfig from "../next.config";

import { config, proxy } from "./proxy";

const SECRET_HEADERS = {
  cookie: "sb-127-auth-token=ACCESS; sb-127-auth-token.0=REFRESH",
  authorization: "Bearer TOKEN",
  referer: "https://censefinance.com/denied/plan?application=1",
};

describe("proxy", () => {
  it("forwards only the allowed headers on analytics requests, and skips the session refresh", async () => {
    const request = new NextRequest("https://censefinance.com/rx/e/?ip=0", {
      method: "POST",
      headers: { ...SECRET_HEADERS, "content-type": "text/plain", "user-agent": "test-agent", "x-forwarded-for": "203.0.113.9" },
    });
    const response = await proxy(request);
    expect(updateSession).not.toHaveBeenCalled();
    // Next lists the request headers it will forward in x-middleware-override-headers.
    const forwarded = (response.headers.get("x-middleware-override-headers") ?? "").split(",").sort();
    expect(forwarded).toEqual(["content-type", "user-agent"]);
    expect(response.headers.get("x-middleware-request-user-agent")).toBe("test-agent");
    expect(response.headers.get("x-middleware-request-x-forwarded-for")).toBeNull();
  });

  it("matches analytics paths, including ones that end in an image extension", () => {
    for (const url of ["/rx", "/rx/e/", "/rx/static/array.js", "/rx/static/x.png", "/rx/x.svg"]) {
      expect(unstable_doesMiddlewareMatch({ config, url }), url).toBe(true);
    }
  });

  it("filters headers on the exact analytics root too", async () => {
    const response = await proxy(new NextRequest("https://censefinance.com/rx", { headers: SECRET_HEADERS }));
    expect(response.headers.get("x-middleware-override-headers")).toBe("");
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("redirects a trailing slash on app pages, keeping the query", async () => {
    const response = await proxy(new NextRequest("https://censefinance.com/cards/?a=1"));
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe("https://censefinance.com/cards?a=1");
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("refreshes the session on other requests", async () => {
    await proxy(new NextRequest("https://censefinance.com/home"));
    expect(updateSession).toHaveBeenCalledOnce();
  });

  it("gives every page a CSP with a fresh nonce, on the request for Next.js and on the response for the browser", async () => {
    updateSession.mockClear();
    const nonceOf = (policy: string | null) => policy?.match(/'nonce-([^']+)'/)?.[1];
    const first = await proxy(new NextRequest("https://censefinance.com/home"));
    const second = await proxy(new NextRequest("https://censefinance.com/home"));
    const forwarded = (updateSession.mock.calls[0] as unknown as [NextRequest])[0].headers.get("content-security-policy");
    const sent = first.headers.get("content-security-policy");
    expect(nonceOf(sent)).toBeTruthy();
    // The request carries the whole policy, so Next.js finds the same nonce.
    expect(nonceOf(forwarded)).toBe(nonceOf(sent));
    expect(forwarded).toContain("default-src 'self'");
    expect(nonceOf(second.headers.get("content-security-policy"))).not.toBe(nonceOf(sent));
    expect(sent).toContain("frame-ancestors 'none'");
    expect(sent).toContain("report-uri /api/v1/csp-report");
  });

  it("leaves API routes' own CSP alone (the unsubscribe page sets a stricter one)", async () => {
    const strict = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'";
    updateSession.mockImplementationOnce(async () => new Response("page", { headers: { "content-security-policy": strict } }));
    const response = await proxy(new NextRequest("https://censefinance.com/api/v1/reminders/unsubscribe?token=x"));
    expect(response.headers.get("content-security-policy")).toBe(strict);
    expect(response.headers.get("content-security-policy-report-only")).toBeNull();
    const json = await proxy(new NextRequest("https://censefinance.com/api/v1/quiz"));
    expect(json.headers.get("content-security-policy")).toBeNull();
  });

  it("sends CSP reports straight on, with no session refresh", async () => {
    updateSession.mockClear();
    await proxy(new NextRequest("https://censefinance.com/api/v1/csp-report", { method: "POST" }));
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("reports, but does not enforce, script-src on Vercel previews", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    const response = await proxy(new NextRequest("https://censefinance.com/home"));
    vi.unstubAllEnvs();
    expect(response.headers.get("content-security-policy")).not.toContain("script-src");
    expect(response.headers.get("content-security-policy-report-only")).toContain("'strict-dynamic'");
  });

  // The judges' copy is a preview of the staging branch, and runs as production does.
  it("enforces script-src on the staging branch's preview, as in production", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "staging");
    const response = await proxy(new NextRequest("https://staging.censefinance.com/home"));
    vi.unstubAllEnvs();
    expect(response.headers.get("content-security-policy")).toContain("'strict-dynamic'");
  });
});

// Pages and API routes find the student with a local token check
// (lib/api/auth.ts), which relies on this proxy having asked Supabase Auth
// first. So the matcher may skip only Next's files and public/'s images, never
// a route whose address happens to end like an image (load speed, Dec 8).
describe("which requests the proxy checks", () => {
  const CHECKED = ["/", "/home", "/cards", "/cards/apple-card", "/api/v1/me", "/api/v1/applications/abc.png", "/learn/x.svg", "/cards/x.png.json", "/updates/a.jpg"];
  const SKIPPED = ["/_next/static/chunks/a.js", "/favicon.ico", "/no-such-image.png", "/nav/stars.svg", "/cards/apple-card.png", "/mascot/astro-pig/rigs-mascot/md/a.png", "/brand/logo.svg", "/decor/a.svg", "/icons/a.svg"];
  const checks = (url: string) => unstable_doesMiddlewareMatch({ config, url });
  // next.config.ts sends its own frame-ancestors policy only where the proxy does not run.
  const configPolicy = async (url: string) =>
    (await unstable_getResponseFromNextConfig({ url: `https://censefinance.com${url}`, nextConfig })).headers.get("content-security-policy");

  it("checks every page and API route, even one whose address ends like an image", () => {
    for (const url of CHECKED) expect(checks(url), url).toBe(true);
  });

  it("skips Next's own files and the images at the root and in public/", () => {
    for (const url of ["/_next/image?url=%2Fnav%2Fhome.svg&w=64&q=75", ...SKIPPED]) expect(checks(url), url).toBe(false);
  });

  it("lists every public/ folder, so a new folder's images are not left out by mistake", () => {
    const folders = readdirSync(join(process.cwd(), "public"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    expect(folders.filter((folder) => checks(`/${folder}/probe.png`))).toEqual([]);
  });

  it("matches next.config.ts, which sets the policy only where the proxy does not run", async () => {
    for (const url of CHECKED) expect(await configPolicy(url), url).toBeNull();
    for (const url of SKIPPED) expect(await configPolicy(url), url).toBe("frame-ancestors 'none'");
  });
});
