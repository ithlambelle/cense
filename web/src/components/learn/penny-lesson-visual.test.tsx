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
 expect(link.getAttribute("href")).toBe(`/illustrations/penny-lessons/flat-v2/${answerId}.svg`);
});

it("can stop and replay illustration motion while retaining a static reduced-motion source", () => {
 const {container} = render(<PennyLessonVisual answerId="student-budget" />);
 const img = container.querySelector("img")!;
 expect(img.getAttribute("src")).toContain("student-budget.svg?play=0");
 expect(container.querySelector("source")?.getAttribute("media")).toBe("(prefers-reduced-motion: reduce)");
 expect(container.querySelector("source")?.getAttribute("srcset")).toContain("student-budget-still.svg");
 fireEvent.click(screen.getByRole("checkbox", {name: "Keep illustration still"}));
 expect(img.getAttribute("src")).toContain("student-budget-still.svg");
 fireEvent.click(screen.getByRole("button", {name: "Replay illustration"}));
 expect(img.getAttribute("src")).toContain("student-budget.svg?play=1");
 expect((screen.getByRole("checkbox", {name:"Keep illustration still"}) as HTMLInputElement).checked).toBe(false);
});
