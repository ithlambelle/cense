// @vitest-environment jsdom
// Created with Claude Code (2026-12-09). What opening Plaid Link sends to
// analytics (the pilot funnel's first step): one start each time Link is asked
// to open, one exit when it ends without a bank, with Plaid's exit status
// only, and nothing that says which bank. The spy passes every event on to the
// real track(), so one outside the catalog fails the test.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("@/lib/analytics", async (original) => {
  const real = await original<typeof import("@/lib/analytics")>();
  return {
    ...real,
    track: (...args: Parameters<typeof real.track>) => {
      sent.track(...args);
      real.track(...args);
    },
  };
});

import { openLink, PLAID_LINK_SCRIPT } from "./link";

type LinkConfig = Parameters<NonNullable<Window["Plaid"]>["create"]>[0];

const create = { mode: "create" as const, studentId: "student-1", expiration: "2099-01-01T00:00:00Z" };
const BANK = { institution: { name: "First Platypus Bank", institution_id: "ins_109508" } };

// A Link that does `run` as soon as it opens.
function plaid(run: (config: LinkConfig) => void) {
  window.Plaid = { create: (config) => ({ open: () => run(config), destroy: vi.fn() }) };
}

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  delete window.Plaid;
  sent.track.mockClear();
  vi.restoreAllMocks();
});

describe("openLink and the pilot funnel", () => {
  it("counts one start for a first bank, and no exit when the bank connects", async () => {
    plaid((config) => config.onSuccess("public-once", BANK));
    await openLink("link-1", create);
    expect(sent.track.mock.calls).toEqual([["bank_link_started", { purpose: "first_bank" }]]);
  });

  it("says another bank, and a reconnect, apart", async () => {
    plaid((config) => config.onSuccess("public-once", BANK));
    await openLink("link-1", { ...create, another: true });
    await openLink("link-2", { ...create, mode: "update", bankId: "11111111-1111-4111-8111-111111111111" });
    expect(sent.track.mock.calls).toEqual([
      ["bank_link_started", { purpose: "another_bank" }],
      ["bank_link_started", { purpose: "reconnect" }],
    ]);
  });

  it("counts a closed Link once, with Plaid's exit status and never the bank", async () => {
    plaid((config) => config.onExit(null, { status: "requires_credentials", ...BANK, link_session_id: "session-1" }));
    expect(await openLink("link-1", create)).toEqual({ kind: "cancelled" });
    expect(sent.track.mock.calls).toEqual([
      ["bank_link_started", { purpose: "first_bank" }],
      ["bank_link_exited", { purpose: "first_bank", outcome: "cancelled", status: "requires_credentials" }],
    ]);
    expect(JSON.stringify(sent.track.mock.calls)).not.toMatch(/Platypus|ins_109508|session-1|link-1/);
  });

  it("counts an error from Plaid or the bank as failed, without its code or message", async () => {
    plaid((config) => config.onExit({ error_type: "ITEM_ERROR", error_code: "INVALID_CREDENTIALS" }, { status: "requires_credentials" }));
    expect(await openLink("link-1", create)).toEqual({ kind: "failed" });
    expect(sent.track.mock.calls[1]).toEqual(["bank_link_exited", { purpose: "first_bank", outcome: "failed", status: "requires_credentials" }]);
    expect(JSON.stringify(sent.track.mock.calls)).not.toMatch(/INVALID_CREDENTIALS|ITEM_ERROR/);
  });

  it("counts once when Plaid calls back twice", async () => {
    plaid((config) => {
      config.onExit(null, { status: "institution_not_found" });
      config.onExit(null, { status: "institution_not_found" });
    });
    await openLink("link-1", create);
    expect(sent.track.mock.calls.filter(([event]) => event === "bank_link_exited")).toHaveLength(1);
  });

  it("counts a Link that could not start as failed, with no status", async () => {
    window.Plaid = {
      create: () => {
        throw new Error("bad token");
      },
    };
    expect(await openLink("link-1", create)).toEqual({ kind: "failed" });
    expect(sent.track.mock.calls[1]).toEqual(["bank_link_exited", { purpose: "first_bank", outcome: "failed", status: "none" }]);
  });

  it("counts a Link whose script never loaded as unavailable", async () => {
    // The script tag fails to load, as behind a blocker or offline.
    const append = vi.spyOn(document.head, "appendChild").mockImplementation((node) => {
      queueMicrotask(() => (node as HTMLScriptElement).onerror?.(new Event("error")));
      return node;
    });
    expect(await openLink("link-1", create)).toEqual({ kind: "unavailable" });
    expect((append.mock.calls[0][0] as HTMLScriptElement).src).toBe(PLAID_LINK_SCRIPT);
    expect(sent.track.mock.calls).toEqual([
      ["bank_link_started", { purpose: "first_bank" }],
      ["bank_link_exited", { purpose: "first_bank", outcome: "unavailable", status: "none" }],
    ]);
  });

  it("does not count a second start when Link carries on after the bank's own sign-in page", async () => {
    plaid((config) => config.onExit(null, { status: "requires_oauth" }));
    const redirect = "https://cense.example/safe-to-spend/oauth?oauth_state_id=abc";
    await openLink("link-1", { ...create, another: true, receivedRedirectUri: redirect });
    // The exit still is: the student came back and closed Link.
    expect(sent.track.mock.calls).toEqual([["bank_link_exited", { purpose: "another_bank", outcome: "cancelled", status: "requires_oauth" }]]);
  });
});
