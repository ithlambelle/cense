// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PennyLessonVisual } from "./penny-lesson-visual";
describe("checked Penny visuals", () => {
 it("illustrates utilization with explicit example numbers and a replay control", () => {
  render(<PennyLessonVisual answerId="credit-limit-utilization" />);
  expect(screen.getByText("$200 ÷ $1,000 × 100 = 20%")).toBeTruthy();
  expect(screen.getByText(/not your balance/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Replay the steps" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
 });
 it("never invents a visual for an unknown/model answer", () => {
  const { container } = render(<PennyLessonVisual answerId="unverified-model-answer" />);
  expect(container.innerHTML).toBe("");
 });
});
