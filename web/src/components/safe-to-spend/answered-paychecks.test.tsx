// @vitest-environment jsdom
// Created with Claude Code (2026-12-08). Profile, "Paychecks you answered":
// each answer about a payer with Undo, so a No is never forever.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, replace }) }));
vi.mock("@/lib/analytics", () => ({ SENSITIVE: "ph-sensitive", track: vi.fn() }));

import { AnsweredPaychecks } from "./answered-paychecks";

const A = "a".repeat(64);
const B = "b".repeat(64);
const PAYCHECKS = [
  { key: A, name: "Lab Stipend", answer: "no" as const },
  { key: B, name: null, answer: "biweekly" as const },
];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Paychecks you answered", () => {
  it("lists each payer by today's name with what the student said, and an Undo named for screen readers", () => {
    render(<AnsweredPaychecks paychecks={PAYCHECKS} undo={vi.fn()} />);
    expect(screen.getByRole("heading", { level: 1, name: "Paychecks you answered" })).toBeTruthy();
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual(["Lab StipendNot your paycheckUndo", "A payer not seen latelyEvery two weeksUndo"]);
    expect(within(rows[0]).getByText("Lab Stipend").className).toContain("ph-sensitive");
    expect(screen.getByRole("button", { name: "Undo: Lab Stipend, Not your paycheck" }).getAttribute("type")).toBe("button");
  });

  it("Undo deletes the answer, reads the page again, and moves focus to what happened", async () => {
    const undo = vi.fn().mockResolvedValue({ kind: "ok", data: { paychecks: [] } });
    render(<AnsweredPaychecks paychecks={PAYCHECKS} undo={undo} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Undo: Lab Stipend, Not your paycheck" })));
    expect(undo).toHaveBeenCalledWith(A);
    expect(refresh).toHaveBeenCalled();
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Undone. We’ll ask again when we see it.");
    expect(document.activeElement).toBe(status);
  });

  it("a failed undo says why; nothing answered says so", async () => {
    const undo = vi.fn().mockResolvedValue({ kind: "failed", code: "not_answered", message: "That answer is already gone." });
    const { rerender } = render(<AnsweredPaychecks paychecks={PAYCHECKS} undo={undo} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Undo: Lab Stipend, Not your paycheck" })));
    expect(screen.getByText("That answer is already gone.")).toBeTruthy();
    rerender(<AnsweredPaychecks paychecks={[]} undo={undo} />);
    expect(screen.getByText("Nothing answered yet.")).toBeTruthy();
  });
});
