"use client";

import { useEffect, useId, useRef } from "react";

import { QuizHeader } from "@/components/quiz/quiz-screen";
import { BottomNav, NAV_LAYER } from "@/components/ui/bottom-nav";
import { Button } from "@/components/ui/button";
import { legacyCard } from "@/components/legacy/answer-card";
import { ChoiceCard } from "@/components/ui/choice-card";
import { ErrorMessage } from "@/components/ui/error-message";
import { SENSITIVE } from "@/lib/analytics";
import {
  SPENDING_AMOUNTS,
  SPENDING_CATEGORIES,
  SPENDING_COPY,
  toggleAmount,
  toggleCategory,
  type SpendingAnswer,
  type SpendingOption,
} from "@/lib/quiz/spending";
import { cn } from "@/lib/utils";

type SpendingScreenProps = {
  step: number;
  total: number;
  value: SpendingAnswer;
  onChange: (next: SpendingAnswer) => void;
  // Moves on with or without picks: the question can be skipped.
  onContinue: () => void;
  onBack: () => void;
  onClose: () => void;
  pending?: boolean;
  // A failed save of the answer, shown under Continue as on the other questions.
  error?: string | null;
};

// The spending question (Figma 144:2635, values from get_design_context): up to two categories, then one rough
// monthly amount, on one screen. Unlike the other questions a tap only picks
// and Continue moves on. Each answer is the Design System's Choice card ·
// borderless (G1, 765:2498): Off-white until picked, solid Violet once picked,
// with no check. The frame draws no
// Continue; it is the design system's primary button. The answer is saved on
// Continue (lib/quiz/spending.ts).
export function SpendingScreen({
  step,
  total,
  value,
  onChange,
  onContinue,
  onBack,
  onClose,
  pending = false,
  error = null,
}: SpendingScreenProps) {
  const titleId = useId();
  const subtitleId = useId();
  const amountId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Announce the new screen, as the other questions do (WCAG 2.4.3).
  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  function card(option: SpendingOption, selected: boolean, onPick: () => void) {
    return (
      <ChoiceCard
        key={option.id}
        state={selected ? "selected" : "default"}
        multiple
        legacyClassName={legacyCard.spending}
        aria-pressed={selected}
        disabled={pending}
        onClick={onPick}
      >
        {option.label}
      </ChoiceCard>
    );
  }

  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        <main className="flex flex-1 flex-col gap-4 px-6 pt-8 pb-6">
          <QuizHeader step={step} total={total} onBack={onBack} onClose={onClose} pending={pending} />

          <div className="flex animate-fade-up flex-col gap-4">
            <h1
              id={titleId}
              ref={titleRef}
              tabIndex={-1}
              className="font-heading text-h3 font-medium text-navy outline-none"
            >
              {SPENDING_COPY.title}
            </h1>
            <p id={subtitleId} className="text-body-s leading-[normal] text-indigo-black/70">
              {SPENDING_COPY.subtitle}
            </p>
          </div>

          {/* The picks are the student's answers: masked from session replay. */}
          <div
            role="group"
            aria-labelledby={titleId}
            aria-describedby={subtitleId}
            className={cn(SENSITIVE, "stagger flex flex-col gap-4 [--stagger-offset:120ms]")}
          >
            {SPENDING_CATEGORIES.map((option) =>
              card(option, value.categories.includes(option.id), () =>
                onChange({ ...value, categories: toggleCategory(value.categories, option.id) }),
              ),
            )}
          </div>

          <p id={amountId} className="text-body-s leading-[normal] text-indigo-black">
            {SPENDING_COPY.amountLabel}
          </p>
          <div role="group" aria-labelledby={amountId} className={cn(SENSITIVE, "flex flex-col gap-4")}>
            {SPENDING_AMOUNTS.map((option) =>
              card(option, value.amount === option.id, () =>
                onChange({ ...value, amount: toggleAmount(value.amount, option.id) }),
              ),
            )}
          </div>

          <Button className="mt-2" pending={pending} onClick={onContinue}>
            Continue
          </Button>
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
