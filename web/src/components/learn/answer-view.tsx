// Created with Claude Code (2026-12-09). One checked answer as a page to read,
// opened from a Learn topic. Students trusted the same reviewed words less as
// a chat bubble and wanted the source in view (Abhi, Nov 22; Mikhaela, Nov 9),
// so a topic's questions now open here and the chat stays one tap away.
import ArrowUpRightFromSquare from "@gravity-ui/icons/ArrowUpRightFromSquare";
import Link from "next/link";

import { AnswerReadEvent } from "@/components/learn/answer-read-event";
import { MascotStill } from "@/components/mascot/mascot";
import { AppHeader } from "@/components/ui/app-header";
import { BottomNav, NAV_LAYER } from "@/components/ui/bottom-nav";
import { ButtonChevron, buttonVariants } from "@/components/ui/button";
import { LIST_ROW, ListRowText, SectionHeading } from "@/components/ui/list-row";
import { answerPieces, sourceSite, type AnswerReading } from "@/lib/penny/reading";
import { learnAnswerPath, learnTopicPath, pennyPath, ROUTES } from "@/lib/routes";

// The readable answer (Ben, Dec 9: "formatted well and more engaging", "split
// up the text to make it more digestible"). Not drawn in Figma yet, so it is
// put together from Design System parts and nothing new. The nearest drawn
// screen is the Lesson card (371:11379, lessons C22, not built), which gives
// the title and body sizes and the primary button; this page is set left,
// like the topic page it opens from (371:11262).
// - Header, Back (371:3217) to the topic.
// - The question as the page's heading.
// - The answer's first sentence, its key point, in Explainer / Penny why
//   (134:587): Penny beside Sora 16 on the Light Blue tint. That card is
//   never tappable, so it cannot be mistaken for a question to pick. Penny is
//   the still used on reading screens, in a white circle, because the 32px
//   avatar the frame draws is too faint on the tint.
// - Each later sentence as its own bullet, in the app's usual list.
// - The source as a List row (371:3199): its full name, the site it opens,
//   and an arrow that says it leaves Cense.
// - The app's primary then secondary pair: the next question in the topic,
//   then Ask Penny about this, which opens the chat on this question.
// The words are the stored answer's, in order, cut only at its own sentence
// ends (answerPieces); answer-view.test.tsx checks every answer.
export function AnswerView({ reading }: { reading: AnswerReading }) {
  const { topic, answer, position, total, next } = reading;
  const [keyPoint, ...rest] = answerPieces(answer.answer);
  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <AnswerReadEvent answerId={answer.id} />
      <div className="flex w-full max-w-phone flex-col">
        <AppHeader backHref={learnTopicPath(topic.slug)} backLabel={topic.label} />
        <main className="stagger flex flex-1 flex-col gap-4 px-6 pt-1 pb-6">
          <div className="flex flex-col gap-1">
            <p className="text-body-s text-indigo-black/70">
              {position} of {total} in {topic.label}
            </p>
            <h1 className="font-heading text-h3 font-medium text-navy">{answer.question}</h1>
          </div>

          <div data-answer className="flex flex-col gap-4">
            <div className="flex items-start gap-3 rounded-card bg-light-blue/50 p-[18px]">
              <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-pill bg-white">
                <MascotStill pose="happy" size={40} />
              </span>
              <p className="min-w-0 flex-1 font-heading text-[16px] leading-[23px] font-medium text-navy">{keyPoint}</p>
            </div>
            {/* A checked answer's illustration, when it has one, goes here:
                after the key point and before the rest. */}
            <ul className="flex list-disc flex-col gap-2.5 pl-5 text-body-m text-indigo-black marker:text-violet">
              {rest.map((sentence) => (
                <li key={sentence}>{sentence}</li>
              ))}
            </ul>
          </div>

          <section aria-labelledby="answer-source" className="flex flex-col">
            <SectionHeading id="answer-source">Source</SectionHeading>
            <a href={answer.source.url} target="_blank" rel="noopener noreferrer" className={LIST_ROW}>
              <ListRowText title={answer.source.name} subtitle={sourceSite(answer.source.url)} />
              <ArrowUpRightFromSquare aria-hidden="true" width={16} height={16} className="shrink-0 text-indigo-black" />
            </a>
          </section>

          <div className="flex flex-col gap-2">
            {next ? (
              <>
                <p className="text-body-s text-indigo-black/70">Next: {next.question}</p>
                {/* Replaces this page, so Back always returns to the topic's list. */}
                <Link href={learnAnswerPath(topic.slug, next.id)} replace className={buttonVariants()}>
                  Next question
                  <ButtonChevron />
                </Link>
              </>
            ) : (
              <Link href={ROUTES.learn} className={buttonVariants()}>
                More topics
                <ButtonChevron />
              </Link>
            )}
            <Link href={pennyPath(answer.id, topic.slug)} className={buttonVariants({ variant: "secondary" })}>
              Ask Penny about this
            </Link>
          </div>
          <p className="text-body-s text-indigo-black">Educational, not financial advice.</p>
        </main>
        <div className={NAV_LAYER}>
          <BottomNav />
        </div>
      </div>
    </div>
  );
}
