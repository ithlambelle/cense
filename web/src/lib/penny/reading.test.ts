// Created with Claude Code (2026-12-09). The readable answer page shows a
// checked answer cut into its sentences. These tests prove the cut never
// changes a reviewed word, and that each page knows its place in its topic.
import { describe, expect, it } from "vitest";

import { PENNY_ANSWERS, PENNY_TOPICS, STARTER_IDS, TOPIC_QUESTIONS } from "./answers";
import { answerPieces, answerReading, sourceSite } from "./reading";

describe("answerPieces", () => {
  it.each(PENNY_ANSWERS.map((a) => [a.id, a] as const))("%s: the pieces are the stored answer, word for word", (_id, answer) => {
    expect(answerPieces(answer.answer).join(" ")).toBe(answer.answer);
  });

  it.each(PENNY_ANSWERS.map((a) => [a.id, a] as const))("%s: every piece is a whole sentence, with a key point and more", (_id, answer) => {
    const pieces = answerPieces(answer.answer);
    // A key point and at least one more line: never one block of text.
    expect(pieces.length).toBeGreaterThanOrEqual(2);
    for (const piece of pieces) {
      // Starts like a sentence and ends at its full stop, so an abbreviation
      // ("vs. applying") added to an answer later cannot be cut in two unseen.
      expect(piece).toMatch(/^[A-Z0-9]/);
      expect(piece).toMatch(/\.$/);
      expect(piece.trim()).toBe(piece);
    }
  });
});

describe("sourceSite", () => {
  it("names the site a source link opens", () => {
    expect(sourceSite("https://www.consumerfinance.gov/ask-cfpb/what-is-a-credit-score-en-315/")).toBe("consumerfinance.gov");
    expect(sourceSite("https://files.consumerfinance.gov/f/documents/a.pdf")).toBe("consumerfinance.gov");
    expect(sourceSite("https://studentaid.gov/manage-loans/default")).toBe("studentaid.gov");
  });
});

describe("answerReading", () => {
  it("gives every question a topic lists its place and the question after it", () => {
    for (const topic of PENNY_TOPICS) {
      const ids = TOPIC_QUESTIONS[topic.slug];
      ids.forEach((id, index) => {
        const reading = answerReading(topic.slug, id);
        expect(reading?.answer.id).toBe(id);
        expect(reading?.topic).toEqual(topic);
        expect(reading?.position).toBe(index + 1);
        expect(reading?.total).toBe(ids.length);
        expect(reading?.next?.id ?? null).toBe(ids[index + 1] ?? null);
      });
    }
  });

  it("has no page for an unknown topic or answer, another topic's answer, or a starter the topic does not list", () => {
    expect(answerReading("crypto", "credit-score")).toBeNull();
    expect(answerReading("credit", "nope")).toBeNull();
    expect(answerReading("saving", "credit-score")).toBeNull();
    expect(answerReading("penny", "credit-score")).toBeNull();
    for (const id of STARTER_IDS) {
      const topic = PENNY_ANSWERS.find((answer) => answer.id === id)!.topic;
      expect(answerReading(topic, id)).toBeNull();
    }
  });
});
