"use client";

// Created with Claude Code (2026-12-07). Safe to spend v2.1, phase 3: the one
// question about income Home and Your money, Today ask, in the quiet card a
// next step uses (QuietCard), never more than one at a time:
// - "Is this your paycheck?" after 2 deposits from one payer with a payroll
//   cue: the payer, the amount and how often; Yes or No.
// - "New job? How often are you paid?" after 1: the five choices, each the
//   app's Choice card.
// - With neither, money in but no set payday and no answer yet: "No set
//   payday?", a link to the least-you-make question; the same card asks to
//   update the answer once the average has fallen below it (Dec 8).
// An answer is saved at once (PUT /safe-to-spend/paychecks) and the page reads
// safe to spend again, so the number and the card change together. Analytics
// (Ben: monitor the "No" answers) carry the question, the answer, the place
// and the payroll cue only, never the payer or an amount.
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { QuietCard } from "@/components/safe-to-spend/parts";
import { Button } from "@/components/ui/button";
import { ChoiceCard } from "@/components/ui/choice-card";
import { ErrorMessage } from "@/components/ui/error-message";
import { SENSITIVE, track } from "@/lib/analytics";
import { savePaycheckAnswer, type SafeToSpendData } from "@/lib/api-client/safe-to-spend";
import { safeToSpendIncomePath, signInPath, ROUTES } from "@/lib/routes";
import { averageBelowLine, FREQUENCY_LABELS, INCOME_COPY, paycheckLine, savedAnswerLine } from "@/lib/safe-to-spend/copy";
import { FREQUENCY_ANSWERS, type PaycheckAnswer } from "@/lib/safe-to-spend/income-questions";
import { useIsMounted } from "@/lib/use-is-mounted";
import { cn } from "@/lib/utils";

type Income = NonNullable<SafeToSpendData["income"]>;
type Question = NonNullable<Income["paycheckQuestion"]>;
type Place = "home" | "your_money";

export function IncomeQuestion({ income, place }: { income: Income; place: Place }) {
  // What was just saved (Dec 8): the card goes once the page reads the number
  // again, so focus moves to this line, which stays.
  const [saved, setSaved] = useState<string | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (saved) status.current?.focus();
  }, [saved]);
  return (
    <>
      {saved ? (
        <p ref={status} role="status" tabIndex={-1} className={cn(SENSITIVE, "text-body-s text-indigo-black outline-none")}>
          {saved}
        </p>
      ) : null}
      <IncomeCard income={income} place={place} onSaved={setSaved} />
    </>
  );
}

function IncomeCard({ income, place, onSaved }: { income: Income; place: Place; onSaved: (line: string) => void }) {
  if (income.paycheckQuestion) return <PaycheckQuestion key={income.paycheckQuestion.key} question={income.paycheckQuestion} place={place} onSaved={onSaved} />;
  if (income.irregular && income.leastMonthlyCents === null) {
    return <QuietCard title={INCOME_COPY.promptTitle} body={INCOME_COPY.promptBody} action={{ href: safeToSpendIncomePath("home"), label: INCOME_COPY.promptAction }} />;
  }
  // The average fell below the answer (Dec 8): the average is what counts
  // now, and the student is asked to update the answer.
  if (income.irregular && income.leastMonthlyCents !== null && income.irregular.averageMonthlyCents < income.leastMonthlyCents) {
    return (
      <QuietCard
        title={INCOME_COPY.promptTitle}
        body={<span className={SENSITIVE}>{averageBelowLine(income.irregular.averageMonthlyCents)}</span>}
        action={{ href: safeToSpendIncomePath("home"), label: INCOME_COPY.promptUpdate }}
      />
    );
  }
  return null;
}

// The No rate's denominator counts a question once a day (audit, Dec 8: it
// was sent on every mount, Home and Your money each, every visit, so the No
// rate read far lower than it was). The keys asked about today, on this
// device; with no storage, once per page load.
const VIEWED_KEY = "cense.paycheck-question-viewed";
const viewedThisLoad = new Set<string>();
export function firstViewToday(key: string, now = new Date()): boolean {
  const day = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  if (viewedThisLoad.has(`${day}:${key}`)) return false;
  viewedThisLoad.add(`${day}:${key}`);
  try {
    const saved = JSON.parse(window.localStorage.getItem(VIEWED_KEY) ?? "null") as { day?: unknown; keys?: unknown } | null;
    const keys = saved && saved.day === day && Array.isArray(saved.keys) ? saved.keys.filter((value): value is string => typeof value === "string") : [];
    if (keys.includes(key)) return false;
    window.localStorage.setItem(VIEWED_KEY, JSON.stringify({ day, keys: [...keys, key].slice(-20) }));
  } catch {
    // Storage blocked: once per page load.
  }
  return true;
}

function PaycheckQuestion({ question, place, onSaved }: { question: Question; place: Place; onSaved: (line: string) => void }) {
  const router = useRouter();
  const isMounted = useIsMounted();
  const titleId = useId();
  const lineId = useId();
  const [pending, setPending] = useState<PaycheckAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (firstViewToday(question.key)) track("paycheck_question_viewed", { question: question.kind, place, cue: question.cue });
  }, [question.key, question.kind, question.cue, place]);

  async function answer(choice: PaycheckAnswer) {
    if (pending) return;
    setPending(choice);
    setError(null);
    const outcome = await savePaycheckAnswer({ key: question.key, answer: choice });
    if (!isMounted()) return;
    if (outcome.kind === "ok") {
      track("paycheck_question_answered", { question: question.kind, answer: choice, place, cue: question.cue });
      onSaved(savedAnswerLine(question.name, choice));
      router.refresh();
      return;
    }
    setPending(null);
    if (outcome.kind === "signed-out") {
      router.replace(signInPath(place === "home" ? ROUTES.home : ROUTES.safeToSpend));
      return;
    }
    setError(outcome.message);
  }

  const title = question.kind === "confirm" ? INCOME_COPY.confirmTitle : INCOME_COPY.frequencyTitle;
  return (
    // The payer and amount are from the bank: masked in session replay.
    // The group is named by the question and described by the payer line, so
    // a screen reader hears both (Dec 8). A button being saved stays focused,
    // busy, never disabled; a second tap while one saves does nothing.
    <QuietCard title={title} titleId={titleId} body={<span id={lineId} className={SENSITIVE}>{paycheckLine(question)}</span>}>
      {question.kind === "confirm" ? (
        <div role="group" aria-labelledby={titleId} aria-describedby={lineId} className="grid grid-cols-2 gap-3">
          <Button type="button" chevron={false} pending={pending === "yes"} onClick={() => answer("yes")}>
            {INCOME_COPY.yes}
          </Button>
          <Button type="button" variant="outline" pending={pending === "no"} onClick={() => answer("no")}>
            {INCOME_COPY.no}
          </Button>
        </div>
      ) : (
        // Plain buttons: each answers at once, so none is a toggle (Dec 8).
        <div role="group" aria-labelledby={titleId} aria-describedby={lineId} className={cn("flex flex-col gap-3")}>
          {FREQUENCY_ANSWERS.map((choice) => (
            <ChoiceCard
              key={choice}
              state={pending === choice ? "selected" : "default"}
              aria-busy={pending === choice || undefined}
              onClick={() => answer(choice)}
            >
              {FREQUENCY_LABELS[choice]}
            </ChoiceCard>
          ))}
        </div>
      )}
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
    </QuietCard>
  );
}
