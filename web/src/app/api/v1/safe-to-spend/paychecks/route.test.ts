// Created with Claude Code (2026-12-07). An answer about one payer: only the
// question asked now, with an answer that fits it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const auth = vi.hoisted(() => ({ authenticatedStudent: vi.fn() }));
vi.mock("@/lib/api/auth", () => auth);
const config = vi.hoisted(() => ({ plaidConfig: vi.fn() }));
vi.mock("@/lib/plaid/config", () => config);
const store = vi.hoisted(() => ({ loadSafeToSpend: vi.fn(), readSafeToSpend: vi.fn() }));
vi.mock("@/lib/plaid/store", () => store);
const answers = vi.hoisted(() => ({ savePaycheckAnswer: vi.fn() }));
vi.mock("@/lib/plaid/income-answers", () => answers);

import { PUT } from "./route";

const STUDENT = { supabase: {}, studentId: "student-1", email: null };
const KEY = "a".repeat(64);
const put = (body: unknown) => PUT(new Request("http://localhost/api/v1/safe-to-spend/paychecks", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
const BANK = "11111111-1111-4111-8111-111111111111";
const asking = (question: unknown) => ({ ok: true, value: { safeToSpend: { dailyCents: 0, income: { irregular: null, leastMonthlyCents: null, paycheckQuestion: question } }, answered: [], askedBankId: question ? BANK : null } });
const CONFIRM = { kind: "confirm", key: KEY, name: "Campus Cafe", amountCents: 48_000, cadence: "biweekly", cue: "bank_line" };
const FREQUENCY = { kind: "frequency", key: KEY, name: "Acme", amountCents: 61_000, date: "2026-12-04", cue: "both" };

beforeEach(() => {
  auth.authenticatedStudent.mockResolvedValue(STUDENT);
  config.plaidConfig.mockReturnValue({ environment: "sandbox" });
  store.readSafeToSpend.mockResolvedValue(asking(CONFIRM));
  store.loadSafeToSpend.mockResolvedValue({ ok: true, value: { dailyCents: 0 } });
  answers.savePaycheckAnswer.mockResolvedValue({ ok: true, value: "saved" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const group of [auth, config, store, answers]) for (const fn of Object.values(group)) fn.mockReset();
});

describe("PUT /safe-to-spend/paychecks", () => {
  it("saves yes or no to Is this your paycheck?, with the bank the payer's pay lands in (Dec 8)", async () => {
    for (const answer of ["yes", "no"]) {
      expect((await put({ key: KEY, answer })).status).toBe(200);
      expect(answers.savePaycheckAnswer).toHaveBeenLastCalledWith(STUDENT, KEY, answer, BANK);
    }
  });

  it("saves how often a new job pays, never yes or no to that question", async () => {
    store.readSafeToSpend.mockResolvedValue(asking(FREQUENCY));
    for (const answer of ["weekly", "biweekly", "semimonthly", "monthly", "not_sure"]) expect((await put({ key: KEY, answer })).status).toBe(200);
    expect((await put({ key: KEY, answer: "yes" })).status).toBe(409);
  });

  it("only the question asked now: another payer, a frequency to a yes-or-no question, or nothing asked is 409", async () => {
    answers.savePaycheckAnswer.mockClear();
    expect((await put({ key: "b".repeat(64), answer: "yes" })).status).toBe(409);
    expect((await put({ key: KEY, answer: "weekly" })).status).toBe(409);
    store.readSafeToSpend.mockResolvedValueOnce(asking(null));
    expect((await put({ key: KEY, answer: "yes" })).status).toBe(409);
    expect(answers.savePaycheckAnswer).not.toHaveBeenCalled();
  });

  it("refuses a name in place of a key or an unknown answer; 503 before the migration; 401 signed out", async () => {
    for (const body of [{ key: "Campus Cafe", answer: "yes" }, { key: KEY, answer: "maybe" }, { key: KEY }, { key: KEY, answer: "yes", amountCents: 1 }]) expect((await put(body)).status).toBe(400);
    store.readSafeToSpend.mockResolvedValueOnce({ ok: true, value: { safeToSpend: { dailyCents: 0 }, answered: [], askedBankId: null } });
    expect((await put({ key: KEY, answer: "yes" })).status).toBe(503);
    auth.authenticatedStudent.mockResolvedValueOnce(null);
    expect((await put({ key: KEY, answer: "yes" })).status).toBe(401);
  });
});
