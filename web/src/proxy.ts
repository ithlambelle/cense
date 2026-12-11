import { NextResponse, type NextRequest } from "next/server";

import { relaxedPreview } from "@/lib/dev-only";
import { contentSecurityPolicy, createNonce, CSP_REPORT_PATH } from "@/lib/security/csp";
import { updateSession } from "@/lib/supabase/proxy";

// Where the PostHog reverse proxy lives (rewrites in next.config.ts).
const ANALYTICS_PREFIX = "/rx/";

// The only request headers forwarded to PostHog. A rewrite forwards every
// header by default, which would send the Supabase session cookies (access and
// refresh tokens), any Authorization header and the full Referer, query string
// included. PostHog receives the body's type and encoding and the user agent.
// The visitor IP is never forwarded.
const ANALYTICS_HEADERS = ["accept", "accept-encoding", "content-encoding", "content-length", "content-type", "user-agent"];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Analytics requests also skip the Supabase session refresh: they carry no
  // student session work, and refreshing there would add a round trip per event.
  if (pathname === "/rx" || pathname.startsWith(ANALYTICS_PREFIX)) {
    const headers = new Headers();
    for (const name of ANALYTICS_HEADERS) {
      const value = request.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    return NextResponse.next({ request: { headers } });
  }
  // next.config.ts turns off Next's trailing-slash redirect for PostHog's
  // paths (/e/, /flags/), so it is done here for everything else: one address
  // per screen, for analytics and for search engines.
  if (pathname.length > 1 && pathname.endsWith("/")) {
    // A plain URL: NextURL keeps a trailing slash it was created with.
    const url = new URL(request.url);
    url.pathname = pathname.replace(/\/+$/, "") || "/";
    return NextResponse.redirect(url, 308);
  }
  // CSP reports: no session work for them, so a burst of reports costs no
  // Supabase calls.
  if (pathname === "/api/v1/bank-link/webhook") return NextResponse.next();
  if (pathname === CSP_REPORT_PATH) return NextResponse.next();
  // API routes answer JSON, or set their own CSP (the unsubscribe page's is
  // stricter), so the page policy is not added there.
  if (pathname.startsWith("/api/")) return updateSession(request);
  // A fresh nonce per response (lib/security/csp.ts). Set on the request so
  // Next.js puts it on the page's own scripts as it renders, and on the
  // response so the browser runs only those. updateSession forwards the
  // request's headers to the render.
  const csp = contentSecurityPolicy(createNonce(), {
    dev: process.env.NODE_ENV === "development",
    preview: relaxedPreview(),
  });
  request.headers.set("content-security-policy", csp.request);
  const response = await updateSession(request);
  response.headers.set("content-security-policy", csp.enforced);
  if (csp.reportOnly) response.headers.set("content-security-policy-report-only", csp.reportOnly);
  return response;
}

export const config = {
  // Every page and API route, even one ending in .png, and PostHog's /rx
  // paths: lib/api/auth.ts relies on the session check here. Skipped: Next's
  // files, and images at the root or in a public/ image folder (listed; a new
  // folder's images each get a session check until it is added). /cards is
  // also a route, but a card id never ends like an image, so the card page
  // answers 404 before reading the session. next.config.ts PROXY_SKIPPED is
  // the complement and must change with this.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|(?:(?:brand|cards|decor|icons|mascot|nav)/.*|[^/]+)\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico)$).*)"],
};
