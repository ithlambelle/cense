"use client";

// Created with Claude Code (2026-12-04). The payments behind one line of This
// month (US-14, PR #115): tapping Income or a spending line opens the
// student's own posted transactions for that month, newest first, with the
// date, a name and the amount. Only behind that tap, never on the page itself
// (D44). The amounts add up to the line's bank number: the server picks them
// with the totals' own rules (lib/budget/line-transactions.ts). A line the
// student typed over, or with bills from their answers added, says so under
// the list, so the two numbers never look like they disagree.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { minusMoney } from "@/components/safe-to-spend/parts";
import { Button } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { Sheet } from "@/components/ui/sheet";
import { SENSITIVE } from "@/lib/analytics";
import { loadLineTransactions, type BudgetLineKey, type LineTransactionsData } from "@/lib/api-client/budget";
import { lineMonthTitle, lineNumberNote, YOUR_MONEY_COPY } from "@/lib/budget/copy";
import { monthName, type BudgetLine } from "@/lib/budget/lines";
import { moneyAmount } from "@/lib/money";
import { ROUTES, signInPath } from "@/lib/routes";
import { BILL_COPY } from "@/lib/safe-to-spend/copy";
import { cn } from "@/lib/utils";

const DAY = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

// "Nov 3" for "2026-11-03".
export function shortDate(date: string): string {
  return DAY.format(new Date(`${date}T00:00:00Z`));
}

// A refund is below zero: "−$10".
const signed = (cents: number) => (cents < 0 ? minusMoney(cents) : moneyAmount(cents));

type Load = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "ok"; data: LineTransactionsData };

// `line` is the line last tapped, kept while the sheet slides away so its
// title stays; `month` is the budget's, YYYY-MM-01.
export function LineTransactionsSheet({ line, open, month, onClose }: { line: BudgetLine | null; open: boolean; month: string; onClose: () => void }) {
  const router = useRouter();
  // Read when an answer says signed out, so a new router object never loads again.
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  });
  // Bumped by Try again, to load once more.
  const [attempt, setAttempt] = useState(0);
  const key = line?.key ?? null;
  // What each request answered, so another line or a retry shows loading
  // until its own answer arrives, never an older one. Kept while the sheet
  // slides away, and shown again (then refreshed) when the same line reopens.
  const request = key === null ? null : `${key}/${month}/${attempt}`;
  const [answer, setAnswer] = useState<{ request: string; load: Load } | null>(null);
  const load: Load = answer !== null && answer.request === request ? answer.load : { kind: "loading" };

  useEffect(() => {
    if (!open || key === null || request === null) return;
    let current = true;
    void loadLineTransactions(key as BudgetLineKey, month).then((result) => {
      if (!current) return;
      if (result.kind === "signed-out") return routerRef.current.replace(signInPath(ROUTES.safeToSpend));
      setAnswer({ request, load: result.kind === "ok" ? { kind: "ok", data: result.data } : { kind: "failed", message: result.message } });
    });
    return () => {
      current = false;
    };
  }, [open, key, month, request]);

  const note = line
    ? lineNumberNote(line, line.answers.map((entry) => ({ label: BILL_COPY[entry.bill].label, amountCents: entry.amountCents })))
    : null;

  return (
    <Sheet
      open={open && line !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={line ? lineMonthTitle(line.label, monthName(month)) : ""}
      titleClassName="text-h4 font-semibold"
    >
      <div aria-live="polite" aria-busy={load.kind === "loading"} className="flex flex-col gap-3">
        {load.kind === "loading" ? (
          <ul aria-hidden="true" className="flex flex-col gap-2">
            {[0, 1, 2].map((row) => (
              <li key={row} className="h-11 rounded-[12px] bg-off-white motion-safe:animate-pulse" />
            ))}
          </ul>
        ) : load.kind === "failed" ? (
          <>
            <ErrorMessage>{load.message}</ErrorMessage>
            <Button type="button" variant="secondary" className="h-9 w-auto self-start px-3" onClick={() => setAttempt((count) => count + 1)}>
              {YOUR_MONEY_COPY.tryAgain}
            </Button>
          </>
        ) : load.data.transactions.length === 0 ? (
          <p className="text-body-m text-indigo-black/70">{YOUR_MONEY_COPY.noTransactions}</p>
        ) : (
          <ul aria-label={line?.label} className="flex flex-col">
            {load.data.transactions.map((row, index) => (
              // No ids reach the browser; the list never reorders while open.
              <li key={index} className="flex items-center gap-3 border-b border-off-white py-2 text-body-m text-indigo-black">
                <span className="w-12 shrink-0 text-[13px] leading-[18px] text-indigo-black/70 tabular-nums">{shortDate(row.postedOn)}</span>
                <span className={cn(SENSITIVE, "line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]")}>{row.name}</span>
                <span className={cn(SENSITIVE, "shrink-0 tabular-nums")}>{signed(row.amountCents)}</span>
              </li>
            ))}
            <li className="flex items-center gap-3 border-t border-hairline py-2 text-body-m font-semibold text-indigo-black">
              <span className="min-w-0 flex-1">{YOUR_MONEY_COPY.fromBankTotal}</span>
              <span className={cn(SENSITIVE, "shrink-0 tabular-nums")}>{signed(load.data.totalCents)}</span>
            </li>
          </ul>
        )}
        {load.kind === "ok" && note ? <p className="text-[13px] leading-[18px] text-indigo-black/70">{note}</p> : null}
      </div>
    </Sheet>
  );
}
