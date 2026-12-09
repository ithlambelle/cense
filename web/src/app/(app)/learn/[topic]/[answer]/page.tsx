// Created with Claude Code (2026-12-09). The address of one checked answer as
// a page to read, inside its topic: /learn/credit/credit-score. A topic's
// questions open here (components/learn/answer-view.tsx); Ask Penny keeps its
// own address, /learn/penny.
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AnswerView } from "@/components/learn/answer-view";
import { answerReading } from "@/lib/penny/reading";
import { learnAnswerPath } from "@/lib/routes";
import { requireStudent } from "@/lib/session";

export async function generateMetadata({ params }: PageProps<"/learn/[topic]/[answer]">): Promise<Metadata> {
  const { topic, answer } = await params;
  const reading = answerReading(topic, answer);
  return { title: reading ? `${reading.answer.question} | CENSE` : "Learn | CENSE" };
}

export default async function AnswerPage({ params }: PageProps<"/learn/[topic]/[answer]">) {
  const { topic, answer } = await params;
  await requireStudent(learnAnswerPath(topic, answer));
  const reading = answerReading(topic, answer);
  if (!reading) notFound();
  return <AnswerView reading={reading} />;
}
