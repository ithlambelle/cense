"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { AuthLayout, BackButton, BackLinkHome } from "@/components/auth/auth-layout";
import { GoogleButton } from "@/components/auth/google-button";
import { Button } from "@/components/ui/button";
import { CodeInput } from "@/components/ui/code-input";
import { ErrorMessage } from "@/components/ui/error-message";
import { PasswordField } from "@/components/ui/password-field";
import { TextField } from "@/components/ui/text-field";
import { SENSITIVE } from "@/lib/analytics";
import { apiRequest, failureMessage } from "@/lib/api-client/client";
import { isEmailCode } from "@/lib/auth/email-code";
import { looksLikeEmail, passwordFeedback, passwordProblem } from "@/lib/auth/password";
import { googleSignInPath, ROUTES, signInPath, signUpPath } from "@/lib/routes";
import { useIsMounted } from "@/lib/use-is-mounted";
import { cn } from "@/lib/utils";

// Seconds before a new code can be sent. Supabase allows one code request per
// 60 seconds by default (https://supabase.com/docs/guides/auth/auth-email-passwordless),
// so a shorter wait here would only produce errors.
const RESEND_COOLDOWN_SECONDS = 60;

type AuthMode = "sign-in" | "sign-up";

type SignInFlowProps = {
  mode: AuthMode;
  // Where to go after signing in. Already checked against the allow-list.
  next: string | null;
  // A message for a Google sign-in that was cancelled or failed.
  initialError: string | null;
  // Staging only (lib/auth/password-only.ts): open on the password form, with
  // no Google, email code or Forgot password, which cannot work there.
  passwordOnly?: boolean;
};

const COPY: Record<AuthMode, { title: string; switchText: string; switchLink: string }> = {
  "sign-up": { title: "Let’s get started", switchText: "Already have an account?", switchLink: "Log in" },
  "sign-in": { title: "Welcome back", switchText: "Don’t have an account?", switchLink: "Sign up" },
};

function useCooldown(): [number, () => void] {
  const [secondsLeft, setSecondsLeft] = useState(0);
  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft(secondsLeft - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);
  return [secondsLeft, () => setSecondsLeft(RESEND_COOLDOWN_SECONDS)];
}

// Sign in and sign up, from the auth frames (405:509, 397:1908, 397:1867) in
// Ben's order (2026-10-16): Google first, then an email code. The email code
// step is the same in both modes and creates the account on first use. The
// password step is not: sign-up asks for the password twice and calls the
// sign-up route; log-in calls the sign-in route and links to Forgot password.
// The email and code live in this component's memory only and never in the
// address bar.
export function SignInFlow({ mode, next, initialError, passwordOnly = false }: SignInFlowProps) {
  const router = useRouter();
  const isMounted = useIsMounted();
  // "kept": signed in on an account that already existed, which kept its password.
  const [step, setStep] = useState<"email" | "code" | "password" | "kept">(passwordOnly ? "password" : "email");
  // True when the code confirms a password sign-up, not a code sign-in.
  const [confirming, setConfirming] = useState(false);
  // The password chosen on the sign-up screen, kept in memory until the code
  // proves the inbox and the confirm route sets it on the account.
  const [chosenPassword, setChosenPassword] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cooldown, startCooldown] = useCooldown();
  // True once the student has left the first step, so later steps take focus.
  const [moved, setMoved] = useState(false);
  const copy = COPY[mode];

  function goTo(next: typeof step) {
    setMoved(true);
    setStep(next);
  }

  // `address` is passed when the email state may not have updated yet.
  async function sendCode(address: string = email): Promise<boolean> {
    setPending(true);
    setError(null);
    setNotice(null);
    const result = await apiRequest("post", "/auth/email", { body: { email: address.trim() } });
    setPending(false);
    if (!result.ok) {
      // With no answer, the code may still have been sent, so the wait starts.
      if (result.kind === "network") startCooldown();
      setError(
        result.kind === "api" && result.code === "invalid_request"
          ? "That email doesn’t look quite right."
          : failureMessage(result),
      );
      return false;
    }
    startCooldown();
    return true;
  }

  async function submitEmail(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    // The button stays enabled (as drawn); an empty or unfinished email is explained instead.
    if (!looksLikeEmail(email)) {
      setError(email.trim() === "" ? "Enter your email." : "That email doesn’t look quite right.");
      return;
    }
    if (await sendCode()) goTo("code");
  }

  async function resend() {
    if (await sendCode()) {
      setCode("");
      setNotice("We sent a new code.");
    }
  }

  async function submitCode(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!isEmailCode(code)) {
      setError("Enter the whole code from the email.");
      return;
    }
    setPending(true);
    setError(null);
    setNotice(null);
    const result = chosenPassword === null
      ? await apiRequest("post", "/auth/email/verify", { body: { email: email.trim(), code } })
      : await apiRequest("post", "/auth/password/signup/confirm", { body: { email: email.trim(), code, password: chosenPassword } });
    // The student left while it was checked: the answer must not move them again.
    if (!isMounted()) return;
    if (!result.ok) {
      setPending(false);
      setError(failureMessage(result));
      return;
    }
    // A sign-up never changes the password of an account that already existed.
    // Say so, or the password typed here would fail at the next log-in.
    if ("passwordChanged" in result.data && !result.data.passwordChanged) {
      setPending(false);
      goTo("kept");
      return;
    }
    leave();
  }

  // Stays pending while the next screen loads.
  function leave() {
    router.replace(next ?? ROUTES.start);
    router.refresh();
  }

  if (step === "kept") {
    return (
      <AuthLayout key="kept" title="You’re signed in" focusTitle back={null}>
        <p className="text-body-s text-indigo-black/70">You already had an account, so your password didn’t change.</p>
        <Button
          className="mt-1"
          pending={pending}
          onClick={() => {
            setPending(true);
            leave();
          }}
        >
          Continue
        </Button>
      </AuthLayout>
    );
  }

  if (step === "password") {
    return (
      <PasswordStep
        mode={mode}
        title={copy.title}
        initialEmail={email}
        onDone={leave}
        onConfirmEmail={(address, password) => {
          // Supabase emails a code to confirm the new account (the same
          // template as code sign-in). The code step sends it with the chosen
          // password to the confirm route, which confirms the account, sets
          // that password and signs the student in. The email was just sent,
          // so the resend wait starts now.
          setEmail(address);
          setChosenPassword(password);
          setCode("");
          setConfirming(true);
          startCooldown();
          goTo("code");
        }}
        onUnconfirmed={async (address, password) => {
          // A password account that was never confirmed: a fresh code confirms
          // it and signs the student in. A failed send shows on the code step,
          // with Resend. The code goes to the confirm route with the password
          // just typed, which keeps it: the plain code check replaces a password
          // set before the inbox was proven.
          setEmail(address);
          setChosenPassword(password);
          setCode("");
          setConfirming(true);
          await sendCode(address);
          if (!isMounted()) return;
          goTo("code");
        }}
        onUseCode={passwordOnly ? null : () => goTo("email")}
        footer={passwordOnly ? <SwitchAndPolicy mode={mode} next={next} /> : null}
      />
    );
  }

  if (step === "code") {
    return (
      <AuthLayout
        key="code"
        title="Check your email"
        focusTitle
        back={
          <BackButton
            disabled={pending}
            onClick={() => {
              goTo(confirming ? "password" : "email");
              setConfirming(false);
              setChosenPassword(null);
              setCode("");
              setError(null);
              setNotice(null);
            }}
          />
        }
      >
        {/* The email is the student's own: masked in session replay. */}
        <p className={cn("text-body-s text-indigo-black/70", SENSITIVE)}>
          {confirming
            ? `We sent a code to ${email.trim()} to confirm your account.`
            : `We sent a code to ${email.trim()}.`}
        </p>
        {confirming ? (
          // Sign-up with an email that already has an account sends a sign-in
          // code instead, with the same answer, so this screen covers both.
          <p className="text-body-s text-indigo-black/70">Already have an account? This code signs you in.</p>
        ) : null}
        <form method="post" onSubmit={submitCode} className="flex flex-col gap-4 py-5" noValidate>
          <CodeInput value={code} onChange={setCode} error={error ?? undefined} disabled={pending} />
          <Button type="submit" chevron={false} pending={pending}>
            Verify
          </Button>
        </form>
        <Button variant="link" className="self-center" disabled={cooldown > 0 || pending} onClick={resend}>
          {cooldown > 0 ? `Resend email in ${cooldown}s` : "Resend email"}
        </Button>
        <p aria-live="polite" className="text-center text-body-s text-indigo-black/70">
          {notice}
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout key="email" title={copy.title} focusTitle={moved} back={<BackLinkHome />}>
      {initialError ? <ErrorMessage>{initialError}</ErrorMessage> : null}
      <GoogleButton href={googleSignInPath(next)} />
      <p className="text-center text-body-s text-navy">or</p>
      <form method="post" onSubmit={submitEmail} className="flex flex-col gap-4 py-5" noValidate>
        <TextField
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          placeholder="Your email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={error ?? undefined}
          disabled={pending}
        />
        <Button type="submit" chevron={false} disabled={cooldown > 0} pending={pending}>
          {cooldown > 0 ? `Email me a code in ${cooldown}s` : "Email me a code"}
        </Button>
      </form>
      <Button variant="link" className="self-center" onClick={() => goTo("password")}>
        Use a password instead
      </Button>
      <SwitchAndPolicy mode={mode} next={next} />
    </AuthLayout>
  );
}

// "Already have an account? Log in" and the Privacy Policy link, under the
// email step and, on staging, under the password form.
function SwitchAndPolicy({ mode, next }: { mode: AuthMode; next: string | null }) {
  const copy = COPY[mode];
  return (
    <>
      <p className="flex min-h-11 items-center justify-center gap-1 text-body-s text-indigo-black">
        {copy.switchText}
        <Link
          href={mode === "sign-up" ? signInPath(next) : signUpPath(next)}
          className="text-violet underline underline-offset-2 hover:text-violet-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {copy.switchLink}
        </Link>
      </p>
      {/* Only the policy link (Ben, Dec 6): the policy says what we keep. */}
      <p className="text-center text-body-s text-indigo-black/70">
        <Link
          href={ROUTES.privacyPolicy}
          className="text-violet underline underline-offset-2 hover:text-violet-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Privacy Policy
        </Link>
      </p>
    </>
  );
}

type PasswordStepProps = {
  mode: AuthMode;
  title: string;
  initialEmail: string;
  onDone: () => void;
  onConfirmEmail: (email: string, password: string) => void;
  // Log-in with the right password on an account that was never confirmed.
  onUnconfirmed: (email: string, password: string) => Promise<void>;
  // Back to the email step, and "Email me a code instead". Null on staging,
  // where Back goes to Welcome and there is no code.
  onUseCode: (() => void) | null;
  footer: ReactNode;
};

// Password sign-up and log-in (the auth frames' password fields and error
// states), calling Mabelle's password routes from PR #24.
function PasswordStep({ mode, title, initialEmail, onDone, onConfirmEmail, onUnconfirmed, onUseCode, footer }: PasswordStepProps) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string; repeat?: string; form?: string }>({});
  const [pending, setPending] = useState(false);
  // True once Sign up has been tapped: the password rule then shows as an error.
  const [submitted, setSubmitted] = useState(false);
  const signUp = mode === "sign-up";
  // On sign-up the rule follows the password as it is typed, so a fixed
  // password never keeps an old error.
  const rule = signUp ? passwordFeedback(password, submitted) : {};
  const isMounted = useIsMounted();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const repeatRef = useRef<HTMLInputElement>(null);

  // The title stays the same on this step, so focus goes to its first field to
  // show that the form changed (WCAG 2.4.3).
  useEffect(() => {
    emailRef.current?.focus();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const next: typeof errors = {};
    if (!looksLikeEmail(email)) next.email = "That email doesn’t look quite right.";
    if (signUp) {
      setSubmitted(true);
      const problem = passwordProblem(password);
      if (problem) next.password = problem;
      else if (repeat !== password) next.repeat = "Let’s make those passwords match.";
    } else if (password === "") {
      next.password = "Enter your password.";
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      // Focus the first field to fix, so its error is what gets announced.
      (next.email ? emailRef : next.password ? passwordRef : repeatRef).current?.focus();
      return;
    }

    setPending(true);
    const body = { email: email.trim(), password };
    const result = signUp
      ? await apiRequest("post", "/auth/password/signup", { body })
      : await apiRequest("post", "/auth/password/signin", { body });
    if (!isMounted()) return;
    if (result.ok) {
      if (result.data.status === "check_email") {
        setPending(false);
        onConfirmEmail(email, password);
        return;
      }
      onDone();
      return;
    }
    if (result.kind === "api" && result.code === "email_not_confirmed") {
      // Stays pending (Log in, Back and the code link disabled) until the code
      // step replaces this one, so a second tap cannot send a second code.
      await onUnconfirmed(email, password);
      return;
    }
    setPending(false);
    if (result.kind === "api" && result.code === "invalid_credentials") {
      setErrors({ password: "Not quite. Give your password another try." });
    } else {
      setErrors({ form: failureMessage(result) });
    }
  }

  return (
    <AuthLayout title={title} back={onUseCode ? <BackButton disabled={pending} onClick={onUseCode} /> : <BackLinkHome />}>
      <form method="post" onSubmit={submit} className="flex flex-col gap-3 py-5" noValidate>
        <TextField
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          placeholder="Your email"
          ref={emailRef}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
          disabled={pending}
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete={signUp ? "new-password" : "current-password"}
          placeholder="Your password"
          ref={passwordRef}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          hint={rule.hint}
          error={signUp ? rule.error : errors.password}
          disabled={pending}
        />
        {signUp ? (
          <PasswordField
            label="Repeat password"
            name="repeat-password"
            autoComplete="new-password"
            placeholder="Your password again"
            ref={repeatRef}
            value={repeat}
            onChange={(event) => setRepeat(event.target.value)}
            error={errors.repeat}
            disabled={pending}
          />
        ) : null}
        <Button type="submit" chevron={false} className="mt-1" pending={pending}>
          {signUp ? "Sign up" : "Log in"}
        </Button>
      </form>
      {signUp || !onUseCode ? null : (
        <Link
          href={ROUTES.forgotPassword}
          className="min-h-11 content-center self-center text-body-s text-violet underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
        >
          Forgot password?
        </Link>
      )}
      {errors.form ? <ErrorMessage>{errors.form}</ErrorMessage> : null}
      {onUseCode ? (
        <Button variant="link" className="self-center" disabled={pending} onClick={onUseCode}>
          Email me a code instead
        </Button>
      ) : null}
      {footer}
    </AuthLayout>
  );
}
