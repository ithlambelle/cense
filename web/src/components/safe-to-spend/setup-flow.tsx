"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

import { BACK_CONTROL } from "@/components/ui/app-header";
import { Button } from "@/components/ui/button";
import { legacyCard } from "@/components/legacy/answer-card";
import { ChoiceCard } from "@/components/ui/choice-card";
import { ErrorMessage } from "@/components/ui/error-message";
import { ProgressBar } from "@/components/ui/progress-bar";
import { TextField } from "@/components/ui/text-field";
import { typedAmount } from "@/lib/amount-field";
import { SENSITIVE } from "@/lib/analytics";
import {
  parseAmount,
  saveSafeToSpendAnswers,
  type BillAnswer,
} from "@/lib/api-client/safe-to-spend";
import { centsToInput } from "@/lib/money";
import { ROUTES, safeToSpendIncomePath, safeToSpendSetupPath, signInPath } from "@/lib/routes";
import { parseDay } from "@/lib/api-client/reminder-setup";
import {
  BILLS,
  COVERED_BY,
  monthlyFromSemester,
  SEMESTER_BILL,
  semesterFromMonthly,
  type Bill,
  type CoveredBy,
} from "@/lib/safe-to-spend/compute";
import { BILL_COPY, COVERED_BY_LABELS, DUE_DAY_LABEL, SAFE_TO_SPEND_COPY, SEMESTER_SHARE_LABEL, SHARE_LABEL } from "@/lib/safe-to-spend/copy";
import { useIsMounted } from "@/lib/use-is-mounted";
import { cn } from "@/lib/utils";

type BillDraft = { coveredBy: CoveredBy | null; amount: string; dueDay: string };
type Draft = Record<Bill, BillDraft>;
type FieldError = { step: number; text: string; field?: "amount" | "day" };

const AMOUNT_ERROR = "Enter an amount, like 650.";
const DAY_ERROR = "Enter a day from 1 to 31.";

const paysPart = (coveredBy: CoveredBy | null) => coveredBy === "me" || coveredBy === "split";
// Tuition is per semester and has no due day; every other bill the student
// pays is monthly with a due day.
const needsDueDay = (bill: Bill, coveredBy: CoveredBy | null) => paysPart(coveredBy) && bill !== SEMESTER_BILL;

// What is missing from one bill's answer, or null when it is complete.
function problem(bill: Bill, { coveredBy, amount, dueDay }: BillDraft): "pick" | "amount" | "day" | null {
  if (coveredBy === null) return "pick";
  if (paysPart(coveredBy) && parseAmount(amount) === null) return "amount";
  const optional = bill === "groceries" || bill === "car";
  if (needsDueDay(bill, coveredBy) && (!optional || dueDay.trim() !== "") && parseDay(dueDay) === null) return "day";
  return null;
}

// The first step whose answer is incomplete, or null.
function firstUnfinished(draft: Draft): number | null {
  const index = BILLS.findIndex((bill) => problem(bill, draft[bill]) !== null);
  return index === -1 ? null : index + 1;
}

// The amount saved, as the student typed it: tuition back in semesters.
function savedAmount(bill: Bill, monthlyCents: number | null): string {
  if (monthlyCents === null) return "";
  return centsToInput(bill === SEMESTER_BILL ? semesterFromMonthly(monthlyCents) : monthlyCents);
}

// "Who covers what" (Figma 222:2090), one bill a screen, then what to keep
// aside. Answers are kept here as the student moves between steps (each step
// is its own address, so Back works) and saved together at the end.
export function SetupFlow({
  step,
  savedBills,
  savedSetAsideCents,
  answered,
  fromAccount = false,
}: {
  step: number;
  savedBills: BillAnswer[];
  savedSetAsideCents: number;
  // True when the student is changing answers saved before.
  answered: boolean;
  // Opened from Profile's Budget answers row: Back and Save return there.
  fromAccount?: boolean;
}) {
  const router = useRouter();
  const isMounted = useIsMounted();
  const [draft, setDraft] = useState<Draft>(() => {
    const initial = {} as Draft;
    for (const bill of BILLS) {
      const saved = savedBills.find((answer) => answer.bill === bill);
      initial[bill] = {
        coveredBy: saved?.coveredBy ?? null,
        amount: savedAmount(bill, saved?.monthlyCents ?? null),
        dueDay: saved?.dueDay ? String(saved.dueDay) : "",
      };
    }
    return initial;
  });
  const [setAside, setSetAside] = useState(answered && savedSetAsideCents > 0 ? centsToInput(savedSetAsideCents) : "");
  // Shown only on the step it belongs to.
  const [error, setError] = useState<FieldError | null>(null);
  const [pending, setPending] = useState(false);

  const firstBack = fromAccount ? ROUTES.settings : answered ? ROUTES.safeToSpend : ROUTES.home;
  const backHref = step === 1 ? firstBack : safeToSpendSetupPath(step - 1, fromAccount);
  const stepError = error?.step === step ? error : null;

  // Steps replace one another in history, so Back from wherever the questions
  // lead never reopens one (Mark result does the same after saving); the back
  // arrow steps through them.
  function goTo(next: number) {
    setError(null);
    router.replace(safeToSpendSetupPath(next, fromAccount));
  }

  function continueFromBill(event: FormEvent) {
    event.preventDefault();
    const bill = BILLS[step - 1];
    const missing = problem(bill, draft[bill]);
    if (missing === "pick") {
      setError({ step, text: `Pick who covers your ${BILL_COPY[bill].label.toLowerCase()}.` });
      return;
    }
    if (missing === "amount") {
      setError({ step, text: AMOUNT_ERROR, field: "amount" });
      return;
    }
    if (missing === "day") {
      setError({ step, text: DAY_ERROR, field: "day" });
      return;
    }
    goTo(step + 1);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const unfinished = firstUnfinished(draft);
    if (unfinished !== null) {
      goTo(unfinished);
      return;
    }
    const setAsideCents = setAside.trim() === "" ? 0 : parseAmount(setAside);
    if (setAsideCents === null) {
      setError({ step, text: AMOUNT_ERROR, field: "amount" });
      return;
    }
    setPending(true);
    setError(null);
    const result = await saveSafeToSpendAnswers({
      bills: BILLS.map((bill) => {
        const { coveredBy, amount, dueDay } = draft[bill];
        const typed = paysPart(coveredBy) ? parseAmount(amount) : null;
        return {
          bill,
          coveredBy: coveredBy!,
          // Tuition is typed per semester and saved as its monthly figure.
          monthlyCents: typed === null ? null : bill === SEMESTER_BILL ? monthlyFromSemester(typed) : typed,
          dueDay: needsDueDay(bill, coveredBy) ? parseDay(dueDay) : null,
        };
      }),
      setAsideCents,
    });
    if (!isMounted()) return;
    if (result.kind === "ok") {
      // Home, where the number now shows, or back to Profile when opened from
      // there. With money in but no set payday, the least the student makes
      // is the last question first, so Budget answers can change it too
      // (Dec 7). Replace, so Back does not reopen this step.
      const asksIncome = Boolean(result.data.income?.irregular);
      router.replace(asksIncome ? safeToSpendIncomePath(fromAccount ? "account" : "home") : fromAccount ? ROUTES.settings : ROUTES.home);
      router.refresh();
      return;
    }
    setPending(false);
    if (result.kind === "signed-out") {
      // Back to the questions after signing in, still from Profile if they were.
      router.replace(signInPath(safeToSpendSetupPath(1, fromAccount)));
      return;
    }
    setError({ step, text: result.message });
  }

  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        <StepHeader
          href={backHref}
          label={step === 1 ? (fromAccount ? "Profile" : answered ? "Your money" : "Home") : "the last question"}
          step={step}
          total={BILLS.length + 1}
        />
        <main className="flex flex-1 flex-col">
          {step <= BILLS.length ? (
            <BillStep
              key={step}
              bill={BILLS[step - 1]}
              answer={draft[BILLS[step - 1]]}
              error={stepError}
              onChange={(next) => {
                setError(null);
                setDraft((current) => ({ ...current, [BILLS[step - 1]]: { ...current[BILLS[step - 1]], ...next } }));
              }}
              onSubmit={continueFromBill}
            />
          ) : (
            <form method="post" noValidate onSubmit={save} className="flex flex-1 flex-col gap-4 px-6 pt-4 pb-6">
              <h1 className="font-heading text-h3 font-medium text-navy">{SAFE_TO_SPEND_COPY.setAsideTitle}</h1>
              <p className="text-body-s text-indigo-black">{SAFE_TO_SPEND_COPY.setAsideBody}</p>
              <TextField
                label={SAFE_TO_SPEND_COPY.setAsideLabel}
                hint="Optional"
                inputMode="decimal"
                autoComplete="off"
                placeholder="$0"
                value={setAside}
                onChange={(event) => {
                  setError(null);
                  setSetAside(typedAmount(event));
                }}
                error={stepError?.field === "amount" ? stepError.text : undefined}
                disabled={pending}
              />
              <div className="flex-1" />
              {stepError && !stepError.field ? <ErrorMessage>{stepError.text}</ErrorMessage> : null}
              {/* Says where it goes: from Profile it returns to Profile. */}
              <Button type="submit" pending={pending}>
                {fromAccount ? "Save" : "See safe to spend"}
              </Button>
            </form>
          )}
        </main>
      </div>
    </div>
  );
}

// The app's back control (AppHeader), but replacing the step in history
// rather than adding one, and under it the card quiz's progress bar (Ben,
// Nov 15: progress shows as the bar, as on the card quiz, not as "Rent · 1 of
// 5" and a "Next:" line, and no Preview label). The bar is decorative; screen
// readers hear the step.
function StepHeader({ href, label, step, total }: { href: string; label: string; step: number; total: number }) {
  return (
    <header className="flex flex-col gap-4 px-6 pt-8">
      <div className="flex h-14 items-center">
        <Link href={href} replace aria-label={`Back to ${label}`} className={cn(BACK_CONTROL, "focus-visible:outline-ring")}>
          <Image src="/icons/arrow-left-dark.svg" alt="" width={48} height={48} />
        </Link>
      </div>
      <p className="sr-only">
        Question {step} of {total}
      </p>
      <ProgressBar current={step} total={total} />
    </header>
  );
}

function BillStep({
  bill,
  answer,
  error,
  onChange,
  onSubmit,
}: {
  bill: Bill;
  answer: BillDraft;
  error: { text: string; field?: "amount" | "day" } | null;
  onChange: (next: Partial<BillDraft>) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const titleId = useId();
  const copy = BILL_COPY[bill];
  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-1 flex-col gap-4 px-6 pt-4 pb-6">
      <div className="flex flex-col gap-2">
        <h1 id={titleId} className="font-heading text-h3 font-medium text-navy">
          {copy.question}
        </h1>
        <p className="text-body-s text-indigo-black">{SAFE_TO_SPEND_COPY.familyNote}</p>
      </div>
      {/* Who pays a student's bills is personal: masked in session replay. */}
      <div role="group" aria-labelledby={titleId} className={cn(SENSITIVE, "flex flex-col gap-3")}>
        {COVERED_BY.map((coveredBy) => {
          const selected = answer.coveredBy === coveredBy;
          return (
            <ChoiceCard
              key={coveredBy}
              state={selected ? "selected" : "default"}
              aria-pressed={selected}
              onClick={() => onChange({ coveredBy })}
              legacyClassName={legacyCard.whoCovers}
            >
              {COVERED_BY_LABELS[coveredBy]}
            </ChoiceCard>
          );
        })}
      </div>
      {paysPart(answer.coveredBy) ? (
        <TextField
          label={
            answer.coveredBy === "split" ? (bill === SEMESTER_BILL ? SEMESTER_SHARE_LABEL : SHARE_LABEL) : copy.amountLabel
          }
          inputMode="decimal"
          autoComplete="off"
          placeholder="$0"
          value={answer.amount}
          onChange={(event) => onChange({ amount: typedAmount(event) })}
          error={error?.field === "amount" ? error.text : undefined}
        />
      ) : null}
      {needsDueDay(bill, answer.coveredBy) ? (
        <TextField
          label={bill === "groceries" || bill === "car" ? `${DUE_DAY_LABEL} (optional)` : DUE_DAY_LABEL}
          inputMode="numeric"
          autoComplete="off"
          maxLength={2}
          placeholder={bill === "groceries" || bill === "car" ? "Blank if spread through the month" : "1 to 31"}
          value={answer.dueDay}
          onChange={(event) => onChange({ dueDay: event.target.value })}
          error={error?.field === "day" ? error.text : undefined}
        />
      ) : null}
      <div className="flex-1" />
      {error && !error.field ? <ErrorMessage>{error.text}</ErrorMessage> : null}
      <Button type="submit">Continue</Button>
    </form>
  );
}
