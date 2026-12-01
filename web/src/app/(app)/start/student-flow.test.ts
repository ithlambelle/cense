import { afterEach, describe, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({ snapshot: { applications: [] as unknown[], quiz: { kind: "quiz_unfinished" } } }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));
vi.mock("@/lib/session", () => ({ requireStudent: async () => ({ studentId: "test" }) }));
vi.mock("@/lib/first-login", () => ({ needsWelcome: async () => false }));
vi.mock("@/lib/student-data", () => ({ loadStudentSnapshot: async () => fixture.snapshot }));
import StartPage from "./page";
afterEach(() => { vi.unstubAllEnvs(); fixture.snapshot = { applications: [], quiz: { kind: "quiz_unfinished" } }; });
describe("optional money setup after the card quiz", () => {
 it("takes a new student to the quiz without a bank requirement when enabled", async () => { vi.stubEnv("CENSE_STUDENT_MONEY_UI", "true"); await expect(StartPage()).rejects.toThrow("redirect:/quiz"); });
 it("keeps the existing Home entry when the flag is off", async () => { vi.stubEnv("CENSE_STUDENT_MONEY_UI", "false"); await expect(StartPage()).rejects.toThrow("redirect:/home"); });
 it("returns a finished student to results, not to a fresh quiz", async () => { vi.stubEnv("CENSE_STUDENT_MONEY_UI", "true"); fixture.snapshot.quiz.kind = "match"; await expect(StartPage()).rejects.toThrow("redirect:/results"); });
});
