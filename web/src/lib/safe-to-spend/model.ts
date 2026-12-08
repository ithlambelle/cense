// Created with Claude Code (2026-12-04).
import "server-only";

// Which safe-to-spend model the server runs. SAFE_TO_SPEND_MODEL=v2 turns on
// the income-paced planner (plan.ts) for every student this deployment
// serves; anything else, or unset, keeps today's model (computeSafeToSpend).
// Server only, so a preview or the pilot is switched on deliberately, never
// from the browser.
export type SafeToSpendModel = "v1" | "v2";

export function safeToSpendModel(env: Record<string, string | undefined> = process.env): SafeToSpendModel {
  return env.SAFE_TO_SPEND_MODEL?.trim() === "v2" ? "v2" : "v1";
}
