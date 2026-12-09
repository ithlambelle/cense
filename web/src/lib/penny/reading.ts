// Created with Claude Code (2026-12-09). A checked answer as a page to read
// (Learn, inside a topic) instead of a chat bubble. Two students trusted the
// same words less in a chat ("the chatbot thing makes you slightly less
// trusting of the information", Nov 22), and one wanted the source in view
// while reading. This file holds what that page needs and nothing it shows:
// where an answer sits in its topic, and the answer cut into its sentences.
import { findAnswer, findTopic, TOPIC_QUESTIONS, type PennyAnswer, type PennyTopic } from "./answers";

// The answer's own sentences, in order, so the page can set the first one
// apart and give each of the rest its own line. Presentation only: the words
// were reviewed against their source and are never changed here. Joined with
// single spaces the pieces are the stored answer, character for character
// (reading.test.ts proves it for every answer).
export function answerPieces(answer: string): string[] {
  return answer.split(/(?<=[.?])\s+/);
}

// The site a source link opens, as a student would say it ("studentaid.gov").
export function sourceSite(url: string): string {
  return new URL(url).hostname.replace(/^(www|files)\./, "");
}

export type AnswerReading = {
  topic: { slug: PennyTopic; label: string };
  answer: PennyAnswer;
  // Where the answer sits in its topic's list, counted from 1.
  position: number;
  total: number;
  // The question after it in the topic, or null on the last one.
  next: PennyAnswer | null;
};

// The page for one question on a topic's list. Null for an unknown topic or
// answer, and for an answer the topic page does not list (Learn's two
// starters), so every page here is one a student can reach by tapping.
export function answerReading(topicSlug: string, answerId: string): AnswerReading | null {
  const topic = findTopic(topicSlug);
  if (!topic) return null;
  const ids: readonly string[] = TOPIC_QUESTIONS[topic.slug];
  const index = ids.indexOf(answerId);
  const answer = index >= 0 ? findAnswer(answerId) : undefined;
  if (!answer) return null;
  const next = index + 1 < ids.length ? (findAnswer(ids[index + 1]) ?? null) : null;
  return { topic, answer, position: index + 1, total: ids.length, next };
}
