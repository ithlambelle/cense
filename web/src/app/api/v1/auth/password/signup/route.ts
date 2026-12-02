import { apiError, parseJson, validationError } from "@/lib/api/errors";
import { authCallbackUrl, passwordCredentialsSchema } from "@/lib/api/password";
import { emailLinkOrigin, logMissingAppBaseUrl } from "@/lib/auth/email-links";
import { passwordProblem } from "@/lib/auth/password";
import { authThrottle, codeSent } from "@/lib/auth/throttle";
import { createCookielessClient, createStudentClient } from "@/lib/supabase/server";

export async function POST(request: Request): Promise<Response> {
  const body = await parseJson(request);
  const parsed = passwordCredentialsSchema.safeParse(body);
  if (!parsed.success) {
    // The same rule and words as the form (lib/auth/password.ts).
    const problem = typeof body === "object" && body !== null && "password" in body && typeof body.password === "string"
      ? passwordProblem(body.password)
      : null;
    if (problem) return apiError(400, "invalid_password", problem);
    return validationError(parsed.error);
  }

  // Every sign-up sends an email (a confirmation code, or a sign-in code for
  // an existing account), so it counts as a send.
  const limited = await authThrottle(request, "send", parsed.data.email);
  if (limited) return limited;

  const origin = emailLinkOrigin(request.url);
  if (!origin) logMissingAppBaseUrl("auth/password/signup");
  const supabase = await createStudentClient();
  // When the email went out, for codeSent: checks made since may have met the new code.
  let sendStarted = Date.now();
  const { data, error } = await supabase.auth.signUp({
    ...parsed.data,
    options: origin ? { emailRedirectTo: authCallbackUrl(origin, "/sign-in?confirmed=1") } : undefined,
  });

  // The email already has a confirmed account. Supabase sends no email then, so
  // a code to sign in is sent instead, and the answer is the same as for a new
  // account: this public form never says whether an email has an account.
  // Supabase reports it as the error `user_already_exists` when confirmation is
  // off, and as a placeholder user with no identities when it is on (hosted).
  // https://supabase.com/docs/reference/javascript/auth-signup
  const existing = error?.code === "user_already_exists" ||
    (!error && Array.isArray(data.user?.identities) && data.user.identities.length === 0);
  if (existing) {
    // Cookieless, so the response carries the same cookies as a new account's.
    sendStarted = Date.now();
    const { error: otpError } = await createCookielessClient().auth.signInWithOtp({
      email: parsed.data.email,
      options: { shouldCreateUser: false },
    });
    // Only the code: the email must not reach the logs. A failed send keeps
    // the same answer, and the code screen offers Resend.
    if (otpError) console.error("Sign-in code for an existing account failed", { code: otpError.code, status: otpError.status });
    else await codeSent(parsed.data.email, Date.now() - sendStarted);
    return checkEmail();
  }

  if (error) {
    console.error("Password signup failed", { code: error.code, status: error.status });
    if (error.status === 429) return apiError(429, "rate_limited", "Please wait before trying again.");
    return apiError(502, "sign_up_failed", "We could not create your account. Please try again.");
  }

  if (data.session) return Response.json({ status: "signed_in" }, { headers: { "Cache-Control": "no-store" } });
  // A confirmation code was sent: the email's 5 tries start again, exactly
  // as for an existing account above.
  await codeSent(parsed.data.email, Date.now() - sendStarted);
  return checkEmail();
}

function checkEmail(): Response {
  return Response.json({ status: "check_email" }, { headers: { "Cache-Control": "no-store" } });
}
