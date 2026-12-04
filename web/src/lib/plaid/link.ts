// Plaid Link in the browser (US-12). Plaid requires its script to load from
// its own address, so it is added to the page on first use rather than
// bundled. Link runs in Plaid's own frame: the student's bank sign-in never
// touches Cense, and session replay cannot record it.
// https://plaid.com/docs/link/web/

export const PLAID_LINK_SCRIPT = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";

type LinkError = { error_type: string; error_code: string } | null;

type LinkHandler = { open: () => void; destroy: () => void };

type PlaidLinkFactory = {
  create: (config: {
    token: string;
    receivedRedirectUri?: string;
    onSuccess: (publicToken: string, metadata: unknown) => void;
    onExit: (error: LinkError, metadata: unknown) => void;
  }) => LinkHandler;
};

declare global {
  interface Window {
    Plaid?: PlaidLinkFactory;
  }
}

let loading: Promise<PlaidLinkFactory> | null = null;

function loadLink(): Promise<PlaidLinkFactory> {
  if (window.Plaid) return Promise.resolve(window.Plaid);
  loading ??= new Promise<PlaidLinkFactory>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = PLAID_LINK_SCRIPT;
    script.async = true;
    // The page's CSP nonce (lib/security/csp.ts), as Plaid's CSP guide asks.
    // 'strict-dynamic' already lets this script load; the nonce also covers
    // browsers without it.
    const nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce;
    if (nonce) script.nonce = nonce;
    script.onload = () => (window.Plaid ? resolve(window.Plaid) : reject(new Error("Plaid Link did not start")));
    script.onerror = () => {
      // A later tap tries again (offline, or a blocker stopped it).
      loading = null;
      script.remove();
      reject(new Error("Plaid Link could not load"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export type LinkOutcome =
  // Connected: the one-time public token, for POST /bank-link. In update
  // mode it is not needed (the Item and its token stay the same).
  | { kind: "connected"; publicToken: string }
  // The student closed Link without connecting.
  | { kind: "cancelled" }
  // Link ended with an error from the bank or Plaid.
  | { kind: "failed" }
  // Link's script never loaded.
  | { kind: "unavailable" };

// Opens Link with a token from POST /bank-link/link-token and resolves once
// it closes.
export async function openLink(token: string, options?: { mode: "create" | "update"; studentId: string; expiration: string; receivedRedirectUri?: string }): Promise<LinkOutcome> {
  let factory: PlaidLinkFactory;
  try {
    factory = await loadLink();
  } catch {
    return { kind: "unavailable" };
  }
  // Store only the short-lived Link token, never an access/public token.
  // sessionStorage survives same-tab OAuth navigation and is tab-scoped.
  if (options && !options.receivedRedirectUri) {
    try { sessionStorage.setItem("cense.plaid.oauth", JSON.stringify({ token, mode: options.mode, studentId: options.studentId, expiration: options.expiration })); }
    catch { return { kind: "unavailable" }; }
  }
  return new Promise<LinkOutcome>((resolve) => {
    let handler: LinkHandler | null = null;
    const finish = (outcome: LinkOutcome) => {
      try { sessionStorage.removeItem("cense.plaid.oauth"); } catch { /* Storage can be disabled. */ }
      resolve(outcome);
      // After the callback returns, as Plaid asks.
      setTimeout(() => handler?.destroy(), 0);
    };
    try {
      handler = factory.create({
        token,
        ...(options?.receivedRedirectUri ? { receivedRedirectUri: options.receivedRedirectUri } : {}),
        onSuccess: (publicToken) => finish({ kind: "connected", publicToken }),
        onExit: (error) => finish(error ? { kind: "failed" } : { kind: "cancelled" }),
      });
      handler.open();
    } catch {
      finish({ kind: "failed" });
    }
  });
}

// OAuth must resume with the original token; a new token loses Plaid's state.
export function pendingOAuth(now = Date.now()): { token: string; mode: "create" | "update"; studentId: string; expiration: string } | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem("cense.plaid.oauth") ?? "null");
    if (!saved || typeof saved.studentId !== "string" || typeof saved.token !== "string" || !saved.token || saved.token.length > 1000 ||
        !["create", "update"].includes(saved.mode) || typeof saved.expiration !== "string" ||
        !Number.isFinite(Date.parse(saved.expiration)) || Date.parse(saved.expiration) <= now) {
      sessionStorage.removeItem("cense.plaid.oauth"); return null;
    }
    return { token: saved.token, mode: saved.mode, studentId: saved.studentId, expiration: saved.expiration };
  } catch { return null; }
}
