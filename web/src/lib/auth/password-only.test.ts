// Created with Claude Code (2026-12-08). Only the staging branch's preview
// signs in with a password only.
import { describe, expect, it } from "vitest";

import { passwordOnlySignIn } from "./password-only";

describe("passwordOnlySignIn", () => {
  it("is on only for the staging branch's preview", () => {
    expect(passwordOnlySignIn({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "staging" })).toBe(true);
    expect(passwordOnlySignIn({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "fix/something" })).toBe(false);
    expect(passwordOnlySignIn({ VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "staging" })).toBe(false);
    expect(passwordOnlySignIn({})).toBe(false);
  });
});
