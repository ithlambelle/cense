// Created with Claude Code (2026-12-09). The drop-off events (tracking plan
// 11): the real track() takes each one with its properties and refuses
// anything else, and the words they carry come from short fixed lists, never
// from what the student's bank says.
import { describe, expect, it } from "vitest";

import { track, type AnalyticsEvent } from "@/lib/analytics";
import { EVENTS } from "@/lib/analytics-catalog";
import { comingUpRows, type ComingUpCard } from "@/lib/home/coming-up";

import {
  COMING_UP_KINDS,
  comingUpKind,
  LINK_EXIT_STATUSES,
  LINK_PURPOSES,
  linkExitStatus,
  linkPurposeOf,
  REFRESH_FAILURE_REASONS,
  REFRESH_PLACES,
  refreshFailureReason,
  SAFE_TO_SPEND_STATES,
  safeToSpendState,
} from "./drop-off-events";

// One good example of each new event.
const SAMPLES = {
  bank_link_started: { purpose: "first_bank" },
  bank_link_exited: { purpose: "first_bank", outcome: "cancelled", status: "requires_credentials" },
  bank_link_completed: { purpose: "reconnect" },
  bank_reading_confirmed: {},
  safe_to_spend_viewed: { state: "number" },
  how_it_adds_up_viewed: { place: "home" },
  bank_refresh_failed: { place: "home", reason: "bank_unavailable" },
  coming_up_row_clicked: { kind: "bill" },
} as const satisfies Partial<Record<AnalyticsEvent, object>>;

// track() as a screen calls it, with properties TypeScript would refuse.
const send = track as (event: AnalyticsEvent, props?: object) => void;
const samples = Object.entries(SAMPLES) as [keyof typeof SAMPLES, object][];

describe("the drop-off events and the real track()", () => {
  it.each(samples)("%s is taken with its properties", (event, props) => {
    expect(() => send(event, props)).not.toThrow();
    expect(EVENTS[event].addedIn).toBe(11);
    expect(EVENTS[event].owner).toBe("Ben");
  });

  // What a careless change could try to send: each is refused, on every event.
  it.each(samples)("%s refuses a property outside the catalog", (event, props) => {
    for (const extra of [{ amount_cents: 4200 }, { institution: "First Platypus Bank" }, { date: "2026-12-09" }, { account_id: "acc-1" }, { daily_cents: 0 }]) {
      expect(() => send(event, { ...props, ...extra }), JSON.stringify(extra)).toThrow(/does not match the catalog/);
    }
  });

  it("refuses a word outside each list", () => {
    expect(() => send("bank_link_started", { purpose: "First Platypus Bank" })).toThrow(/does not match the catalog/);
    expect(() => send("bank_link_exited", { purpose: "first_bank", outcome: "cancelled", status: "INVALID_CREDENTIALS" })).toThrow(/does not match the catalog/);
    expect(() => send("safe_to_spend_viewed", { state: "zero" })).toThrow(/does not match the catalog/);
    expect(() => send("safe_to_spend_viewed", { state: 4200 })).toThrow(/does not match the catalog/);
    expect(() => send("bank_refresh_failed", { place: "home", reason: "ITEM_LOGIN_REQUIRED" })).toThrow(/does not match the catalog/);
    expect(() => send("coming_up_row_clicked", { kind: "Rent, $650" })).toThrow(/does not match the catalog/);
    expect(() => send("bank_reading_confirmed", { found: 3 })).toThrow(/does not match the catalog/);
  });

  it("takes every word of every list", () => {
    for (const purpose of LINK_PURPOSES) {
      expect(() => send("bank_link_started", { purpose })).not.toThrow();
      expect(() => send("bank_link_completed", { purpose })).not.toThrow();
    }
    for (const status of LINK_EXIT_STATUSES) expect(() => send("bank_link_exited", { purpose: "another_bank", outcome: "failed", status })).not.toThrow();
    for (const state of SAFE_TO_SPEND_STATES) expect(() => send("safe_to_spend_viewed", { state })).not.toThrow();
    for (const place of REFRESH_PLACES) for (const reason of REFRESH_FAILURE_REASONS) expect(() => send("bank_refresh_failed", { place, reason })).not.toThrow();
    for (const kind of COMING_UP_KINDS) expect(() => send("coming_up_row_clicked", { kind })).not.toThrow();
  });

  it("holds only words and yes or no, never a number or free text", () => {
    for (const [event] of samples) {
      for (const [prop, schema] of Object.entries(EVENTS[event].properties.shape)) {
        expect(schema.safeParse(4200).success, `${event}.${prop}`).toBe(false);
        expect(schema.safeParse("anything a student or a bank could type").success, `${event}.${prop}`).toBe(false);
      }
    }
  });

  it("never says the number is $0, or that no pay was found (students are identified)", () => {
    expect(SAFE_TO_SPEND_STATES.join(" ")).not.toMatch(/zero|income|pay|broke|short|negative/);
  });
});

describe("linkPurposeOf", () => {
  it("names what Link was opened for", () => {
    expect(linkPurposeOf({ mode: "create" })).toBe("first_bank");
    expect(linkPurposeOf({ mode: "create", another: true })).toBe("another_bank");
    expect(linkPurposeOf({ mode: "update" })).toBe("reconnect");
    expect(linkPurposeOf()).toBe("first_bank");
  });
});

describe("linkExitStatus", () => {
  it("passes on Plaid's own exit status, and nothing else from Link's metadata", () => {
    const metadata = { status: "requires_credentials", institution: { name: "First Platypus Bank", institution_id: "ins_109508" }, link_session_id: "abc", request_id: "r1" };
    expect(linkExitStatus(metadata)).toBe("requires_credentials");
    expect(linkExitStatus({ status: "institution_not_found" })).toBe("institution_not_found");
  });

  it("says other for a status it does not know, and none when there is none", () => {
    expect(linkExitStatus({ status: "First Platypus Bank" })).toBe("other");
    expect(linkExitStatus({ status: "" })).toBe("none");
    expect(linkExitStatus({ status: null })).toBe("none");
    expect(linkExitStatus({})).toBe("none");
    expect(linkExitStatus(null)).toBe("none");
    expect(linkExitStatus(undefined)).toBe("none");
  });
});

describe("safeToSpendState", () => {
  const cash = (counted: boolean) => ({ kind: "cash" as const, counted });
  it("follows the card's own branches", () => {
    expect(safeToSpendState(null)).toBe("not_linked");
    expect(safeToSpendState({ status: "reconnect_needed", answered: true, accounts: [cash(true)] })).toBe("reconnect_needed");
    expect(safeToSpendState({ status: "relink_needed", answered: false, accounts: [] })).toBe("relink_needed");
    expect(safeToSpendState({ status: "active", answered: false, accounts: [cash(true)] })).toBe("setup_unfinished");
    expect(safeToSpendState({ status: "active", answered: true, accounts: [cash(false)] })).toBe("none_counted");
    expect(safeToSpendState({ status: "active", answered: true, accounts: [cash(true)] })).toBe("number");
  });
});

describe("refreshFailureReason", () => {
  it("keeps Cense's own error words, and no other text", () => {
    expect(refreshFailureReason("reconnect_needed")).toBe("reconnect_needed");
    expect(refreshFailureReason("relink_needed")).toBe("relink_needed");
    expect(refreshFailureReason("bank_unavailable")).toBe("bank_unavailable");
    expect(refreshFailureReason("not_linked")).toBe("not_linked");
    expect(refreshFailureReason(null)).toBe("no_answer");
    expect(refreshFailureReason("database_unavailable")).toBe("other");
    expect(refreshFailureReason("Your bank needs you to sign in again.")).toBe("other");
  });
});

describe("comingUpKind", () => {
  const card: ComingUpCard = {
    applicationId: "00000000-0000-4000-8000-000000000001",
    name: "Discover",
    creditLimitCents: 50_000,
    spendLimitCents: null,
    statementClosingDay: 13,
    paymentDueDay: 6,
    autopayStatus: "off",
  };

  it("names each row Coming up builds, from the start of its key only", () => {
    const rows = comingUpRows({
      today: "2026-11-09",
      cards: [card],
      bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 65_000, dueDay: 15 }],
      paychecks: [{ date: "2026-11-20", amountCents: 48_000 }],
    });
    expect(rows.map((row) => [row.title, comingUpKind(row.key)])).toEqual([
      ["Nov 13  Statement closes", "card_statement"],
      ["Nov 15  Rent, $650", "bill"],
      ["Nov 20  Paycheck, $480", "payday"],
      ["Dec 6  Payment due", "card_due"],
    ]);
  });

  it("says other for a kind of row it does not know, never a piece of the key", () => {
    expect(comingUpKind("found-Spotify-1199-2026-11-20")).toBe("other");
    expect(comingUpKind("")).toBe("other");
  });
});
