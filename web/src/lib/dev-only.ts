// The judges' Demo Day copy (staging.censefinance.com) is a Vercel preview
// of the staging branch. It runs as production does: script-src enforced and
// no /dev pages (Dec 8 audit). Other previews keep both relaxations.
export function relaxedPreview(env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL_ENV === "preview" && env.VERCEL_GIT_COMMIT_REF !== "staging";
}

// Pages for design review are shown locally and on Vercel preview links, never in production or on staging.
export function devPagesEnabled(): boolean {
  return process.env.NODE_ENV !== "production" || relaxedPreview();
}

// Local development only. For dev pages whose screens can write real data for
// the visitor when a session exists (Vercel previews use real sign-in cookies).
export function localDevOnly(): boolean {
  return process.env.NODE_ENV !== "production";
}
