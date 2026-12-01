import { expect, it } from "vitest";
import { pennyAnimationsEnabled, pennyAppDemo, pennyLessonsEnabled } from "./preview";
it("enables the full app demo only on the exact preview branch", () => {
 const env = { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "culubo/penny-full-app-demo" };
 expect(pennyAppDemo(env)).toBe(true); expect(pennyAnimationsEnabled(env)).toBe(true); expect(pennyLessonsEnabled(env)).toBe(true);
 expect(pennyAppDemo({ ...env, VERCEL_ENV: "production" })).toBe(false);
 expect(pennyAppDemo({ ...env, VERCEL_GIT_COMMIT_REF: "main" })).toBe(false);
 expect(pennyAppDemo({})).toBe(false);
});
it("retains explicit flags without enabling other experiments", () => {
 expect(pennyAnimationsEnabled({ CENSE_PENNY_ANIMATIONS: "true" })).toBe(true);
 expect(pennyLessonsEnabled({ CENSE_PENNY_LEARNING_UI: "true" })).toBe(true);
 expect(pennyAnimationsEnabled({ CENSE_PENNY_ANIMATIONS: "false" })).toBe(false);
});
