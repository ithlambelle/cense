// Created with Claude Code (2026-12-07). "The least you're sure you'll make
// in a month": saved only up to the 3-month average the server works out.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const auth = vi.hoisted(() => ({ authenticatedStudent: vi.fn() }));
vi.mock("@/lib/api/auth", () => auth);
const config = vi.hoisted(() => ({ plaidConfig: vi.fn() }));
vi.mock("@/lib/plaid/config", () => config);
const store = vi.hoisted(() => ({ loadSafeToSpend: vi.fn() }));
vi.mock("@/lib/plaid/store", () => store);
const answers = vi.hoisted(() => ({ saveLeastIncome: vi.fn() }));
vi.mock("@/lib/plaid/income-answers", () => answers);

import { PUT } from "./route";

const STUDENT = { supabase: {}, studentId: "student-1", email: null };
const put = (body: unknown) => PUT(new Request("http://localhost/api/v1/safe-to-spend/income", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
// Dana (income-questions.test.ts): $1,210 average, $980 lowest.
const IRREGULAR = { averageMonthlyCents: 121_000, lowestMonthlyCents: 98_000, months: 3 };
const loaded = (income: unknown) => ({ ok: true, value: { dailyCents: 0, ...(income === undefined ? {} : { income }) } });

beforeEach(() => {
  auth.authenticatedStudent.mockResolvedValue(STUDENT);
  config.plaidConfig.mockReturnValue({ environment: "sandbox" });
  store.loadSafeToSpend.mockResolvedValue(loaded({ irregular: IRREGULAR, leastMonthlyCents: null, paycheckQuestion: null }));
  answers.saveLeastIncome.mockResolvedValue({ ok: true, value: "saved" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const group of [auth, config, store, answers]) for (const fn of Object.values(group)) fn.mockReset();
});

describe("PUT /safe-to-spend/income", () => {
  it("saves the lowest month, or less, and answers safe to spend with it", async () => {
    for (const cents of [98_000, 50_000, 0, 121_000]) {
      const response = await put({ leastMonthlyCents: cents });
      expect(response.status).toBe(200);
      expect(answers.saveLeastIncome).toHaveBeenLastCalledWith(STUDENT, cents);
    }
  });

  it("never above the average: 409 with the helper line, nothing saved", async () => {
    const response = await put({ leastMonthlyCents: 121_001 });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatchObject({ code: "above_average", message: "That’s more than your average. Enter $1,210 or less." });
    expect(answers.saveLeastIncome).not.toHaveBeenCalled();
  });

  it("nothing to answer about (a paycheck found): 409; the answers not saveable yet: 503", async () => {
    store.loadSafeToSpend.mockResolvedValueOnce(loaded({ irregular: null, leastMonthlyCents: null, paycheckQuestion: null }));
    expect((await put({ leastMonthlyCents: 1_000 })).status).toBe(409);
    store.loadSafeToSpend.mockResolvedValueOnce(loaded(undefined));
    expect((await put({ leastMonthlyCents: 1_000 })).status).toBe(503);
    answers.saveLeastIncome.mockResolvedValueOnce({ ok: true, value: "missing" });
    expect((await put({ leastMonthlyCents: 1_000 })).status).toBe(503);
  });

  it("refuses anything but whole cents, and answers 401 signed out and 404 with no bank", async () => {
    for (const body of [{}, { leastMonthlyCents: -1 }, { leastMonthlyCents: 1.5 }, { leastMonthlyCents: "980" }, { leastMonthlyCents: 1, extra: 1 }]) {
      expect((await put(body)).status).toBe(400);
    }
    store.loadSafeToSpend.mockResolvedValueOnce({ ok: true, value: null });
    expect((await put({ leastMonthlyCents: 1_000 })).status).toBe(404);
    auth.authenticatedStudent.mockResolvedValueOnce(null);
    expect((await put({ leastMonthlyCents: 1_000 })).status).toBe(401);
  });
});
