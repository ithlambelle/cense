import type { PostHog } from "posthog-js";

import { EVENTS, sentFrom, type AnalyticsEvent, type EventProperties, type HasNoProperties } from "@/lib/analytics-catalog";
import { analyticsEnvironment, baseProperties, EVENT_SEND_INTERVAL_MS, posthogConfig } from "@/lib/analytics-config";

// The only door to PostHog (a lint rule bans importing posthog-js elsewhere).
// Every event is checked against the catalog in analytics-catalog.ts.
//
// Add SENSITIVE to an element's className when its text says something about
// the student: their answers, a card's status, a credit limit. Autocapture then
// keeps the click but drops the text, and session replay shows asterisks.
export { NO_CAPTURE, SENSITIVE, SENSITIVE_SELECTOR } from "@/lib/analytics-config";
export type { AnalyticsEvent, EventProperties } from "@/lib/analytics-catalog";

// PostHog loads once the page has loaded and gone quiet (startAnalytics), not
// before the app hydrates: it is a third of a page's JavaScript, and on a
// phone it held back the moment taps work (load speed audit, Dec 7). Until
// then calls wait in order, each event keeping its time and page, and errors
// nothing caught are held. Log out and opt-out reach the browser's storage at
// once (forgetNow). Not kept: the automatic page view of a screen left before
// PostHog loads, and anything from a visit that closes before it does. With no
// project token nothing loads and every call does nothing.
let posthog: PostHog | null = null;
let loading: Promise<PostHog | null> | null = null;
let projectToken: string | null = null;
// Starts the load now instead of after the page goes quiet.
let hurry: () => void = () => {};
const waiting: ((loaded: PostHog, late: boolean) => void)[] = [];
// So a page left open while PostHog cannot load never grows the queue for ever.
const MAX_WAITING = 500;

// Runs `run` with PostHog now when it has loaded, later when it is loading,
// and never when it will not load. `late` says it ran after waiting.
function withPostHog(run: (loaded: PostHog, late: boolean) => void): void {
  if (posthog) {
    if (posthog.__loaded) run(posthog, false);
    return;
  }
  if (loading && waiting.length < MAX_WAITING) waiting.push(run);
}

// Loads and starts PostHog once the page has loaded and the browser is idle
// (at most 2 s after load; 200 ms where there is no idle callback), or at once
// when something cannot wait (hurry), then runs what waited, in order.
export function startAnalytics(token: string): void {
  if (loading || posthog) return;
  projectToken = token;
  const early = holdEarlyErrors();
  const hurried = new Promise<void>((resolve) => (hurry = resolve));
  loading = Promise.race([afterPageLoad(), hurried])
    // Error tracking comes with the library, so it starts with PostHog: fetched
    // on its own, after init, it left a gap.
    .then(() => Promise.all([import("posthog-js"), import("posthog-js/dist/exception-autocapture")]))
    .then(([{ default: loaded }]) => {
      loaded.init(token, {
        ...posthogConfig(),
        loaded: (instance) => instance.register(baseProperties()),
      });
      posthog = loaded;
      const held = early.release();
      for (const run of waiting.splice(0)) run(loaded, true);
      for (const error of held) sendHeldError(loaded, error);
      return loaded;
    })
    .catch((error: unknown) => {
      // Analytics must never break the app; the failure is still visible.
      console.warn(JSON.stringify({ event: "analytics_init_failed", message: String(error) }));
      early.release();
      waiting.length = 0;
      loading = null;
      return null;
    });
}

function afterPageLoad(): Promise<void> {
  return new Promise((resolve) => {
    const whenIdle = () => {
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(() => resolve(), { timeout: 2000 });
      else setTimeout(resolve, 200);
    };
    if (document.readyState === "complete") whenIdle();
    else window.addEventListener("load", whenIdle, { once: true });
  });
}

// Errors nothing caught, and promises nothing awaited, before PostHog loaded,
// so a page that broke while it hydrated is still reported, with its page.
// The first 20.
type HeldError = { error: unknown; page: ReturnType<typeof pageNow> };

function holdEarlyErrors(): { release: () => HeldError[] } {
  const held: HeldError[] = [];
  const hold = (error: unknown) => {
    if (held.length < 20) held.push({ error, page: pageNow() });
  };
  const onError = (event: ErrorEvent) => hold(event.error ?? event.message);
  const onRejection = (event: PromiseRejectionEvent) => hold(event.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return {
    release() {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      return held.splice(0);
    },
  };
}

// As PostHog would have sent it: unhandled, so alerts on uncaught errors (S51)
// see it.
function sendHeldError(loaded: PostHog, { error, page }: HeldError): void {
  try {
    const properties = loaded.exceptions.buildProperties(error, { handled: false });
    loaded.exceptions.sendExceptionEvent({ ...properties, ...page, where: "before_analytics_loaded" });
  } catch {
    report("analytics_exception_failed", null);
  }
}

// Before PostHog has loaded, a log out or opt-out is written to the storage it
// reads at start (its state, the student's id among it, and its consent key;
// analytics-storage.test.ts checks both names against posthog-js), so closing
// the tab first never leaves either for the next person. Dropping the id also
// loads PostHog now, so the full reset follows.
function forgetNow({ id, optOut }: { id: boolean; optOut: boolean }): void {
  if (posthog || !loading || projectToken === null) return;
  try {
    if (id) window.localStorage.removeItem(`ph_${projectToken}_posthog`);
    if (optOut) window.localStorage.setItem(`__ph_opt_in_out_${projectToken}`, "0");
  } catch {
    report("analytics_reset_failed", null);
  }
  if (id) hurry();
}

// The page a waiting call was made on: PostHog would stamp the one open when
// it loads.
function pageNow(): { $current_url: string; $pathname: string } | null {
  return typeof window === "undefined" ? null : { $current_url: window.location.href, $pathname: window.location.pathname };
}

// For tests only: PostHog as loaded (or null), with nothing waiting.
export function setPostHogForTests(instance: PostHog | null): void {
  posthog = instance;
  loading = null;
  projectToken = null;
  hurry = () => {};
  waiting.length = 0;
}

// For an event copied from a Postgres row (S46): the row id as the event id
// and the row's database time as the event time.
export type TrackOptions = { uuid?: string; timestamp?: Date };

// Events with no properties can leave them out.
type TrackArgs<E extends AnalyticsEvent> = HasNoProperties<E> extends true
  ? [props?: EventProperties<E>, options?: TrackOptions]
  : [props: EventProperties<E>, options?: TrackOptions];

// For components that take an event as props: `props` only when it has any.
export type EventProps<E extends AnalyticsEvent> = { event: E } & (HasNoProperties<E> extends true
  ? { props?: EventProperties<E> }
  : { props: EventProperties<E> });

// A bad event is a bug: it throws in development and tests, so the test that
// sends it fails. In a deployed build it is dropped and reported instead,
// because analytics must never interrupt a student.
export function track<E extends AnalyticsEvent>(event: E, ...[props, options]: TrackArgs<E>): void {
  const parsed = EVENTS[event].properties.safeParse(props ?? {});
  if (!parsed.success || !sentFrom(event).browser) {
    const message = parsed.success
      ? `analytics: "${event}" is sent by the server only`
      : `analytics: "${event}" does not match the catalog: ${parsed.error.message}`;
    if (process.env.NODE_ENV !== "production") throw new Error(message);
    report("analytics_event_invalid", event);
    return;
  }
  // S48: locally and on previews the event is printed, so it can be checked.
  if (process.env.NODE_ENV === "development" || analyticsEnvironment() === "preview") {
    console.info("[analytics]", event, parsed.data);
  }
  // An event that waited for PostHog keeps the time and page it happened on.
  const at = new Date();
  const page = pageNow();
  withPostHog((loaded, late) => {
    try {
      if (late) loaded.capture(event, { ...page, ...parsed.data }, { ...options, timestamp: options?.timestamp ?? at });
      else loaded.capture(event, parsed.data, options);
    } catch {
      report("analytics_capture_failed", event);
    }
  });
}

// True when the browser asks sites not to track: Global Privacy Control, or
// the older Do Not Track. PostHog then captures nothing (respect_dnt in
// analytics-config.ts); this mirrors its check, so a screen can say why.
export function browserAsksNotToTrack(): boolean {
  if (typeof navigator === "undefined") return false;
  const signals: unknown[] = [
    (navigator as Navigator & { globalPrivacyControl?: unknown }).globalPrivacyControl,
    navigator.doNotTrack,
    typeof window !== "undefined" ? (window as Window & { doNotTrack?: unknown }).doNotTrack : undefined,
  ];
  return signals.some((signal) => signal === true || signal === 1 || signal === "1" || signal === "yes");
}

// The signed-in student, by Supabase user id only (S36), on every signed-in
// page load in every context (S48). A different student on the same browser
// starts from a reset, because PostHog cannot move an identified browser to a
// new id. `analyticsOn` is the student's Analytics switch from their profile
// (null when it could not be read): off opts this browser out with PostHog's
// own opt-out, which stops events and recordings, and a browser that is opted
// out is never linked to the student.
export function identify(studentId: string, isInternal: boolean, analyticsOn: boolean | null = null): void {
  if (analyticsOn === false) forgetNow({ id: false, optOut: true });
  withPostHog((posthog) => identifyWith(posthog, studentId, isInternal, analyticsOn));
}

function identifyWith(posthog: PostHog, studentId: string, isInternal: boolean, analyticsOn: boolean | null): void {
  try {
    if (analyticsOn === false) {
      if (!posthog.has_opted_out_capturing()) posthog.opt_out_capturing();
      return;
    }
    // Turned back on, maybe on another device: this browser follows.
    if (analyticsOn === true && posthog.get_explicit_consent_status() === "denied" && !browserAsksNotToTrack()) {
      posthog.opt_in_capturing({ captureEventName: false });
    }
    if (posthog.has_opted_out_capturing()) return;
    if (posthog.get_distinct_id() !== studentId) {
      if (posthog._isIdentified()) resetWith(posthog);
      posthog.identify(studentId);
    }
    posthog.register({ is_internal: isInternal });
  } catch {
    report("analytics_identify_failed", null);
  }
}

// On log out, so the next person on this browser is not linked to the student.
// reset() also clears the properties sent with every event, so they are set again.
export function resetAnalytics(): void {
  forgetNow({ id: true, optOut: false });
  withPostHog(resetWith);
}

function resetWith(posthog: PostHog): void {
  try {
    posthog.reset();
    posthog.register(baseProperties());
  } catch {
    report("analytics_reset_failed", null);
  }
}

// The Analytics switch, once the profile has saved it.
export function applyAnalyticsChoice(analyticsOn: boolean, studentId: string, isInternal: boolean): void {
  if (!analyticsOn) forgetNow({ id: false, optOut: true });
  withPostHog((posthog) => {
    try {
      if (!analyticsOn) {
        posthog.opt_out_capturing();
        return;
      }
      identifyWith(posthog, studentId, isInternal, true);
    } catch {
      report("analytics_choice_failed", null);
    }
  });
}

// Delete my account: nothing new is captured, then one send interval passes,
// so every event already captured under the student's id has reached PostHog
// before PostHog is asked to delete them (an event arriving later would not
// be deleted). Resolves with how to undo the pause if the deletion fails.
export async function pauseAnalytics(): Promise<() => void> {
  try {
    // Still loading: load it now and wait, so nothing it would send is missed.
    if (!posthog) hurry();
    const instance = (await loading) ?? posthog;
    if (!instance?.__loaded) return () => {};
    const before = instance.get_explicit_consent_status();
    const wasCapturing = !instance.has_opted_out_capturing();
    instance.opt_out_capturing();
    if (wasCapturing) await new Promise((resolve) => setTimeout(resolve, EVENT_SEND_INTERVAL_MS + 500));
    return () => {
      try {
        if (before === "granted") instance.opt_in_capturing({ captureEventName: false });
        else if (before === "pending") instance.clear_opt_in_out_capturing();
      } catch {
        report("analytics_resume_failed", null);
      }
    };
  } catch {
    report("analytics_pause_failed", null);
    return () => {};
  }
}

// After the account is deleted: this browser drops the student's id and stays
// opted out. Signing up again with analytics on opts it back in.
export function forgetDeletedStudent(): void {
  forgetNow({ id: true, optOut: true });
  withPostHog((posthog) => {
    try {
      posthog.reset();
      posthog.opt_out_capturing();
    } catch {
      report("analytics_reset_failed", null);
    }
  });
}

// An unexpected error, to PostHog error tracking (S21). Called only by
// reportError() in lib/report-error.ts. `where` is a screen or function name.
export function captureError(where: string, error: unknown): void {
  const page = pageNow();
  withPostHog((posthog, late) => {
    try {
      posthog.captureException(error, late ? { ...page, where } : { where });
    } catch {
      report("analytics_exception_failed", null);
    }
  });
}

// Structured, and never the event's properties.
function report(problem: string, event: AnalyticsEvent | null): void {
  console.warn(JSON.stringify({ event: problem, analyticsEvent: event }));
}
