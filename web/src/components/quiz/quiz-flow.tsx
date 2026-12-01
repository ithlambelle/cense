"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { QuizScreen } from "@/components/quiz/quiz-screen";
import { SpendingScreen } from "@/components/quiz/spending-screen";
import { FailedScreen, LoadingScreen } from "@/components/shell/status-screens";
import { track } from "@/lib/analytics";
import type { QuizField } from "@/lib/analytics-catalog";
import { apiRequest, failureMessage, isUnauthorized } from "@/lib/api-client/client";
import { firstUnanswered, helpText, QUESTIONS, savedChoiceId, withChoice } from "@/lib/quiz/questions";
import type { QuizAnswers } from "@/lib/quiz/questions";
import {
  QUIZ_STEP_COUNT,
  sameSpending,
  spendingFromAnswers,
  withSpending,
  type SpendingAnswer,
} from "@/lib/quiz/spending";
import { ROUTES, signInPath } from "@/lib/routes";
import { useIsMounted } from "@/lib/use-is-mounted";
import { useLoaded, type LoadOutcome } from "@/lib/use-loaded";

type Draft = {
  answers: QuizAnswers;
  // QUESTIONS.length is the spending screen, after the last question.
  index: number;
  choiceIds: Record<string, string>;
  // True when the quiz was already complete when opened. A retake holds its
  // edits here and saves them once, at the last question, so closing
  // midway never leaves a result built from old and new answers mixed.
  retake: boolean;
};

// Reads the saved draft (empty answers before the first save, so a new
// student starts at the first question). Returns "signed-out" when the
// session has ended.
async function fetchDraft(): Promise<LoadOutcome<Draft>> {
  const result = await apiRequest("get", "/quiz");
  if (result.ok) {
    const answers = result.data.answers;
    const next = firstUnanswered(answers);
    return { status: "ready", data: { answers, index: next ?? 0, choiceIds: {}, retake: next === null } };
  }
  if (isUnauthorized(result)) return "signed-out";
  return { status: "failed", message: failureMessage(result) };
}

// How long the chosen answer shows its check before the next question appears,
// so the tap visibly registered. Feedback only: the save itself is not delayed.
export const CHOICE_FEEDBACK_MS = 300;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// The quiz against the API. Tapping an answer saves the whole draft and moves
// on. A retake saves only at the last question (see Draft). Answers are kept
// in memory only: never in the address bar, a cookie or browser storage.
// `backHref` is where the back arrow on the first question goes: where the
// quiz was opened from (Cards, Results), else Home.
export function QuizFlow({ backHref = ROUTES.home, studentOptions = false }: { backHref?: string; studentOptions?: boolean }) {
  const [review, setReview] = useState(false);
  const { loaded, retry } = useLoaded(fetchDraft, signInPath(ROUTES.quiz));
  if (loaded.status === "loading") return <LoadingScreen label="Loading your quiz" />;
  if (loaded.status === "failed") {
    return <FailedScreen title="We couldn’t load your quiz" message={loaded.message} onRetry={retry} />;
  }
  if (studentOptions && loaded.data.retake && !review) return (
    <main className="mx-auto flex min-h-dvh max-w-phone flex-col gap-4 p-6">
      <h1 className="font-heading text-h3">Your answers are saved</h1>
      <p>You can return to your matches without choosing a card or starting the quiz again.</p>
      <Link href={ROUTES.results} className={buttonVariants()}>See my saved matches</Link>
      <Button variant="secondary" onClick={() => setReview(true)}>Review or change my answers</Button>
    </main>
  );
  return <QuizSteps studentOptions={studentOptions} saved={loaded.data} backHref={backHref} />;
}

// One question at a time, starting from the saved draft.
function QuizSteps({ saved, backHref, studentOptions }: { saved: Draft; backHref: string; studentOptions: boolean }) {
  const router = useRouter();
  const isMounted = useIsMounted();
  const [draft, setDraft] = useState<Draft>(saved);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Starts from the saved answer, so a retake shows what was picked before.
  // Saved with the draft on Continue, never sent to analytics (lib/quiz/spending.ts).
  const [spending, setSpending] = useState<SpendingAnswer>(() => spendingFromAnswers(saved.answers));
  // Going back from the spending screen can save the last answer again; the
  // quiz still counts as completed once.
  const completed = useRef(false);

  const { answers, index, choiceIds, retake } = draft;
  const original = QUESTIONS[index];
  const question = studentOptions && original?.field === "recentDenial"
    ? { ...original, choices: [...original.choices, { id: "never-applied", label: "I’ve never applied for credit", stores: { recentDenial: false } }] }
    : original;
  const isLast = index === QUESTIONS.length - 1;

  async function choose(choiceId: string) {
    const choice = question.choices.find((entry) => entry.id === choiceId);
    if (!choice || saving) return;
    const nextAnswers = withChoice(answers, choice);
    const nextChoiceIds = { ...choiceIds, [question.field]: choiceId };
    setSaveError(null);
    setSaving(true);
    setDraft({ index, answers: nextAnswers, choiceIds: nextChoiceIds, retake });
    if (retake && !isLast) {
      // Nothing is saved yet: the edits stay here until the last question.
      track("quiz_step_completed", { step: index + 1, field: question.field as QuizField, retake });
      await wait(CHOICE_FEEDBACK_MS);
      setSaving(false);
      setDraft({ answers: nextAnswers, choiceIds: nextChoiceIds, retake, index: index + 1 });
      return;
    }
    // The API replaces the whole answers object, so the full draft is sent.
    const [result] = await Promise.all([
      apiRequest("put", "/quiz", { body: { answers: nextAnswers } }),
      wait(CHOICE_FEEDBACK_MS),
    ]);
    // The student left (the bottom bar stays usable while a save is in flight).
    if (!isMounted()) return;
    if (!result.ok) {
      setSaving(false);
      if (isUnauthorized(result)) {
        router.replace(signInPath(ROUTES.quiz));
        return;
      }
      setSaveError(failureMessage(result));
      return;
    }
    // A fresh quiz: nothing was saved before this answer.
    if (!retake && Object.keys(answers).length === 0) track("quiz_started");
    // The answer itself is never sent, only which question was answered.
    track("quiz_step_completed", { step: index + 1, field: question.field as QuizField, retake });
    // The six answers are saved, so the quiz counts as done here, once. The
    // spending screen comes next and is optional.
    if (isLast && !completed.current) {
      completed.current = true;
      track("quiz_completed", { retake });
    }
    setSaving(false);
    setDraft({ answers: nextAnswers, choiceIds: nextChoiceIds, retake, index: index + 1 });
  }

  // Saves the spending answer with the draft, then opens the result, which
  // ranks by it. Nothing changed (skipped on a fresh quiz, or a retake that
  // kept its picks) saves nothing. A failed save stays here with the error,
  // so the result is never ranked on an answer the student did not give.
  async function finish() {
    if (saving) return;
    const nextAnswers = withSpending(answers, spending);
    setSaveError(null);
    setSaving(true);
    if (!sameSpending(answers, nextAnswers)) {
      const result = await apiRequest("put", "/quiz", { body: { answers: nextAnswers } });
      if (!isMounted()) return;
      if (!result.ok) {
        setSaving(false);
        if (isUnauthorized(result)) {
          router.replace(signInPath(ROUTES.quiz));
          return;
        }
        setSaveError(failureMessage(result));
        return;
      }
      setDraft({ answers: nextAnswers, choiceIds, retake, index });
    }
    // Stays locked while the result screen loads. Replace, not push: the
    // browser's back button must not land on the finished quiz, which
    // restarts from the first question (solution interviews, 2026-10-17).
    router.replace(ROUTES.results);
  }

  function back() {
    setSaveError(null);
    if (index === 0) {
      router.push(backHref);
      return;
    }
    setDraft({ answers, choiceIds, retake, index: index - 1 });
  }

  if (index === QUESTIONS.length) {
    return (
      <SpendingScreen
        step={index + 1}
        total={QUIZ_STEP_COUNT}
        value={spending}
        onChange={(next) => {
          setSaveError(null);
          setSpending(next);
        }}
        onContinue={finish}
        onBack={back}
        onClose={() => router.push(ROUTES.home)}
        pending={saving}
        error={saveError}
      />
    );
  }

  return (
    <QuizScreen
      studentOptions={studentOptions}
      question={question}
      step={index + 1}
      total={QUIZ_STEP_COUNT}
      help={helpText(question, answers)}
      selectedChoiceId={choiceIds[question.field] ?? savedChoiceId(question, answers)}
      onChoose={choose}
      onBack={back}
      onClose={() => router.push(ROUTES.home)}
      pending={saving}
      error={saveError}
    />
  );
}
