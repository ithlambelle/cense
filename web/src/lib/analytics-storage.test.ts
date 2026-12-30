// @vitest-environment jsdom
// Created with Claude Code (2026-12-08). lib/analytics.ts loads PostHog late
// and relies on how the real library behaves: the storage keys it clears or
// writes before PostHog loads, and error tracking that starts with the
// library. Checked against posthog-js itself, so an upgrade that changes
// either fails here.
import "posthog-js/dist/exception-autocapture";

import posthog, { type CaptureResult, type PostHog } from "posthog-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { posthogConfig, stripQueryStrings } from "./analytics-config";

const TOKEN = "phc_storage_test";
let sent: CaptureResult[] = [];
let instances = 0;

// The app's own configuration, with nothing leaving the test.
function start(): PostHog {
  instances += 1;
  return posthog.init(
    TOKEN,
    {
      ...posthogConfig(),
      api_host: "http://127.0.0.1:9",
      before_send: (event) => {
        const kept = event ? stripQueryStrings(event) : null;
        if (kept) sent.push(kept);
        return null;
      },
    },
    `storage-test-${instances}`,
  ) as PostHog;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 1100));

beforeEach(() => {
  sent = [];
  window.localStorage.clear();
  window.history.replaceState(null, "", "/home");
});

afterEach(() => {
  window.localStorage.clear();
});

describe("posthog-js, as lib/analytics.ts uses it", () => {
  it("keeps the student's id under ph_<token>_posthog, and starts anonymous without it", async () => {
    const first = start();
    first.identify("student-1");
    await settle();
    expect(window.localStorage.getItem(`ph_${TOKEN}_posthog`)).toContain("student-1");

    window.localStorage.removeItem(`ph_${TOKEN}_posthog`);
    const next = start();
    expect(next.get_distinct_id()).not.toBe("student-1");
  });

  it("starts opted out when __ph_opt_in_out_<token> says 0", () => {
    window.localStorage.setItem(`__ph_opt_in_out_${TOKEN}`, "0");
    const instance = start();
    expect(instance.has_opted_out_capturing()).toBe(true);
  });

  it("catches an error nothing caught from the moment it starts, as unhandled", () => {
    // Only this instance's handler: the others in this file wrap onerror too.
    Reflect.set(window, "onerror", null);
    start();
    sent = [];
    window.onerror?.("broke", "page.js", 1, 1, new Error("broke"));
    const exception = sent.find((event) => event.event === "$exception");
    const first = (exception?.properties.$exception_list as { mechanism: { handled: boolean } }[] | undefined)?.[0];
    expect(first?.mechanism.handled).toBe(false);
  });
});
