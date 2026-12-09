// Created with Claude Code (2026-12-08). The judges' Demo Day copy
// (staging.censefinance.com, a Vercel preview of the staging branch) signs in
// with a password only. Its Supabase project has no Google provider ("provider
// is not enabled") and its built-in mailer refuses to send codes ("We could not
// send a code"), so on staging those buttons only ever fail. Production and
// pull request previews keep every option.
export function passwordOnlySignIn(env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL_ENV === "preview" && env.VERCEL_GIT_COMMIT_REF === "staging";
}
