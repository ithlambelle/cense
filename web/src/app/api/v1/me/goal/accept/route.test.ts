// Created with Claude Code (2026-11-26). POST /me/goal/accept: Accept plan
// writes only the set-aside, through accept_goal_plan() as the student.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const auth = vi.hoisted(() => ({ authenticatedStudent: vi.fn() }));
vi.mock("@/lib/api/auth", () => auth);
vi.mock("@/lib/plaid/config", () => ({ plaidConfig: () => ({}) }));

// The month a plan has to fit in comes from safe to spend (loadSafeToSpend):
// null is no bank linked, a value with no plan is safe to spend v2 off.
const money = vi.hoisted(() => ({ loadSafeToSpend: vi.fn() }));
vi.mock("@/lib/plaid/store", () => money);

import { POST as post } from "./route";

const POST = (body: unknown = { monthlyCents: 20_667 }) =>
  post(new Request("http://localhost/api/v1/me/goal/accept", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));

function student(result: { data: unknown; error: unknown }) {
  const rpc = vi.fn(async () => result);
  return { rpc, value: { studentId: "student-1", email: null, supabase: { rpc } } };
}

beforeEach(() => {
  money.loadSafeToSpend.mockResolvedValue({ ok: true, value: { plan: undefined } });
});

afterEach(() => {
  vi.restoreAllMocks();
  auth.authenticatedStudent.mockReset();
  money.loadSafeToSpend.mockReset();
});

describe("POST /me/goal/accept", () => {
  it("accepts the monthly amount the screen showed, and answers 204", async () => {
    const s = student({ data: "accepted", error: null });
    auth.authenticatedStudent.mockResolvedValue(s.value);
    const response = await POST();
    expect(response.status).toBe(204);
    expect(s.rpc).toHaveBeenCalledWith("accept_goal_plan", { p_monthly_cents: 20_667 });
  });

  it("answers 409 plan_changed when the goal was saved again since, so the screen reloads", async () => {
    auth.authenticatedStudent.mockResolvedValue(student({ data: "changed", error: null }).value);
    const response = await POST();
    expect(response.status).toBe(409);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("plan_changed");
  });

  it("needs the amount the screen showed", async () => {
    const s = student({ data: "accepted", error: null });
    auth.authenticatedStudent.mockResolvedValue(s.value);
    for (const body of [{}, { monthlyCents: -1 }, { monthlyCents: 1.5 }, { monthlyCents: "100" }]) expect((await POST(body)).status, JSON.stringify(body)).toBe(400);
    expect(s.rpc).not.toHaveBeenCalled();
  });

  it("answers 404 with no goal or no bank, 409 for a goal with nothing to set aside", async () => {
    for (const [outcome, status, code] of [
      ["no_goal", 404, "not_found"],
      ["no_bank", 404, "not_linked"],
      ["nothing_to_set_aside", 409, "nothing_to_set_aside"],
    ] as const) {
      auth.authenticatedStudent.mockResolvedValue(student({ data: outcome, error: null }).value);
      const response = await POST();
      expect(response.status, outcome).toBe(status);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(code);
    }
  });

  it("answers 400 when the monthly amount is more than a set-aside can be", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    auth.authenticatedStudent.mockResolvedValue(student({ data: null, error: { code: "23514", message: "check" } }).value);
    expect((await POST()).status).toBe(400);
  });

  it("needs a session, and answers 503 when the database fails", async () => {
    auth.authenticatedStudent.mockResolvedValue(null);
    expect((await POST()).status).toBe(401);
    vi.spyOn(console, "error").mockImplementation(() => {});
    auth.authenticatedStudent.mockResolvedValue(student({ data: null, error: { code: "42883", message: "no function" } }).value);
    expect((await POST()).status).toBe(503);
  });

  // Ben, Dec 9: a plan that needs more a month than fits after the bills is
  // not accepted. Pick a goal refuses to save one; this is for a goal saved
  // before the rule, or a month that changed since.
  describe("a plan must fit after the bills", () => {
    const month = (leftMonthlyCents: number, savingsMonthlyCents = 0, incomeFound = true) =>
      money.loadSafeToSpend.mockResolvedValue({ ok: true, value: { plan: { incomeFound, leftMonthlyCents, savingsMonthlyCents } } });

    it("refuses a plan that needs more than fits, with the student's numbers, and writes nothing", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const s = student({ data: "accepted", error: null });
      auth.authenticatedStudent.mockResolvedValue(s.value);
      month(18_000);
      const response = await POST({ monthlyCents: 25_000 });
      expect(response.status).toBe(409);
      expect(((await response.json()) as { error: unknown }).error).toEqual({
        code: "goal_does_not_fit",
        message: "This goal needs $250 a month. $180 fits after your bills.",
        details: { monthlyCents: 25_000, fitsCents: 18_000 },
      });
      expect(s.rpc).not.toHaveBeenCalled();
    });

    it("accepts a plan that needs exactly what fits, with the savings goal now counted as room", async () => {
      const s = student({ data: "accepted", error: null });
      auth.authenticatedStudent.mockResolvedValue(s.value);
      month(5_000, 20_000);
      expect((await POST({ monthlyCents: 25_000 })).status).toBe(204);
      expect(s.rpc).toHaveBeenCalledWith("accept_goal_plan", { p_monthly_cents: 25_000 });
    });

    it("does not judge with no bank, safe to spend v2 off, or no pay found", async () => {
      for (const value of [null, { plan: undefined }, { plan: { incomeFound: false, leftMonthlyCents: -95_000, savingsMonthlyCents: 0 } }]) {
        const s = student({ data: "accepted", error: null });
        auth.authenticatedStudent.mockResolvedValue(s.value);
        money.loadSafeToSpend.mockResolvedValue({ ok: true, value });
        expect((await POST({ monthlyCents: 25_000 })).status, JSON.stringify(value)).toBe(204);
      }
    });

    it("answers 503 and writes nothing when the month cannot be read", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const s = student({ data: "accepted", error: null });
      auth.authenticatedStudent.mockResolvedValue(s.value);
      money.loadSafeToSpend.mockResolvedValue({ ok: false, error: { code: "57014", message: "timeout" } });
      expect((await POST()).status).toBe(503);
      expect(s.rpc).not.toHaveBeenCalled();
    });
  });
});
