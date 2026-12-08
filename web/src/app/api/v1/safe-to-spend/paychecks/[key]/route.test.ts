// Created with Claude Code (2026-12-08). Undo an answer about one payer
// (Profile, "Paychecks you answered"): only one the student has, answered
// with the payers still answered, named from today's reading.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const auth = vi.hoisted(() => ({ authenticatedStudent: vi.fn() }));
vi.mock("@/lib/api/auth", () => auth);
const config = vi.hoisted(() => ({ plaidConfig: vi.fn() }));
vi.mock("@/lib/plaid/config", () => config);
const store = vi.hoisted(() => ({ readSafeToSpend: vi.fn() }));
vi.mock("@/lib/plaid/store", () => store);
const answers = vi.hoisted(() => ({ deletePaycheckAnswer: vi.fn() }));
vi.mock("@/lib/plaid/income-answers", () => answers);

import { DELETE } from "./route";

const STUDENT = { supabase: {}, studentId: "student-1", email: null };
const KEY = "a".repeat(64);
const OTHER = "b".repeat(64);
const remove = (key: string) => DELETE(new Request(`http://localhost/api/v1/safe-to-spend/paychecks/${key}`, { method: "DELETE" }), { params: Promise.resolve({ key }) });
const read = (answered: { key: string; name: string | null; answer: string }[], income: unknown = { irregular: null, leastMonthlyCents: null, paycheckQuestion: null }) =>
  ({ ok: true, value: { safeToSpend: { dailyCents: 0, income }, answered: answered.map((payer) => ({ ...payer, accountId: "chk", bankId: "bank-1" })), askedBankId: null } });

beforeEach(() => {
  auth.authenticatedStudent.mockResolvedValue(STUDENT);
  config.plaidConfig.mockReturnValue({ environment: "sandbox" });
  store.readSafeToSpend.mockResolvedValueOnce(read([{ key: KEY, name: "Campus Cafe", answer: "no" }, { key: OTHER, name: null, answer: "yes" }]));
  store.readSafeToSpend.mockResolvedValue(read([{ key: OTHER, name: null, answer: "yes" }]));
  answers.deletePaycheckAnswer.mockResolvedValue({ ok: true, value: "saved" });
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const group of [auth, config, store, answers]) for (const fn of Object.values(group)) fn.mockReset();
});

describe("DELETE /safe-to-spend/paychecks/{key}", () => {
  it("undoes the answer and answers the payers still answered, with no account or bank", async () => {
    const response = await remove(KEY);
    expect(response.status).toBe(200);
    expect(answers.deletePaycheckAnswer).toHaveBeenCalledWith(STUDENT, KEY);
    expect(await response.json()).toEqual({ paychecks: [{ key: OTHER, name: null, answer: "yes" }] });
  });

  it("only an answer the student has: 404; a name in place of a key: 400; 503 before the migration; 401 signed out", async () => {
    expect((await remove("c".repeat(64))).status).toBe(404);
    expect((await remove("Campus Cafe")).status).toBe(400);
    store.readSafeToSpend.mockReset();
    store.readSafeToSpend.mockResolvedValue(read([], null));
    expect((await remove(KEY)).status).toBe(503);
    expect(answers.deletePaycheckAnswer).not.toHaveBeenCalled();
    auth.authenticatedStudent.mockResolvedValueOnce(null);
    expect((await remove(KEY)).status).toBe(401);
  });
});
