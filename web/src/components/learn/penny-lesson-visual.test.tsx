// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PennyLessonVisual } from "./penny-lesson-visual";
describe("checked Penny visuals", () => {
 it("illustrates utilization with explicit example numbers and a replay control", () => {
  render(<PennyLessonVisual answerId="credit-limit-utilization" />);
  expect(screen.getByText("$200 ÷ $1,000 × 100 = 20%")).toBeTruthy();
  expect(screen.getByText(/not your balance/)).toBeTruthy();
  fireEvent.click(screen.getByText("Explore the explanation"));
  fireEvent.click(screen.getByRole("button", { name: "Replay the steps" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
 });
 it("never invents a visual for an unknown/model answer", () => {
  const { container } = render(<PennyLessonVisual answerId="unverified-model-answer" />);
  expect(container.innerHTML).toBe("");
 });
});

it.each(["student-budget", "fixed-vs-variable", "needs-vs-wants", "credit-limit-utilization", "secured-card", "avoid-interest", "emergency-fund", "automatic-saving"])("shows real artwork for %s without hiding it behind a disclosure", (answerId) => {
 const {container} = render(<PennyLessonVisual answerId={answerId} />);
 const image = container.querySelector("img")!;
 expect(image).toBeTruthy(); expect(image.getAttribute("alt")?.length).toBeGreaterThan(30);
 expect(image.closest("details")).toBeNull();
 const link = screen.getByRole("link", {name: /Open full-size illustration/});
 expect(link.getAttribute("href")).toBe(`/illustrations/penny-lessons/matched-v3/${answerId}.png`);
});

it("can keep the illustration still and replay the character/prop motion", () => {
 const {container} = render(<PennyLessonVisual answerId="student-budget" />);
 const img = container.querySelector("img")!;
 expect(img.getAttribute("class")).toContain("characterMotion");
 fireEvent.click(screen.getByRole("checkbox", {name: "Keep illustration still"}));
 expect(container.querySelector("img")?.getAttribute("class")).not.toContain("characterMotion");
 fireEvent.click(screen.getByRole("button", {name: "Replay illustration"}));
 const restarted = container.querySelector("img")!;
 expect(restarted).not.toBe(img);
 expect(restarted.getAttribute("class")).toContain("characterMotion");
 expect((screen.getByRole("checkbox", {name:"Keep illustration still"}) as HTMLInputElement).checked).toBe(false);
});
