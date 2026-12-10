import type { Metadata } from "next";

import { QuizFlow } from "@/components/quiz/quiz-flow";
import { loadFromBank } from "@/lib/quiz/load-from-bank";
import { quizBackHref, ROUTES } from "@/lib/routes";
import { requireStudent } from "@/lib/session";

export const metadata: Metadata = { title: "Quiz | CENSE" };

// ?from= is where the quiz was opened (Cards or Results): the back arrow on
// the first question returns there. With a bank linked, what it shows (pay,
// a credit card) is filled in for the student to confirm (lib/quiz/from-bank.ts).
export default async function QuizPage({ searchParams }: PageProps<"/quiz">) {
  const student = await requireStudent(ROUTES.quiz);
  const [{ from }, fromBank] = await Promise.all([searchParams, loadFromBank(student)]);
  return <QuizFlow backHref={quizBackHref(from)} fromBank={fromBank} />;
}
