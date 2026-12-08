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
  // Connected: the one-time public token, for POST /bank-link, and the bank
  // the student picked (Plaid's institution id, when Link gave one), so a bank
  // already linked is refused before the exchange. In update mode neither is
  // needed (the Item and its token stay the same).
  | { kind: "connected"; publicToken: string; institutionId: string | null }
  // The student closed Link without connecting.
  | { kind: "cancelled" }
  // Link ended with an error from the bank or Plaid.
  | { kind: "failed" }
  // Link's script never loaded.
  | { kind: "unavailable" };

// Plaid's institution id from Link's onSuccess metadata, or null.
export function institutionIdOf(metadata: unknown): string | null {
  const id = (metadata as { institution?: { institution_id?: unknown } | null } | null)?.institution?.institution_id;
  return typeof id === "string" && id.length > 0 && id.length <= 100 ? id : null;
}

// What Link is for, kept across a bank's OAuth redirect so the return screen
// finishes the same way: update mode names the bank (bankId); a new bank says
// whether it is another one (another), which returns to Accounts instead of
// the first reading.
export type LinkPurpose = { mode: "create" | "update"; studentId: string; expiration: string; bankId?: string; another?: boolean };

// Opens Link with a token from POST /bank-link/link-token and resolves once
// it closes.
export async function openLink(token: string, options?: LinkPurpose & { receivedRedirectUri?: string }): Promise<LinkOutcome> {
  let factory: PlaidLinkFactory;
  try {
    factory = await loadLink();
  } catch {
    return { kind: "unavailable" };
  }
  // Store only the short-lived Link token, never an access/public token.
  // sessionStorage survives same-tab OAuth navigation and is tab-scoped.
  if (options && !options.receivedRedirectUri) {
    const { mode, studentId, expiration, bankId, another } = options;
    try { sessionStorage.setItem("cense.plaid.oauth", JSON.stringify({ token, mode, studentId, expiration, ...(bankId ? { bankId } : {}), ...(another ? { another } : {}) })); }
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
        onSuccess: (publicToken, metadata) => finish({ kind: "connected", publicToken, institutionId: institutionIdOf(metadata) }),
        onExit: (error) => finish(error ? { kind: "failed" } : { kind: "cancelled" }),
      });
      handler.open();
    } catch {
      finish({ kind: "failed" });
    }
  });
}

// OAuth must resume with the original token; a new token loses Plaid's state.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function pendingOAuth(now = Date.now()): ({ token: string } & LinkPurpose) | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem("cense.plaid.oauth") ?? "null");
    if (!saved || typeof saved.studentId !== "string" || typeof saved.token !== "string" || !saved.token || saved.token.length > 1000 ||
        !["create", "update"].includes(saved.mode) || typeof saved.expiration !== "string" ||
        !Number.isFinite(Date.parse(saved.expiration)) || Date.parse(saved.expiration) <= now ||
        (saved.bankId !== undefined && (typeof saved.bankId !== "string" || !UUID.test(saved.bankId)))) {
      sessionStorage.removeItem("cense.plaid.oauth"); return null;
    }
    return {
      token: saved.token, mode: saved.mode, studentId: saved.studentId, expiration: saved.expiration,
      ...(saved.bankId ? { bankId: saved.bankId as string } : {}),
      ...(saved.another === true ? { another: true } : {}),
    };
  } catch { return null; }
}
