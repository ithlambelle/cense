// @vitest-environment jsdom
import { cleanup as cleanupRender, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SignInFlow } from "./sign-in-flow";

const replace = vi.fn();
const router = { push: vi.fn(), replace, refresh: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/home", useRouter: () => router }));

function server(replies: { status: number; body: unknown }[]) {
  const fetchFn = vi.fn<typeof fetch>(async () => {
    const reply = replies.shift();
    if (!reply) throw new Error("unexpected request");
    return Response.json(reply.body, { status: reply.status });
  });
  vi.stubGlobal("fetch", fetchFn);
  return fetchFn;
}

const CODE_SENT = { status: 200, body: { status: "code_sent" } };
const SIGNED_IN = { status: 200, body: { status: "signed_in" } };
// The app-level limit's answer (src/lib/auth/throttle.ts).
const LIMITED = { status: 429, body: { error: { code: "rate_limited", message: "Too many tries. Try again in 6 minutes." } } };
const WRONG_CODE = { status: 401, body: { error: { code: "invalid_code", message: "The code is wrong or expired. Request a new one." } } };

async function reachCodeStep() {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: " student@example.edu " } });
  fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
  await screen.findByRole("heading", { name: "Check your email" });
}

afterEach(() => {
  vi.unstubAllGlobals();
  replace.mockClear();
  window.history.replaceState(null, "", "/");
});

describe("SignInFlow", () => {
  it("puts only the public Privacy Policy link under the form", () => {
    render(<SignInFlow mode="sign-up" next="/quiz" initialError={null} />);
    const policy = screen.getByRole("link", { name: "Privacy Policy" });
    expect(policy.getAttribute("href")).toBe("/privacy");
    expect(policy.parentElement?.textContent).toBe("Privacy Policy");
  });

  // Staging (lib/auth/password-only.ts): Google and email codes cannot work
  // there, so the password form is the first and only way in (Dec 8 audit).
  it("on staging, opens on the password form with no Google, code or reset", () => {
    render(<SignInFlow mode="sign-up" next={null} initialError={null} passwordOnly />);
    expect(screen.getByRole("button", { name: "Sign up" })).toBeTruthy();
    expect(screen.getByLabelText("Repeat password")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Continue with Google" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Email me a code instead" })).toBeNull();
    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/sign-in");
    expect(screen.getByRole("link", { name: "Privacy Policy" }).getAttribute("href")).toBe("/privacy");
    cleanupRender();
    render(<SignInFlow mode="sign-in" next="/quiz" initialError={null} passwordOnly />);
    expect(screen.getByRole("button", { name: "Log in" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Forgot password?" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Email me a code instead" })).toBeNull();
  });

  it("everywhere else, the password form still offers a code and Forgot password", () => {
    render(<SignInFlow mode="sign-in" next={null} initialError={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Use a password instead" }));
    expect(screen.getByRole("link", { name: "Forgot password?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Email me a code instead" })).toBeTruthy();
  });

  it("offers Google first, pointed at an allowed place to return to", () => {
    render(<SignInFlow mode="sign-in" next="/quiz" initialError={null} />);
    const google = screen.getByRole("link", { name: "Continue with Google" });
    expect(google.getAttribute("href")).toBe("/api/v1/auth/google?next=%2Fquiz");
  });

  it("shows a cancelled Google sign-in as its own message, not as an email error", () => {
    render(<SignInFlow mode="sign-in" next={null} initialError="Google sign-in was cancelled." />);
    expect(screen.getByRole("alert").textContent).toBe("Google sign-in was cancelled.");
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeTruthy();
    expect(screen.getByLabelText("Email").hasAttribute("aria-invalid")).toBe(false);
  });

  it("sends the trimmed email in the request body and never in the address", async () => {
    const fetchFn = server([CODE_SENT]);
    render(<SignInFlow mode="sign-in" next={null} initialError={null} />);
    await reachCodeStep();
    expect(fetchFn.mock.calls[0][0]).toBe("/api/v1/auth/email");
    expect(JSON.parse(String(fetchFn.mock.calls[0][1]?.body))).toEqual({ email: "student@example.edu" });
    expect(window.location.href).not.toContain("student");
    expect(screen.getByText("We sent a code to student@example.edu.")).toBeTruthy();
    expect(screen.queryByText(/This code signs you in/)).toBeNull();
  });

  it("verifies the code and goes to the allowed next place", async () => {
    const fetchFn = server([CODE_SENT, SIGNED_IN]);
    render(<SignInFlow mode="sign-in" next="/quiz" initialError={null} />);
    await reachCodeStep();
    fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "482916" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/quiz"));
    expect(JSON.parse(String(fetchFn.mock.calls[1][1]?.body))).toEqual({ email: "student@example.edu", code: "482916" });
  });

  it("goes to the landing check when no next was given", async () => {
    server([CODE_SENT, SIGNED_IN]);
    render(<SignInFlow mode="sign-in" next={null} initialError={null} />);
    await reachCodeStep();
    fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "482916" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/start"));
  });

  it("shows a plain message for a wrong or expired code and stays on the screen", async () => {
    server([CODE_SENT, WRONG_CODE]);
    render(<SignInFlow mode="sign-in" next={null} initialError={null} />);
    await reachCodeStep();
    fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The code is wrong or expired. Request a new one.");
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows the limit's message when too many codes were sent, and stays on the email step", async () => {
    server([LIMITED]);
    render(<SignInFlow mode="sign-in" next={null} initialError={null} />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "student@example.edu" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Too many tries. Try again in 6 minutes.");
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeTruthy();
  });

  it("shows the limit's message when too many codes were checked", async () => {
    server([CODE_SENT, LIMITED]);
    render(<SignInFlow mode="sign-in" next={null} initialError={null} />);
    await reachCodeStep();
    fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Too many tries. Try again in 6 minutes.");
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows the calm busy message when the code could not be checked against the limits", async () => {
    server([CODE_SENT, { status: 503, body: { error: { code: "sign_in_busy", message: "Sign-in is busy right now. Try again in a minute." } } }]);
    render(<SignInFlow mode="sign-in" next={null} initialError={null} />);
    await reachCodeStep();
    fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "482916" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Sign-in is busy right now. Try again in a minute.");
    expect(replace).not.toHaveBeenCalled();
  });

  it("explains a code of the wrong length (not 6 or 8 digits) instead of sending it", async () => {
    const fetchFn = server([CODE_SENT]);
    render(<SignInFlow mode="sign-in" next={null} initialError={null} />);
    await reachCodeStep();
    const calls = fetchFn.mock.calls.length;
    for (const typed of ["4829", "4829167"]) {
      fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: typed } });
      fireEvent.click(screen.getByRole("button", { name: "Verify" }));
      expect((await screen.findByRole("alert")).textContent).toBe("Enter the whole code from the email.");
    }
    expect(fetchFn.mock.calls.length).toBe(calls);
  });

  it("takes an 8-digit code too, so Supabase's code length can be raised (a 9th digit is dropped)", async () => {
    const fetchFn = server([CODE_SENT, SIGNED_IN]);
    render(<SignInFlow mode="sign-in" next="/quiz" initialError={null} />);
    await reachCodeStep();
    const field = screen.getByLabelText("Verification code");
    // No maxLength: a pasted "9999 9999" would be cut before the spaces go.
    expect(field.hasAttribute("maxLength")).toBe(false);
    expect(field.getAttribute("inputMode")).toBe("numeric");
    expect(field.getAttribute("autoComplete")).toBe("one-time-code");
    expect(field.getAttribute("placeholder")).not.toMatch(/6/);
    fireEvent.change(field, { target: { value: "482916735" } });
    expect((field as HTMLInputElement).value).toBe("48291673");
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/quiz"));
    expect(JSON.parse(String(fetchFn.mock.calls.at(-1)?.[1]?.body))).toEqual({ email: "student@example.edu", code: "48291673" });
  });

  it("holds the resend control during the cooldown", async () => {
    const fetchFn = server([CODE_SENT]);
    render(<SignInFlow mode="sign-in" next={null} initialError={null} />);
    await reachCodeStep();
    const resend = screen.getByRole("button", { name: /Resend email in \d+s/ });
    expect(resend.hasAttribute("disabled")).toBe(true);
    fireEvent.click(resend);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("does not let Back then Send skip the cooldown", async () => {
    const fetchFn = server([CODE_SENT]);
    render(<SignInFlow mode="sign-in" next={null} initialError={null} />);
    await reachCodeStep();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    const send = screen.getByRole("button", { name: /Email me a code in \d+s/ });
    expect(send.hasAttribute("disabled")).toBe(true);
    fireEvent.click(send);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("starts the wait when a send gets no answer, since the code may have gone out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    render(<SignInFlow mode="sign-in" next={null} initialError={null} />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "student@example.edu" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    const send = await screen.findByRole("button", { name: /Email me a code in \d+s/ });
    expect(send.hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("connection");
  });

  it("locks Back while a code is being checked, so the answer lands on the right screen", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let call = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => {
        call += 1;
        if (call === 1) return Response.json(CODE_SENT.body, { status: 200 });
        await held;
        return Response.json(WRONG_CODE.body, { status: 401 });
      }),
    );
    render(<SignInFlow mode="sign-in" next={null} initialError={null} />);
    await reachCodeStep();
    fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect(screen.getByRole("button", { name: "Back" }).hasAttribute("disabled")).toBe(true);
    release();
    expect((await screen.findByRole("alert")).textContent).toContain("wrong or expired");
    expect(screen.getByRole("heading", { name: "Check your email" })).toBeTruthy();
  });

  it("asks for nothing but an email", () => {
    render(<SignInFlow mode="sign-in" next={null} initialError={null} />);
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it("words the screen for sign-up and links each mode to the other with the same next place", () => {
    const { unmount } = render(<SignInFlow mode="sign-up" next="/quiz" initialError={null} />);
    expect(screen.getByRole("heading", { name: "Let’s get started" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/sign-in?next=%2Fquiz");
    unmount();
    render(<SignInFlow mode="sign-in" next="/quiz" initialError={null} />);
    expect(screen.getByRole("link", { name: "Sign up" }).getAttribute("href")).toBe("/sign-up?next=%2Fquiz");
  });

  it("puts Google before the email code, as Ben ordered", () => {
    render(<SignInFlow mode="sign-up" next={null} initialError={null} />);
    const google = screen.getByRole("link", { name: "Continue with Google" });
    const email = screen.getByRole("button", { name: "Email me a code" });
    expect(google.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
