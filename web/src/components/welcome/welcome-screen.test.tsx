// @vitest-environment jsdom
// Created with Claude Code (2026-12-09). The landing page says what Cense
// does: two visitors in usability sessions could not tell from the headline.
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/image", () => ({ default: () => null }));

import { WELCOME_LINE, WelcomeScreen } from "./welcome-screen";

describe("the landing page", () => {
  it("says what Cense does in one line under the headline", () => {
    render(<WelcomeScreen />);
    const headline = screen.getByRole("heading", { level: 1 });
    expect(headline.textContent).toBe("Let’s makeCense of money.");
    const line = screen.getByText(WELCOME_LINE);
    expect(line.tagName).toBe("P");
    expect(headline.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Short, plain, and only what every visitor gets: no promise about approval,
    // and nothing about safe to spend, which needs a linked bank.
    expect(WELCOME_LINE).toBe("Find a first credit card that fits you. Free for students.");
    expect(WELCOME_LINE.length).toBeLessThanOrEqual(60);
  });

  it("keeps the three ways in, in the frame's order", () => {
    render(<WelcomeScreen />);
    expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Get started", "/sign-up"],
      ["I already have an account", "/sign-in"],
      ["Browse cards", "/cards"],
    ]);
  });
});
