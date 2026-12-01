// Demo activation is restricted to this exact Vercel Preview branch. It
// cannot silently enable these experiments on a production deployment.
export function pennyAppDemo(env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL_ENV === "preview" && env.VERCEL_GIT_COMMIT_REF === "culubo/penny-full-app-demo";
}
export function pennyAnimationsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.CENSE_PENNY_ANIMATIONS === "true" || pennyAppDemo(env);
}
export function pennyLessonsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.CENSE_PENNY_LEARNING_UI === "true" || pennyAppDemo(env);
}

export function studentMoneyEnabled(env: Record<string, string | undefined> = process.env): boolean {
 return env.CENSE_STUDENT_MONEY_UI === "true" || pennyAppDemo(env);
}
export function studentQuizEnabled(env: Record<string, string | undefined> = process.env): boolean {
 return env.CENSE_STUDENT_QUIZ_UI === "true" || pennyAppDemo(env);
}
