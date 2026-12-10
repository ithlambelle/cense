"use client";

import Image from "next/image";
import { useEffect, useId, useRef } from "react";

import { BottomNav, NAV_LAYER } from "@/components/ui/bottom-nav";
import { legacyCard } from "@/components/legacy/answer-card";
import { ChoiceCard } from "@/components/ui/choice-card";
import { ErrorMessage } from "@/components/ui/error-message";
import { ProgressBar } from "@/components/ui/progress-bar";
import { UI_VERSION } from "@/lib/ui-version";
import { SENSITIVE } from "@/lib/analytics";
import type { Question } from "@/lib/quiz/questions";
import { cn } from "@/lib/utils";

type QuizScreenProps = {
  question: Question;
  // 1 for the first question.
  step: number;
  total: number;
  // The age-specific line for the income question (rules v1.2, Q2), or null.
  help: string | null;
  // What the linked bank shows for this question ("From your bank: ..."), or null.
  fromBank?: string | null;
  selectedChoiceId: string | null;
  // Tapping an answer chooses it and moves on; the caller saves and advances.
  onChoose: (choiceId: string) => void;
  onBack: () => void;
  onClose: () => void;
  // True while the answer is being saved. Answers and Back are locked.
  pending?: boolean;
  // Shown under the answers when a save fails.
  error?: string | null;
};

// WCAG 2.2 SC 3.2.2 (On Input): a choice may only move the student on if they
// were told first. https://www.w3.org/WAI/WCAG22/Understanding/on-input.html
export const ADVANCE_HINT = "Tap an answer to go to the next question.";

const control =
  "flex size-12 items-center justify-center rounded-pill hover:bg-off-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-progress";

type QuizHeaderProps = { step: number; total: number; onBack: () => void; onClose: () => void; pending: boolean };

// The top of every quiz screen: the back arrow (no destination word, as
// drawn), "Question n of total", the close X and the progress bar.
export function QuizHeader({ step, total, onBack, onClose, pending }: QuizHeaderProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <button type="button" onClick={onBack} disabled={pending} aria-label="Back" className={control}>
          <Image src="/icons/arrow-left-dark.svg" alt="" width={48} height={48} />
        </button>
        <p className="text-body-s text-indigo-black">
          Question {step} of {total}
        </p>
        <button type="button" onClick={onClose} disabled={pending} aria-label="Close quiz" className={control}>
          <Image src="/icons/xmark-dark.svg" alt="" width={48} height={48} />
        </button>
      </div>
      <ProgressBar current={step} total={total} />
    </div>
  );
}

// One question per screen, from the newest hi-fi frames (397:1208 to 397:906).
// Each answer is a button: choosing it is the action, so arrow keys never move
// the student on by accident (native radios select on arrow keys).
export function QuizScreen({
  question,
  step,
  total,
  help,
  fromBank = null,
  selectedChoiceId,
  onChoose,
  onBack,
  onClose,
  pending = false,
  error = null,
}: QuizScreenProps) {
  const titleId = useId();
  const hintId = useId();
  const bankId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);

  // On each new question, move keyboard and screen reader focus to its title
  // (WCAG 2.4.3), so the move to the next question is announced.
  useEffect(() => {
    titleRef.current?.focus();
  }, [question.field]);

  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        <main className="flex flex-1 flex-col gap-6 px-6 pt-8 pb-6">
          <QuizHeader step={step} total={total} onBack={onBack} onClose={onClose} pending={pending} />

          {/* Keyed by question, so each new one fades up in its turn. */}
          <div key={`title-${question.field}`} className="flex animate-fade-up flex-col gap-2">
            <h1
              id={titleId}
              ref={titleRef}
              tabIndex={-1}
              className="font-heading text-h3 font-medium text-navy outline-none"
            >
              {question.title}
            </h1>
            {/* The income help line depends on the age answer. */}
            <p className={cn("text-body-s text-indigo-black/70", help && SENSITIVE)}>
              {help ? `${question.subtitle} ${help}` : question.subtitle}
            </p>
            {/* The student's own pay or card, read from their bank: masked in replays. */}
            {fromBank ? (
              <p id={bankId} className={cn("text-body-s font-medium text-navy", SENSITIVE)}>
                {fromBank}
              </p>
            ) : null}
            {step === 1 ? (
              <p id={hintId} className="text-body-s text-indigo-black/70">
                {ADVANCE_HINT}
              </p>
            ) : null}
          </div>

          {/* Answer labels are the student's answers (income, recent denial).
              Choice cards 12px apart, as the G1 frame lays them out (821:8383). */}
          <div
            key={`choices-${question.field}`}
            role="group"
            aria-labelledby={titleId}
            aria-describedby={[step === 1 ? hintId : null, fromBank ? bankId : null].filter(Boolean).join(" ") || undefined}
            className={cn(
              SENSITIVE,
              "stagger flex flex-col pt-2 [--stagger-offset:120ms]",
              UI_VERSION.choiceCard === "legacy" ? legacyCard.quizListGap(question.choices.length) : "gap-3",
            )}
          >
            {question.choices.map((choice) => (
              <ChoiceCard
                key={choice.id}
                state={choice.id === selectedChoiceId ? "selected" : "default"}
                aria-pressed={choice.id === selectedChoiceId}
                disabled={pending}
                onClick={() => onChoose(choice.id)}
                legacyClassName={legacyCard.quiz(question.choices.length > 2)}
              >
                {choice.label}
              </ChoiceCard>
            ))}
          </div>

          {error ? (
            <div className="animate-fade-up">
              <ErrorMessage>{error}</ErrorMessage>
            </div>
          ) : null}
        </main>
        <div className={NAV_LAYER}>
          <BottomNav />
        </div>
      </div>
    </div>
  );
}
