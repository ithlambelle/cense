// Created with Claude Code (2026-12-09). How Home tells the database its
// next step for the next step email: the switch, which step counts as
// waiting, and that a failed call can never fail Home.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Student } from "@/lib/api/auth";
import { NEXT_STEP_IDS } from "@/lib/home/next-step";

import { loadNextStepsSetting, nextStepEmailsOn, recordNextStep, stepToRecord } from "./next-step-record";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("nextStepEmailsOn", () => {
  it.each([
    [undefined, false],
    ["", false],
    ["off", false],
    ["true", false],
    ["1", false],
    ["On", false],
    ["on", true],
    [" on ", true],
  ])("NEXT_STEP_EMAILS=%j is %j", (value, on) => {
    expect(nextStepEmailsOn({ NEXT_STEP_EMAILS: value })).toBe(on);
  });
});

describe("stepToRecord", () => {
  it("is the step Home shows, for every step", () => {
    for (const id of NEXT_STEP_IDS) expect(stepToRecord({ id }, false)).toBe(id);
  });

  it("is nothing when Home shows no step", () => {
    expect(stepToRecord(null, false)).toBeNull();
    expect(stepToRecord(null, true)).toBeNull();
  });

  it("is nothing for Your goals once the plan is accepted: there is nothing left to do", () => {
    expect(stepToRecord({ id: "your_goals" }, true)).toBeNull();
    expect(stepToRecord({ id: "your_goals" }, false)).toBe("your_goals");
    // an accepted plan only quiets Your goals
    expect(stepToRecord({ id: "turn_on_autopay" }, true)).toBe("turn_on_autopay");
  });
});

describe("recordNextStep", () => {
  const student = (rpc: (name: string, args: unknown) => unknown) => ({ supabase: { rpc } }) as unknown as Pick<Student, "supabase">;

  it("tells the database the step, or null for none", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    await recordNextStep(student(rpc), "check_budget");
    await recordNextStep(student(rpc), null);
    expect(rpc.mock.calls).toEqual([
      ["record_next_step", { p_step: "check_budget" }],
      ["record_next_step", { p_step: null }],
    ]);
  });

  it("never throws: an error or a thrown call is logged with a code only", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(recordNextStep(student(async () => ({ data: null, error: { code: "PGRST202", message: "secret detail" } })), "link_bank")).resolves.toBeUndefined();
    await expect(recordNextStep(student(async () => { throw new Error("network down"); }), "link_bank")).resolves.toBeUndefined();
    expect(warn.mock.calls.map(([line]) => JSON.parse(line as string))).toEqual([
      { event: "next_step_record_failed", code: "PGRST202" },
      { event: "next_step_record_failed", code: "unexpected" },
    ]);
  });
});

describe("loadNextStepsSetting", () => {
  const student = (answer: unknown) => {
    const selected: string[] = [];
    const query = { eq: () => query, maybeSingle: async () => answer };
    const supabase = { from: () => ({ select: (fields: string) => (selected.push(fields), query) }) };
    return { student: { supabase, studentId: "student-1" } as unknown as Pick<Student, "supabase" | "studentId">, selected };
  };

  it("switched off: null, and the column is never read", async () => {
    vi.stubEnv("NEXT_STEP_EMAILS", "");
    const { student: off, selected } = student({ data: { remind_next_steps: true }, error: null });
    expect(await loadNextStepsSetting(off)).toBeNull();
    expect(selected).toEqual([]);
  });

  it("switched on: the student's setting, or null when it cannot be read", async () => {
    vi.stubEnv("NEXT_STEP_EMAILS", "on");
    const on = student({ data: { remind_next_steps: false }, error: null });
    expect(await loadNextStepsSetting(on.student)).toBe(false);
    expect(on.selected).toEqual(["remind_next_steps"]);
    expect(await loadNextStepsSetting(student({ data: { remind_next_steps: true }, error: null }).student)).toBe(true);
    // the migration not applied, or no profile row: no row on the screen
    expect(await loadNextStepsSetting(student({ data: null, error: { code: "42703" } }).student)).toBeNull();
    expect(await loadNextStepsSetting(student({ data: null, error: null }).student)).toBeNull();
  });
});
