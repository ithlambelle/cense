// Created with Claude Code (2026-12-07).
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ getClaims: vi.fn(), getUser: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createStudentClient: async () => ({ auth }) }));

import { authenticatedStudent } from "./auth";

describe("authenticatedStudent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Supabase Auth would answer, so a page that still asked it would get a student too.
    auth.getUser.mockResolvedValue({ data: { user: { id: "student-1", email: "a@example.com" } }, error: null });
  });

  it("reads the student from the locally checked token, without asking Supabase Auth for the user", async () => {
    auth.getClaims.mockResolvedValue({ data: { claims: { sub: "student-1", email: "a@example.com" } }, error: null });
    const student = await authenticatedStudent();
    expect(student).toMatchObject({ studentId: "student-1", email: "a@example.com" });
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it("is null when the token does not check out or there is no session", async () => {
    auth.getClaims.mockResolvedValue({ data: null, error: new Error("Invalid JWT signature") });
    expect(await authenticatedStudent()).toBeNull();
    auth.getClaims.mockResolvedValue({ data: null, error: null });
    expect(await authenticatedStudent()).toBeNull();
    auth.getClaims.mockResolvedValue({ data: { claims: { sub: "" } }, error: null });
    expect(await authenticatedStudent()).toBeNull();
  });

  it("gives a null email when the token has none", async () => {
    auth.getClaims.mockResolvedValue({ data: { claims: { sub: "student-2", email: "" } }, error: null });
    expect(await authenticatedStudent()).toMatchObject({ studentId: "student-2", email: null });
  });
});
