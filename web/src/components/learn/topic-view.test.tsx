// @vitest-environment jsdom
// Created with Claude Code (2026-12-09). Where a question tapped on a Learn
// topic leads: its page to read, or Ask Penny when the old way is switched
// back on (lib/ui-version.ts).
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/ui/bottom-nav", () => ({ BottomNav: () => <nav aria-label="Main" />, NAV_LAYER: "" }));

import { UI_VERSION } from "@/lib/ui-version";

import { TopicView } from "./topic-view";

const CREDIT = { slug: "credit", label: "Credit" } as const;

function questionLinks() {
  return within(screen.getByRole("list"))
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);
}

describe("TopicView", () => {
  it("opens each question as a page to read", () => {
    expect(UI_VERSION.learnAnswers).toBe("page");
    render(<TopicView topic={CREDIT} />);
    expect(questionLinks().slice(0, 3)).toEqual([
      ["How does a credit card work?", "/learn/credit/credit-card-basics"],
      ["What is a credit score?", "/learn/credit/credit-score"],
      ["Preapproval vs. applying", "/learn/credit/preapproval-vs-applying"],
    ]);
    expect(questionLinks()).toHaveLength(7);
  });

  it("can be switched back to opening each question in Ask Penny", () => {
    render(<TopicView topic={CREDIT} answers="chat" />);
    expect(questionLinks()[1]).toEqual(["What is a credit score?", "/learn/penny?answer=credit-score&from=credit"]);
  });
});
