"use client";

// Created with Claude Code (2026-12-08). Profile, "Paychecks you answered"
// (audit, Dec 8: a No about a payer was forever, and the only other way out
// was disconnecting the bank). One row a payer: its name from today's
// reading, what the student said, and Undo, which deletes the answer so the
// payer may be asked about and counted again. Built from Profile, Safe to
// spend's parts (counted-accounts-view.tsx): one white card with off-white
// edges. No Figma frame yet.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { AppHeader } from "@/components/ui/app-header";
import { Button } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { SENSITIVE } from "@/lib/analytics";
import { deletePaycheckAnswer } from "@/lib/api-client/safe-to-spend";
import { ROUTES, signInPath } from "@/lib/routes";
import { ANSWERED_COPY, answeredLine } from "@/lib/safe-to-spend/copy";
import type { PaycheckAnswer } from "@/lib/safe-to-spend/income-questions";

export type AnsweredPaycheck = { key: string; name: string | null; answer: PaycheckAnswer };

type Props = {
  paychecks: AnsweredPaycheck[];
  // Replaced in tests, so they never call the API.
  undo?: typeof deletePaycheckAnswer;
};

export function AnsweredPaychecks({ paychecks, undo = deletePaycheckAnswer }: Props) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // After an undo the row is gone, so focus goes to the line that says what happened.
  const status = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (done) status.current?.focus();
  }, [done]);

  async function remove(key: string) {
    if (pending) return;
    setPending(key);
    setError(null);
    setDone(false);
    const result = await undo(key);
    setPending(null);
    if (result.kind === "ok") {
      setDone(true);
      router.refresh();
      return;
    }
    if (result.kind === "signed-out") router.replace(signInPath(ROUTES.answeredPaychecks));
    else setError(result.message);
  }

  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        <AppHeader backHref={ROUTES.settings} backLabel="Your account" />
        <main className="flex flex-1 flex-col gap-4 px-6 pt-2 pb-6">
          <h1 className="font-heading text-h3 font-medium text-navy">{ANSWERED_COPY.title}</h1>
          {paychecks.length === 0 ? (
            <p className="text-body-s text-indigo-black/75">{ANSWERED_COPY.none}</p>
          ) : (
            <ul className="flex flex-col rounded-card border-[1.5px] border-off-white bg-white px-5 py-1">
              {paychecks.map((payer, index) => {
                const name = payer.name ?? ANSWERED_COPY.unknownPayer;
                return (
                  <li key={payer.key} className={index > 0 ? "flex items-center justify-between gap-3 border-t-[1.5px] border-off-white py-3" : "flex items-center justify-between gap-3 py-3"}>
                    {/* The payer is from the bank: masked in session replay. */}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={`${SENSITIVE} text-body-m font-semibold text-navy`}>{name}</span>
                      <span className="text-body-s text-indigo-black/75">{answeredLine(payer.answer)}</span>
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-auto shrink-0 px-3"
                      aria-label={`${ANSWERED_COPY.undo}: ${name}, ${answeredLine(payer.answer)}`}
                      pending={pending === payer.key}
                      onClick={() => remove(payer.key)}
                    >
                      {ANSWERED_COPY.undo}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          <p ref={status} role="status" tabIndex={-1} className="text-body-s text-indigo-black/75 outline-none">
            {done ? ANSWERED_COPY.undone : ""}
          </p>
          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
        </main>
      </div>
    </div>
  );
}
