// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PREAPPROVAL_LINE, PREAPPROVAL_LINK } from "@/lib/copy/issuer";
import { findAnswer } from "@/lib/penny/answers";
import { pennyBackLink } from "@/lib/penny/navigation";

import { SoftCheckNote } from "./soft-check-note";

describe("SoftCheckNote", () => {
  it("links to an answer Penny has, one that says a soft check does not affect a score and names an official source", () => {
    const answer = findAnswer(PREAPPROVAL_LINK.answerId);
    expect(answer).toBeDefined();
    expect(answer!.answer).toMatch(/soft inquir/i);
    expect(answer!.answer).toMatch(/do not affect your credit scores/i);
    expect(new URL(answer!.source.url).hostname).toMatch(/\.gov$/);
  });

  it("says the line and offers See why, named in full for a screen reader", () => {
    render(<SoftCheckNote from="results" />);
    const line = screen.getByText(PREAPPROVAL_LINE);
    expect(line.className).toContain("text-center");
    const link = screen.getByRole("link", { name: "See why this check won’t affect your credit score" });
    // The name starts with the words on screen, so voice control finds it.
    expect(link.textContent).toBe("See why");
    expect(link.getAttribute("href")).toBe("/learn/penny?answer=preapproval-vs-applying&from=results");
    // A 44px tap area, with room so it never covers the buttons above and below.
    expect(link.className).toContain("after:-inset-3.5");
    expect(line.className).toContain("my-1");
  });

  it("Ask Penny's back arrow returns to where the link was tapped", () => {
    expect(pennyBackLink("results")).toEqual({ href: "/results", label: "Your match" });
  });

  it("leaves the link out with nowhere to return to (a signed-out visitor)", () => {
    render(<SoftCheckNote from={null} />);
    expect(screen.getByText(PREAPPROVAL_LINE)).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
