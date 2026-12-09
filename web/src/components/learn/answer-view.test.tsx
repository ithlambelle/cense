// @vitest-environment jsdom
// Created with Claude Code (2026-12-09). The readable answer page (Learn): the
// reviewed words on screen are the stored answer's, the source is named and
// linked, the ways on are there, and a read answer is counted apart from a
// chat question.
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/ui/bottom-nav", () => ({ BottomNav: () => <nav aria-label="Main" />, NAV_LAYER: "" }));

// The real track(), which checks every event against the catalog, watched.
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("@/lib/analytics", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/analytics")>();
  analytics.track.mockImplementation(actual.track);
  return { ...actual, track: analytics.track };
});

import { PENNY_ANSWERS, PENNY_TOPICS, TOPIC_QUESTIONS } from "@/lib/penny/answers";
import { answerReading, type AnswerReading } from "@/lib/penny/reading";

import { AnswerView } from "./answer-view";

function reading(topic: string, id: string): AnswerReading {
  const found = answerReading(topic, id);
  if (!found) throw new Error(`no page for ${topic}/${id}`);
  return found;
}

// The answer as a student reads it: each piece on the page, in order.
function shownAnswer(container: HTMLElement): string {
  const pieces = container.querySelectorAll("[data-answer] p, [data-answer] li");
  return [...pieces].map((piece) => piece.textContent).join(" ");
}

afterEach(() => {
  analytics.track.mockClear();
});

describe("AnswerView", () => {
  // Every checked answer, the two starters no topic lists included, so the
  // layout can never show different words from the ones that were reviewed.
  it.each(PENNY_ANSWERS.map((answer) => [answer.id, answer] as const))("%s shows the stored answer word for word", (_id, answer) => {
    const topic = PENNY_TOPICS.find((entry) => entry.slug === answer.topic)!;
    const { container } = render(<AnswerView reading={{ topic, answer, position: 1, total: 1, next: null }} />);
    expect(shownAnswer(container)).toBe(answer.answer);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(answer.question);
    cleanup();
  });

  it("is a page to read, not a chat: the question as the title, the key point first, then one line per sentence", () => {
    const page = reading("credit", "preapproval-vs-applying");
    const { container } = render(<AnswerView reading={page} />);
    expect(screen.getByRole("heading", { level: 1, name: "Preapproval vs. applying" })).toBeTruthy();
    expect(screen.getByText("3 of 7 in Credit")).toBeTruthy();
    expect(container.querySelector("[data-answer] p")?.textContent).toBe(
      "Preapproved offers usually come from a lender (like a credit card company) prescreening your credit file, which counts as a soft inquiry.",
    );
    expect(within(screen.getByRole("list")).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Soft inquiries do not affect your credit scores.",
      "Applying is what triggers a hard inquiry.",
      "Lenders use it to decide on approval, and hard inquiries can affect your score.",
    ]);
    expect(screen.queryByRole("log")).toBeNull();
    expect(screen.getByText("Educational, not financial advice.")).toBeTruthy();
  });

  it("names the source in full, whatever its name is, with the site it opens", () => {
    const page = reading("saving", "fdic-insurance");
    const named = { ...page, answer: { ...page.answer, source: { ...page.answer.source, name: "Federal Deposit Insurance Corporation (FDIC)" } } };
    render(<AnswerView reading={named} />);
    const source = within(screen.getByRole("region", { name: "Source" })).getByRole("link");
    expect(source.textContent).toBe("Federal Deposit Insurance Corporation (FDIC)fdic.gov");
    expect(source.getAttribute("href")).toBe(page.answer.source.url);
    expect(source.getAttribute("target")).toBe("_blank");
    expect(source.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("leads on to the next question in the topic, and back to the topic", () => {
    render(<AnswerView reading={reading("credit", "preapproval-vs-applying")} />);
    expect(screen.getByText("Next: How do I avoid paying interest?")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Next question" }).getAttribute("href")).toBe("/learn/credit/avoid-interest");
    const back = screen.getByRole("link", { name: "Back to Credit" });
    expect(back.getAttribute("href")).toBe("/learn/credit");
  });

  it("ends a topic with the way to the other topics", () => {
    const last = TOPIC_QUESTIONS.credit.at(-1)!;
    render(<AnswerView reading={reading("credit", last)} />);
    expect(screen.queryByRole("link", { name: "Next question" })).toBeNull();
    expect(screen.getByRole("link", { name: "More topics" }).getAttribute("href")).toBe("/learn");
  });

  it("opens Ask Penny on this question, with the way back to its topic", () => {
    render(<AnswerView reading={reading("credit", "preapproval-vs-applying")} />);
    expect(screen.getByRole("link", { name: "Ask Penny about this" }).getAttribute("href")).toBe(
      "/learn/penny?answer=preapproval-vs-applying&from=credit",
    );
  });

  it("counts the answer as read once, as a page, with only its catalog id", () => {
    const { rerender } = render(<AnswerView reading={reading("credit", "credit-score")} />);
    rerender(<AnswerView reading={reading("credit", "credit-score")} />);
    expect(analytics.track.mock.calls).toEqual([
      ["penny_question_asked", { source: "topic", outcome: "answered", answer_id: "credit-score", surface: "page" }],
    ]);
    // Next question swaps the answer in place: the new one is counted too.
    rerender(<AnswerView reading={reading("credit", "preapproval-vs-applying")} />);
    expect(analytics.track.mock.calls.at(-1)).toEqual([
      "penny_question_asked",
      { source: "topic", outcome: "answered", answer_id: "preapproval-vs-applying", surface: "page" },
    ]);
    expect(analytics.track).toHaveBeenCalledTimes(2);
  });
});
