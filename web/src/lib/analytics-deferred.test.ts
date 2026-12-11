// @vitest-environment jsdom
// Created with Claude Code (2026-12-07). PostHog loads after the page has
// loaded (lib/analytics.ts, startAnalytics). Meanwhile calls wait in order, an
// event keeps its time and page, an early error is still sent as unhandled,
// and a log out or opt-out reaches the browser's storage at once.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
  const calls: string[] = [];
  const instance = {
    __loaded: false,
    init: vi.fn((_token: string, config: { loaded?: (i: unknown) => void }) => {
      instance.__loaded = true;
      calls.push("init");
      config.loaded?.(instance);
    }),
    register: vi.fn(() => calls.push("register")),
    capture: vi.fn<(event: string, properties?: unknown, options?: unknown) => number>((event) => calls.push(`capture ${event}`)),
    identify: vi.fn((id: string) => calls.push(`identify ${id}`)),
    reset: vi.fn(() => calls.push("reset")),
    opt_out_capturing: vi.fn(() => calls.push("opt_out")),
    has_opted_out_capturing: vi.fn(() => false),
    get_explicit_consent_status: vi.fn(() => "pending"),
    get_distinct_id: vi.fn(() => "anonymous"),
    _isIdentified: vi.fn(() => false),
    captureException: vi.fn(() => calls.push("exception")),
    exceptions: {
      buildProperties: vi.fn((error: unknown, meta: { handled: boolean }) => ({ $exception_list: [{ value: String(error), mechanism: meta }] })),
      sendExceptionEvent: vi.fn(() => calls.push("unhandled exception")),
    },
  };
  return { calls, instance };
});
vi.mock("posthog-js", () => ({ default: fake.instance }));
vi.mock("posthog-js/dist/exception-autocapture", () => ({}));

const STUDENT = "00000000-0000-4000-8000-000000000001";
const TOKEN = "phc_test";

// The page's loading, driven by the test: jsdom has always finished loading
// and has no idle callback of its own.
let readyState: DocumentReadyState = "loading";
let idle: (() => void) | null = null;
function loadPage() {
  readyState = "complete";
  window.dispatchEvent(new Event("load"));
}
function goIdle() {
  idle?.();
}

// A fresh module each time: its state is the page's state.
async function analytics() {
  vi.resetModules();
  return import("./analytics");
}

beforeEach(() => {
  readyState = "loading";
  idle = null;
  Object.defineProperty(document, "readyState", { configurable: true, get: () => readyState });
  vi.stubGlobal("requestIdleCallback", (callback: () => void) => {
    idle = callback;
    return 1;
  });
  fake.calls.length = 0;
  fake.instance.__loaded = false;
  vi.clearAllMocks();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/home");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("startAnalytics", () => {
  it("loads PostHog only once the page has loaded and gone idle, then runs what waited, in order", async () => {
    const { identify, startAnalytics, track } = await analytics();
    startAnalytics(TOKEN);
    identify(STUDENT, false);
    track("quiz_completed", { retake: false });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fake.instance.init).not.toHaveBeenCalled();

    loadPage();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fake.instance.init).not.toHaveBeenCalled();

    goIdle();
    await vi.waitFor(() => expect(fake.instance.init).toHaveBeenCalledTimes(1));
    expect(fake.calls).toEqual(["init", "register", `identify ${STUDENT}`, "register", "capture quiz_completed"]);

    // Once loaded, calls go straight through, unchanged.
    track("denial_plan_viewed");
    expect(fake.instance.capture).toHaveBeenLastCalledWith("denial_plan_viewed", {}, undefined);
  });

  it("keeps the time and the page an event happened on, not the page open when PostHog loads", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T12:00:00Z"));
    const { startAnalytics, track } = await analytics();
    startAnalytics(TOKEN);
    window.history.pushState(null, "", "/quiz");
    track("quiz_completed", { retake: false });
    window.history.pushState(null, "", "/results");
    vi.setSystemTime(new Date("2026-12-07T12:00:04Z"));
    loadPage();
    goIdle();
    await vi.waitFor(() => expect(fake.instance.capture).toHaveBeenCalled());
    expect(fake.instance.capture).toHaveBeenCalledWith(
      "quiz_completed",
      { $current_url: "http://localhost:3000/quiz", $pathname: "/quiz", retake: false },
      { timestamp: new Date("2026-12-07T12:00:00Z") },
    );
  });

  it("drops the student's id from the browser at log out, before PostHog has loaded, and loads it at once", async () => {
    window.localStorage.setItem(`ph_${TOKEN}_posthog`, JSON.stringify({ distinct_id: STUDENT }));
    const { resetAnalytics, startAnalytics } = await analytics();
    startAnalytics(TOKEN);
    resetAnalytics();
    expect(window.localStorage.getItem(`ph_${TOKEN}_posthog`)).toBeNull();
    // No load event, no idle: the reset does not wait for them.
    await vi.waitFor(() => expect(fake.calls).toContain("reset"));
  });

  it("writes an opt-out to the browser at once, without loading PostHog early", async () => {
    const { applyAnalyticsChoice, identify, startAnalytics } = await analytics();
    startAnalytics(TOKEN);
    identify(STUDENT, false, false);
    applyAnalyticsChoice(false, STUDENT, false);
    expect(window.localStorage.getItem(`__ph_opt_in_out_${TOKEN}`)).toBe("0");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fake.instance.init).not.toHaveBeenCalled();
  });

  it("forgets a deleted student in the browser at once: no id, opted out", async () => {
    window.localStorage.setItem(`ph_${TOKEN}_posthog`, JSON.stringify({ distinct_id: STUDENT }));
    const { forgetDeletedStudent, startAnalytics } = await analytics();
    startAnalytics(TOKEN);
    forgetDeletedStudent();
    expect(window.localStorage.getItem(`ph_${TOKEN}_posthog`)).toBeNull();
    expect(window.localStorage.getItem(`__ph_opt_in_out_${TOKEN}`)).toBe("0");
    await vi.waitFor(() => expect(fake.calls).toEqual(expect.arrayContaining(["reset", "opt_out"])));
  });

  it("loads PostHog at once to pause it before an account is deleted, instead of waiting for the page", async () => {
    const { pauseAnalytics, startAnalytics } = await analytics();
    startAnalytics(TOKEN);
    fake.instance.has_opted_out_capturing.mockReturnValue(true);
    const resume = await pauseAnalytics();
    expect(fake.instance.init).toHaveBeenCalledTimes(1);
    expect(fake.instance.opt_out_capturing).toHaveBeenCalled();
    expect(typeof resume).toBe("function");
  });

  it("still reports errors from before PostHog loaded as unhandled, on the page they happened, the first 20", async () => {
    const { startAnalytics } = await analytics();
    startAnalytics(TOKEN);
    window.history.pushState(null, "", "/quiz");
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("hydration broke") }));
    window.history.pushState(null, "", "/results");
    window.dispatchEvent(new ErrorEvent("error", { message: "Script error." }));
    for (let i = 0; i < 30; i += 1) window.dispatchEvent(new ErrorEvent("error", { error: new Error(`more ${i}`) }));
    loadPage();
    goIdle();
    await vi.waitFor(() => expect(fake.instance.exceptions.sendExceptionEvent).toHaveBeenCalledTimes(20));
    expect(fake.instance.exceptions.buildProperties).toHaveBeenNthCalledWith(1, new Error("hydration broke"), { handled: false });
    expect(fake.instance.exceptions.buildProperties).toHaveBeenNthCalledWith(2, "Script error.", { handled: false });
    expect(fake.instance.exceptions.sendExceptionEvent).toHaveBeenNthCalledWith(1, expect.objectContaining({ $pathname: "/quiz", where: "before_analytics_loaded" }));
    // From here PostHog catches errors itself: nothing more is held.
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("later") }));
    expect(fake.instance.exceptions.sendExceptionEvent).toHaveBeenCalledTimes(20);
  });

  it("gives up quietly when PostHog cannot load: the app carries on and account deletion is not held up", async () => {
    fake.instance.init.mockImplementationOnce(() => {
      throw new Error("init failed");
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { pauseAnalytics, startAnalytics, track } = await analytics();
    startAnalytics(TOKEN);
    track("quiz_completed", { retake: false });
    loadPage();
    goIdle();
    await vi.waitFor(() => expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("analytics_init_failed")));
    track("quiz_completed", { retake: false });
    expect(fake.instance.capture).not.toHaveBeenCalled();
    const resume = await pauseAnalytics();
    expect(typeof resume).toBe("function");
  });

  it("loads nothing and keeps nothing without a project token", async () => {
    const { resetAnalytics, track } = await analytics();
    track("quiz_completed", { retake: false });
    resetAnalytics();
    loadPage();
    goIdle();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fake.instance.init).not.toHaveBeenCalled();
    expect(fake.calls).toEqual([]);
  });
});
