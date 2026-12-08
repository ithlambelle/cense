// Created with Claude Code (2026-12-08). The income answers are saved and
// undone only by the server (audit, Dec 8): with the service role, for the
// student in the verified session, never with the student's own session,
// whose rpc could skip the API's checks.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Student } from "@/lib/api/auth";
import { createHash } from "node:crypto";
import { payerKey } from "@/lib/budget/recurring";

import { deletePaycheckAnswer, saveLeastIncome, savePaycheckAnswer } from "./income-answers";

const KEY = "a".repeat(64);
const own = vi.fn();
const STUDENT = { studentId: "s1", email: null, supabase: { rpc: own } } as unknown as Student;
const server = (data: unknown = true, error: { code?: string; message: string } | null = null) => ({ rpc: vi.fn().mockResolvedValue({ data, error }) });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("saving income answers", () => {
  it("calls the server-only functions with the student's id, never the student's own session", async () => {
    const saver = server();
    expect(await saveLeastIncome(STUDENT, 98_000, saver)).toEqual({ ok: true, value: "saved" });
    expect(saver.rpc).toHaveBeenLastCalledWith("save_least_income_as", { p_student_id: "s1", p_least_monthly_cents: 98_000 });
    await savePaycheckAnswer(STUDENT, KEY, "no", "bank-1", saver);
    expect(saver.rpc).toHaveBeenLastCalledWith("save_paycheck_answer_as", { p_student_id: "s1", p_payer_key: KEY, p_answer: "no", p_bank_id: "bank-1" });
    await deletePaycheckAnswer(STUDENT, KEY, saver);
    expect(saver.rpc).toHaveBeenLastCalledWith("delete_paycheck_answer_as", { p_student_id: "s1", p_payer_key: KEY });
    expect(own).not.toHaveBeenCalled();
  });

  it("no service role key here, or not applied yet: missing, so nothing is asked; no bank: not linked", async () => {
    expect(await saveLeastIncome(STUDENT, 1, null)).toEqual({ ok: true, value: "missing" });
    expect(await savePaycheckAnswer(STUDENT, KEY, "yes", null, server(null, { code: "PGRST202", message: "not found" }))).toEqual({ ok: true, value: "missing" });
    expect(await savePaycheckAnswer(STUDENT, KEY, "yes", null, server(false))).toEqual({ ok: true, value: "not_linked" });
  });
});

// The key stored in paycheck_answers (Dec 8): an HMAC with a secret derived
// from PLAID_TOKEN_KEY, not a plain SHA-256 that hashing guesses could confirm.
describe("payerKey", () => {
  const identity = JSON.stringify(["chk", "income", "campus cafe"]);
  it("is never the plain SHA-256 of the payer's identity, and depends on the server's key", () => {
    const plain = createHash("sha256").update(identity).digest("hex");
    vi.stubEnv("PLAID_TOKEN_KEY", Buffer.alloc(32, 1).toString("base64"));
    const one = payerKey(identity);
    expect(one).toMatch(/^[0-9a-f]{64}$/);
    expect(one).not.toBe(plain);
    expect(payerKey(identity)).toBe(one);
    vi.stubEnv("PLAID_TOKEN_KEY", Buffer.alloc(32, 2).toString("base64"));
    expect(payerKey(identity)).not.toBe(one);
  });
});
