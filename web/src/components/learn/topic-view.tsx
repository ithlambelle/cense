import Link from "next/link";

import { AppHeader } from "@/components/ui/app-header";
import { BottomNav, NAV_LAYER } from "@/components/ui/bottom-nav";
import { choiceCardClass } from "@/components/ui/choice-card";
import { topicAnswers, type PennyTopic } from "@/lib/penny/answers";
import { learnAnswerPath, pennyPath, ROUTES } from "@/lib/routes";
import { type LearnAnswersLook, UI_VERSION } from "@/lib/ui-version";

// A topic page (Flow 5 A1, 144:3285; C21): Penny's checked answers for one
// topic as Choice cards, as on the quiz. Tapping one opens it as a page to
// read (answer-view.tsx; Ben, Dec 9), or in Ask Penny as it did before when
// UI_VERSION.learnAnswers is "chat" (lib/ui-version.ts).
export function TopicView({
  topic,
  answers = UI_VERSION.learnAnswers,
}: {
  topic: { slug: PennyTopic; label: string };
  // For tests; screens leave it to UI_VERSION.
  answers?: LearnAnswersLook;
}) {
  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        <AppHeader backHref={ROUTES.learn} backLabel="Learn" />
        <main className="stagger flex flex-1 flex-col gap-4 px-6 pt-4 pb-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-heading text-h2 font-medium text-navy">{topic.label}</h1>
            <p className="text-body-m text-indigo-black">Short answers from Penny, each checked against an official source.</p>
          </div>
          <ul className="flex flex-col gap-4">
            {topicAnswers(topic.slug).map((answer) => (
              <li key={answer.id}>
                <Link
                  href={answers === "page" ? learnAnswerPath(topic.slug, answer.id) : pennyPath(answer.id, topic.slug)}
                  className={choiceCardClass()}
                >
                  {answer.question}
                </Link>
              </li>
            ))}
          </ul>
          <p className="text-body-s text-indigo-black">Educational, not financial advice.</p>
        </main>
        <div className={NAV_LAYER}>
          <BottomNav />
        </div>
      </div>
    </div>
  );
}
