"use client";

// Created with Claude Code (2026-11-13). Accounts (Figma E4, 709:1609): the
// linked banks, Refresh now, Change your answers and Disconnect bank, opened
// from Profile once a bank is linked. Disconnect is rare and serious, so it
// lives here and not on Your money (Ben, Nov 4). The controls moved here from
// the old How we got this page; what they do is unchanged.
//
// Several banks (Ben, Dec 4): each bank is its own list with its own Refresh
// now and Disconnect bank, and Add another bank links one more when the
// student has room (always in the sandbox, in the pilot only with allowance
// left). With one bank the screen is E4 as drawn, plus Add another bank.
import ChevronRight from "@gravity-ui/icons/ChevronRight";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { DisconnectSheet } from "@/components/your-money/disconnect-sheet";
import { AppHeader } from "@/components/ui/app-header";
import { Button } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { SENSITIVE, track } from "@/lib/analytics";
import { createLinkToken, disconnectBank, linkBank, refreshBank, type SafeToSpendData } from "@/lib/api-client/safe-to-spend";
import { openLink } from "@/lib/plaid/link";
import { ROUTES, safeToSpendSetupPath, signInPath } from "@/lib/routes";
import { MAX_BANKS } from "@/lib/safe-to-spend/compute";
import { SAFE_TO_SPEND_COPY } from "@/lib/safe-to-spend/copy";
import { refreshFailureReason } from "@/lib/safe-to-spend/drop-off-events";
import { useIsMounted } from "@/lib/use-is-mounted";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

type Note = { kind: "info" | "error"; text: string } | null;
type Bank = SafeToSpendData["banks"][number];
// What is in flight: one bank's refresh or fix, or adding a bank.
type Busy = { action: "refresh" | "reconnect"; bankId: string } | { action: "add" } | null;

const KIND_WORDS = { cash: "checking", other: "savings", card: "credit card" } as const;

// "Checking and credit card" (709:1615), from the accounts read.
export function accountKinds(data: Pick<SafeToSpendData, "accounts">): string {
  const words = (["cash", "other", "card"] as const).filter((kind) => data.accounts.some((account) => account.kind === kind)).map((kind) => KIND_WORDS[kind]);
  if (words.length === 0) return "";
  const joined = words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  return joined[0].toUpperCase() + joined.slice(1);
}

// List row, Divider, Leading None (371:3199): 14px above and below, an
// Off-white line, the title Medium 16, the subtitle 14 at 70%.
const ROW = "flex w-full items-center gap-3 border-b border-off-white py-3.5 text-left";
const ROW_ACTION = `${ROW} hover:bg-off-white/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-progress`;

function RowCopy({ title, subtitle, titleClassName }: { title: string; subtitle?: string | null; titleClassName?: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-[3px] leading-[normal]">
      <span className={cn("text-body-m leading-[normal] font-medium text-indigo-black", titleClassName)}>{title}</span>
      {subtitle ? <span className="text-body-s leading-[normal] text-indigo-black/70">{subtitle}</span> : null}
    </span>
  );
}

function Chevron() {
  return <ChevronRight aria-hidden="true" width={16} height={16} className="shrink-0 text-indigo-black" />;
}

// canLink: a new link may be made (always in the sandbox; in the production
// pilot only with room left). canUpdate: the student may sign in to the bank
// again (Plaid's update mode). When neither fixes a broken link, Accounts says
// who can, and offers Disconnect only.
export function AccountsView({ data, canLink = true, canUpdate = true, sandbox = true }: { data: SafeToSpendData; canLink?: boolean; canUpdate?: boolean; sandbox?: boolean }) {
  const router = useRouter();
  const isMounted = useIsMounted();
  const now = useNow();
  const [busy, setBusy] = useState<Busy>(null);
  const [note, setNote] = useState<Note>(null);
  // The Disconnect sheet, and the bank it is for (kept while it closes).
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetBank, setSheetBank] = useState<Bank>(data.banks[0]);
  const openSheet = (bank: Bank) => {
    setSheetBank(bank);
    setSheetOpen(true);
  };
  const several = data.banks.length > 1;

  function finish(next: Note) {
    if (!isMounted()) return;
    setBusy(null);
    setNote(next);
  }

  async function refresh(bank: Bank) {
    if (busy) return;
    setBusy({ action: "refresh", bankId: bank.id });
    setNote(null);
    const result = await refreshBank(bank.id);
    if (result.kind === "failed") track("bank_refresh_failed", { place: "accounts", reason: refreshFailureReason(result.code) });
    if (result.kind === "signed-out") return router.replace(signInPath(ROUTES.accounts));
    if (result.kind === "ok" || result.code === "reconnect_needed" || result.code === "relink_needed") {
      router.refresh();
      return finish(null);
    }
    finish({ kind: "error", text: result.message });
  }

  // Link in update mode: the same bank and Item, signed in again.
  async function reconnect(bank: Bank) {
    if (busy) return;
    setBusy({ action: "reconnect", bankId: bank.id });
    setNote(null);
    const token = await createLinkToken(bank.id);
    if (token.kind === "signed-out") return router.replace(signInPath(ROUTES.accounts));
    if (token.kind === "failed") return finish({ kind: "error", text: token.message });
    const outcome = await openLink(token.data.linkToken, { mode: token.data.mode, studentId: token.data.studentId, expiration: token.data.expiration, bankId: bank.id });
    if (outcome.kind === "cancelled") return finish({ kind: "info", text: "Your bank is still waiting for you to sign in." });
    if (outcome.kind !== "connected") return finish({ kind: "error", text: "The bank connection didn’t finish. Please try again." });
    const result = await refreshBank(bank.id);
    if (result.kind === "failed") track("bank_refresh_failed", { place: "accounts", reason: refreshFailureReason(result.code) });
    if (result.kind === "signed-out") return router.replace(signInPath(ROUTES.accounts));
    if (result.kind === "failed") return finish({ kind: "error", text: result.message });
    track("bank_link_completed", { purpose: "reconnect" });
    router.refresh();
    finish(null);
  }

  // Plaid Link for one more bank. Stays on Accounts: the student's answers
  // are already saved, so there is no reading to go through again.
  async function addBank(fromBank?: string) {
    const token = await createLinkToken();
    if (token.kind === "signed-out") return router.replace(signInPath(ROUTES.accounts));
    if (token.kind === "failed") return finish({ kind: "error", text: token.message });
    const outcome = await openLink(token.data.linkToken, { mode: token.data.mode, studentId: token.data.studentId, expiration: token.data.expiration, another: true });
    if (outcome.kind === "cancelled") return finish(fromBank ? { kind: "info", text: "No bank connected. Try again when you’re ready." } : { kind: "info", text: "No bank added." });
    if (outcome.kind !== "connected") return finish({ kind: "error", text: "The bank connection didn’t finish. Please try again." });
    const linked = await linkBank(outcome.publicToken, outcome.institutionId);
    if (linked.kind === "signed-out") return router.replace(signInPath(ROUTES.accounts));
    if (linked.kind === "failed") return finish({ kind: "error", text: linked.message });
    track("bank_link_completed", { purpose: "another_bank" });
    router.refresh();
    finish(null);
  }

  async function addAnother() {
    if (busy) return;
    setBusy({ action: "add" });
    setNote(null);
    await addBank();
  }

  // The Item is gone at Plaid: only a new link helps, so Connect again
  // disconnects the dead one (deleting what Cense kept) and links anew: the
  // consent screen for a student's only bank, Link right here for one of
  // several.
  async function connectAgain(bank: Bank) {
    if (busy) return;
    setBusy({ action: "reconnect", bankId: bank.id });
    setNote(null);
    const result = await disconnectBank(bank.id);
    if (result.kind === "signed-out") return router.replace(signInPath(ROUTES.accounts));
    if (result.kind !== "ok" && result.code !== "not_linked") return finish({ kind: "error", text: result.message });
    if (!several) return router.replace(ROUTES.safeToSpendConnect);
    await addBank(bank.id);
  }

  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        <AppHeader backHref={ROUTES.settings} backLabel="Your account" />
        <main className="flex flex-1 flex-col gap-3 px-6 pt-3 pb-6">
          <h1 className="font-heading text-h1 font-medium text-navy">Accounts</h1>
          {data.banks.map((bank) => {
            const accounts = data.accounts.filter((account) => account.bankId === bank.id);
            const reconnectNeeded = bank.status === "reconnect_needed";
            const relinkNeeded = bank.status === "relink_needed";
            const canFix = reconnectNeeded ? canUpdate : canLink;
            const mine = busy !== null && "bankId" in busy && busy.bankId === bank.id;
            const updated =
              now && bank.refreshedAt
                ? `Updated ${new Date(bank.refreshedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                : null;
            const subtitle = [accountKinds({ accounts }), updated].filter(Boolean).join(" · ");
            return (
              <ul key={bank.id} aria-label={several ? bank.institutionName : "Your bank"} className="flex flex-col">
                <li className={cn(ROW, SENSITIVE)}>
                  <span suppressHydrationWarning className="contents">
                    <RowCopy title={bank.institutionName} subtitle={subtitle} />
                  </span>
                </li>
                {reconnectNeeded || relinkNeeded ? (
                  <li className="flex flex-col gap-3 border-b border-off-white py-3.5">
                    <p className="text-body-m text-navy">{reconnectNeeded ? SAFE_TO_SPEND_COPY.reconnect : SAFE_TO_SPEND_COPY.relink}</p>
                    {canFix ? (
                      <Button
                        type="button"
                        pending={mine && busy?.action === "reconnect"}
                        disabled={busy !== null && !mine}
                        onClick={() => (reconnectNeeded ? reconnect(bank) : connectAgain(bank))}
                      >
                        {reconnectNeeded ? "Reconnect your bank" : "Connect again"}
                      </Button>
                    ) : (
                      <p className="text-body-s text-indigo-black">{SAFE_TO_SPEND_COPY.pilotNoRoom}</p>
                    )}
                  </li>
                ) : null}
                <li>
                  <button
                    type="button"
                    className={ROW_ACTION}
                    disabled={busy !== null}
                    aria-busy={(mine && busy?.action === "refresh") || undefined}
                    onClick={() => refresh(bank)}
                  >
                    <RowCopy title={mine && busy?.action === "refresh" ? "Refreshing…" : "Refresh now"} />
                    <Chevron />
                  </button>
                </li>
                {several ? (
                  <li>
                    <button type="button" className={ROW_ACTION} disabled={busy !== null} onClick={() => openSheet(bank)}>
                      <RowCopy title="Disconnect bank" titleClassName="text-violet" />
                    </button>
                  </li>
                ) : null}
              </ul>
            );
          })}
          <ul aria-label="Bank settings" className="flex flex-col">
            {/* At the limit every new bank is refused; Connect again still
                works, since it disconnects first. */}
            {canLink && data.banks.length < MAX_BANKS ? (
              <li>
                <button type="button" className={ROW_ACTION} disabled={busy !== null} aria-busy={busy?.action === "add" || undefined} onClick={addAnother}>
                  <RowCopy title={busy?.action === "add" ? "Adding…" : "Add another bank"} />
                  <Chevron />
                </button>
              </li>
            ) : null}
            <li>
              <Link href={safeToSpendSetupPath()} className={ROW_ACTION}>
                <RowCopy title="Change your answers" subtitle="Who covers your bills" />
                <Chevron />
              </Link>
            </li>
          </ul>
          {note?.kind === "error" ? <ErrorMessage>{note.text}</ErrorMessage> : null}
          {note?.kind === "info" ? (
            <p role="status" className="text-body-s text-indigo-black">
              {note.text}
            </p>
          ) : null}
          <div className="min-h-6 flex-1" />
          {several ? null : (
            <Button type="button" variant="outline" chevron={false} className="text-button text-violet" onClick={() => openSheet(data.banks[0])}>
              Disconnect bank
            </Button>
          )}
        </main>
        <DisconnectSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          bank={several ? { id: sheetBank.id, name: sheetBank.institutionName } : null}
          lastLink={!sandbox && !canLink}
        />
      </div>
    </div>
  );
}
