"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { track } from "@/lib/analytics";
import { linkBank, refreshBank } from "@/lib/api-client/safe-to-spend";
import { openLink, pendingOAuth } from "@/lib/plaid/link";
import { ROUTES } from "@/lib/routes";
import { linkPurposeOf, refreshFailureReason } from "@/lib/safe-to-spend/drop-off-events";

// No arbitrary next URL: a first bank continues to the bank reading; another
// bank, or update mode, to Accounts.
// A ref prevents duplicate Link instances under React's effect replay.
export function OAuthReturnView({ studentId }: { studentId: string }) {
  const started = useRef(false);
  const router = useRouter();
  const [message, setMessage] = useState("Finishing your bank connection…");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    async function resume() {
      const pending = pendingOAuth();
      const url = new URL(window.location.href);
      if (!pending || pending.studentId !== studentId || !url.searchParams.get("oauth_state_id")) {
        setMessage("This bank connection has expired. Start again from Accounts."); setFailed(true); return;
      }
      const outcome = await openLink(pending.token, { ...pending, receivedRedirectUri: url.href });
      // Remove OAuth parameters from history after Plaid consumes them.
      window.history.replaceState(null, "", url.pathname);
      if (outcome.kind !== "connected") {
        setMessage("The bank connection didn’t finish. You can try again from Accounts."); setFailed(true); return;
      }
      // Update mode reuses the existing Item. Never exchange its public token.
      const result = pending.mode === "update" ? await refreshBank(pending.bankId) : await linkBank(outcome.publicToken, outcome.institutionId);
      if (result.kind !== "ok") {
        if (result.kind === "failed" && pending.mode === "update") track("bank_refresh_failed", { place: "accounts", reason: refreshFailureReason(result.code) });
        setMessage(result.kind === "failed" ? result.message : "Sign in again to finish connecting your bank."); setFailed(true); return;
      }
      track("bank_link_completed", { purpose: linkPurposeOf(pending) });
      router.replace(pending.mode === "update" || pending.another ? ROUTES.accounts : ROUTES.safeToSpendReading);
      router.refresh();
    }
    void resume();
  }, [router, studentId]);
  return <main className="mx-auto flex min-h-dvh max-w-phone flex-col gap-4 px-6 py-12">
    <h1 className="font-heading text-h2 text-navy">Your bank connection</h1>
    <p role={failed ? "alert" : "status"}>{message}</p>
    {failed ? <Link className="inline-flex min-h-11 items-center underline" href={ROUTES.accounts}>Back to Accounts</Link> : null}
  </main>;
}
