// Created with Claude Code (2026-12-08). Which deployments relax the CSP and
// show /dev pages: other previews do; the judges' staging copy does not.
import { afterEach, describe, expect, it, vi } from "vitest";

import { devPagesEnabled, relaxedPreview } from "./dev-only";

describe("relaxedPreview", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is on for a pull request's preview and off for staging and production", () => {
    expect(relaxedPreview({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "fix/something" })).toBe(true);
    expect(relaxedPreview({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "staging" })).toBe(false);
    expect(relaxedPreview({ VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main" })).toBe(false);
    expect(relaxedPreview({})).toBe(false);
  });

  it("hides /dev pages on the staging branch's build", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "staging");
    expect(devPagesEnabled()).toBe(false);
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "fix/something");
    expect(devPagesEnabled()).toBe(true);
  });
});
