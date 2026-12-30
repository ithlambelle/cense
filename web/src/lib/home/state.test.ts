import { describe, expect, it } from "vitest";

import type { Application } from "../api/application";
import { listCards } from "../cards/catalog";
import { computeResult } from "../results/compute";
import {
  byLatestChange,
  cardApplication,
  celebrating,
  firstStatementEmailUpcoming,
  homeState,
  needsDetail,
  nextStatementLabel,
  otherCardHref,
  paymentReminderOn,
  planApplication,
  profileInitial,
  reminderStatus,
  STATUS_PILLS,
} from "./state";

const ALL_SIX = { under21: true, incomeBand: "under_5k", student: true, standing: "none", recentDenial: false, canDeposit: true };
const cards = listCards();

function app(id: string, status: Application["status"], statusUpdatedAt: string): Application {
  return {
    id: `00000000-0000-4000-8000-00000000000${id}`,
    cardId: null,
    cardName: `Card ${id}`,
    status,
    creditLimitCents: null,
    appliedAt: null,
    statusUpdatedAt,
  };
}

describe("homeState", () => {
  it("asks for the quiz when nothing is saved, and says when some answers are", () => {
    expect(homeState([], computeResult(undefined, cards), 0)).toEqual({ kind: "no_quiz", answered: 0 });
    expect(homeState([], computeResult({ under21: true }, cards), 1)).toEqual({ kind: "no_quiz", answered: 1 });
  });

  it("shows the match when the quiz is done and nothing is tracked", () => {
    const state = homeState([], computeResult(ALL_SIX, cards), 1);
    expect(state.kind).toBe("matched");
  });

  it("shows no card with the rules' reason when none fits", () => {
    const state = homeState([], computeResult({ ...ALL_SIX, incomeBand: "none" }, cards), 1);
    expect(state.kind).toBe("no_card");
    if (state.kind === "no_card") expect(state.reason).toContain("under 21");
  });

  it("puts tracked cards ahead of the quiz, newest change first", () => {
    const older = app("1", "approved", "2026-10-01T00:00:00Z");
    const newer = app("2", "rejected", "2026-10-10T00:00:00Z");
    const state = homeState([older, newer], computeResult(ALL_SIX, cards), 1);
    expect(state).toEqual({ kind: "tracking", primary: newer, others: [older] });
  });

  it("treats a card the student already had like any approved card", () => {
    const added = { ...app("3", "approved", "2026-10-05T00:00:00Z"), creditLimitCents: 50000 };
    const state = homeState([added], computeResult(undefined, cards), 0);
    expect(state).toEqual({ kind: "tracking", primary: added, others: [] });
  });
});

// Home and the Cards tab's "Your cards" share these, so they cannot drift.
describe("tracked cards, as Home lists them", () => {
  const older = app("1", "approved", "2026-10-01T00:00:00Z");
  const newer = app("2", "rejected", "2026-10-10T00:00:00Z");
  const tied = app("3", "applied", "2026-10-01T00:00:00Z");

  it("orders them newest change first, ties as given, without changing the list it was handed", () => {
    const given = [older, tied, newer];
    expect(byLatestChange(given)).toEqual([newer, older, tied]);
    expect(given).toEqual([older, tied, newer]);
    const state = homeState(given, computeResult(undefined, cards), 0);
    expect(state.kind === "tracking" ? [state.primary, ...state.others] : []).toEqual(byLatestChange(given));
  });

  it("opens each card where its next step is", () => {
    expect(otherCardHref(tied, [])).toBe(`/applications/${tied.id}`);
    expect(otherCardHref(older, [])).toBe(`/applications/${older.id}/setup`);
    expect(otherCardHref(newer, [])).toBe(`/denied/plan?application=${newer.id}`);
    expect(otherCardHref(newer, [newer.id])).toBe(`/denied?application=${newer.id}`);
  });

  it("names each status in the status pill's words", () => {
    expect(STATUS_PILLS).toEqual({ applied: "APPLIED", approved: "APPROVED", rejected: "NOT APPROVED" });
  });
});

describe("planApplication", () => {
  const older = app("1", "approved", "2026-10-01T00:00:00Z");
  const newer = app("2", "approved", "2026-10-10T00:00:00Z");
  const denied = app("3", "rejected", "2026-10-12T00:00:00Z");

  it("opens the approved card that was asked for, even when it is not the newest", () => {
    expect(planApplication([newer, older, denied], older.id)).toBe(older);
  });

  it("falls back to the most recently approved card when none, or no valid one, is asked for", () => {
    expect(planApplication([older, denied, newer], null)).toBe(newer);
    expect(planApplication([older, newer], "00000000-0000-4000-8000-000000000999")).toBe(newer);
  });

  it("never opens a plan for a card that is not approved", () => {
    expect(planApplication([older, denied], denied.id)).toBe(older);
    expect(planApplication([denied], denied.id)).toBeNull();
    expect(planApplication([], null)).toBeNull();
  });
});

describe("cardApplication", () => {
  const forCard = (application: Application) => ({ ...application, cardId: "discover-it-student-cash-back" });
  const older = forCard(app("1", "applied", "2026-10-10T00:00:00Z"));
  const newer = forCard(app("2", "approved", "2026-10-12T00:00:00Z"));
  const denied = forCard(app("3", "rejected", "2026-10-14T00:00:00Z"));
  const other = app("4", "applied", "2026-10-15T00:00:00Z");

  it("picks the most recently changed application for the card that is still open to update", () => {
    expect(cardApplication([older, denied, newer, other], "discover-it-student-cash-back")).toBe(newer);
  });

  it("falls back to a denied one, and is null for a card the student does not track", () => {
    expect(cardApplication([denied, other], "discover-it-student-cash-back")).toBe(denied);
    expect(cardApplication([other], "discover-it-student-cash-back")).toBeNull();
  });
});

describe("celebrating", () => {
  const none = computeResult(undefined, cards);
  it("celebrates only the approved card Home leads with, named by the flag", () => {
    const newest = app("1", "approved", "2026-10-22T00:00:00Z");
    const state = homeState([newest, app("2", "approved", "2026-10-01T00:00:00Z")], none, 1);
    expect(celebrating(state, newest.id)).toBe(true);
    expect(celebrating(state, null)).toBe(false);
    expect(celebrating(state, "00000000-0000-4000-8000-000000000002")).toBe(false);
    expect(celebrating(homeState([app("1", "applied", "2026-10-22T00:00:00Z")], none, 1), newest.id)).toBe(false);
  });
});

describe("profileInitial", () => {
  it("uses the email's first letter, uppercase, until a name is saved", () => {
    expect(profileInitial("maya@bu.edu")).toBe("M");
    expect(profileInitial(null)).toBe("");
  });
});

describe("needsDetail", () => {
  it("reads the denial reason and autopay only for an approved or denied leading card", () => {
    const none = computeResult(undefined, cards);
    expect(needsDetail(homeState([app("1", "approved", "2026-10-01T00:00:00Z")], none, 1))).toBe(true);
    expect(needsDetail(homeState([app("2", "rejected", "2026-10-01T00:00:00Z")], none, 1))).toBe(true);
    expect(needsDetail(homeState([app("3", "applied", "2026-10-01T00:00:00Z")], none, 1))).toBe(false);
    expect(needsDetail(homeState([], none, 0))).toBe(false);
  });
});

describe("paymentReminderOn", () => {
  const on = { paymentDue: true, statementClosing: true, emailsOn: true };
  const card = { autopayStatus: "unknown" as const, statementClosingDay: null, paymentDueDay: 9 };

  it("needs the due day saved, the due-date email on and emails not off", () => {
    expect(paymentReminderOn(card, on)).toBe(true);
    expect(paymentReminderOn({ ...card, paymentDueDay: null }, on)).toBe(false);
    expect(paymentReminderOn(null, on)).toBe(false);
    expect(paymentReminderOn(card, { ...on, paymentDue: false })).toBe(false);
    expect(paymentReminderOn(card, { ...on, emailsOn: false })).toBe(false);
  });

  it("with autopay on, needs both days and the statement email, not the due-date email it never sends", () => {
    const autopay = { autopayStatus: "on" as const, statementClosingDay: 14, paymentDueDay: 9 };
    expect(paymentReminderOn(autopay, { ...on, paymentDue: false })).toBe(true);
    expect(paymentReminderOn(autopay, { ...on, statementClosing: false })).toBe(false);
    expect(paymentReminderOn({ ...autopay, statementClosingDay: null }, on)).toBe(false);
    expect(paymentReminderOn(autopay, { ...on, emailsOn: false })).toBe(false);
  });
});

describe("reminderStatus", () => {
  const all = { emailsOn: true, statementClosing: true, paymentDue: true };
  it("is not set until both days are saved, then on while either email is", () => {
    expect(reminderStatus({ statementClosingDay: null, paymentDueDay: 9 }, all)).toBe("not_set");
    expect(reminderStatus({ statementClosingDay: 14, paymentDueDay: 9 }, all)).toBe("on");
    expect(reminderStatus({ statementClosingDay: 14, paymentDueDay: 9 }, { ...all, paymentDue: false })).toBe("on");
    expect(reminderStatus({ statementClosingDay: 14, paymentDueDay: 9 }, { ...all, paymentDue: false, statementClosing: false })).toBe("off");
    expect(reminderStatus({ statementClosingDay: 14, paymentDueDay: 9 }, { ...all, emailsOn: false })).toBe("off");
  });
});

describe("firstStatementEmailUpcoming", () => {
  const base = {
    source: "application" as const,
    autopayStatus: "unknown",
    statementClosingDay: 12,
    checkAutopay: true,
    scheduled: { occurrence: "2026-11-12", sentAt: null, attempts: 0 },
    today: "2026-10-25",
  };

  it("is upcoming for a new card while its email is scheduled and not sent", () => {
    expect(firstStatementEmailUpcoming(base)).toBe(true);
    // days not saved yet: it is scheduled once they are
    expect(firstStatementEmailUpcoming({ ...base, statementClosingDay: null, scheduled: null })).toBe(true);
  });

  it("is not once it has gone, after its last try, or past its window", () => {
    expect(firstStatementEmailUpcoming({ ...base, scheduled: { ...base.scheduled, sentAt: "2026-11-13T13:05:00Z" } })).toBe(false);
    expect(firstStatementEmailUpcoming({ ...base, scheduled: { ...base.scheduled, attempts: 3 } })).toBe(false);
    // closed Oct 21: still on Oct 24, not on Oct 25
    expect(firstStatementEmailUpcoming({ ...base, scheduled: { ...base.scheduled, occurrence: "2026-10-21" }, today: "2026-10-24" })).toBe(true);
    expect(firstStatementEmailUpcoming({ ...base, scheduled: { ...base.scheduled, occurrence: "2026-10-21" } })).toBe(false);
    // days saved but nothing scheduled (window passed when they were saved, or emails off)
    expect(firstStatementEmailUpcoming({ ...base, scheduled: null })).toBe(false);
  });

  it("is never for a card the student already had, with the email off, or with autopay on", () => {
    expect(firstStatementEmailUpcoming({ ...base, source: "added" })).toBe(false);
    expect(firstStatementEmailUpcoming({ ...base, checkAutopay: false })).toBe(false);
    expect(firstStatementEmailUpcoming({ ...base, autopayStatus: "on" })).toBe(false);
  });
});

describe("nextStatementLabel", () => {
  it("is the next closing day on or after today, as the reminder emails find it", () => {
    expect(nextStatementLabel(14, "2026-11-25")).toBe("Dec 14");
    expect(nextStatementLabel(25, "2026-11-25")).toBe("Nov 25");
    // A day a short month lacks falls on its last day.
    expect(nextStatementLabel(31, "2027-02-01")).toBe("Feb 28");
    expect(nextStatementLabel(12, "2026-12-20")).toBe("Jan 12");
  });

  it("is null without a saved day, a readable today or a real day", () => {
    expect(nextStatementLabel(null, "2026-11-25")).toBeNull();
    expect(nextStatementLabel(14, null)).toBeNull();
    expect(nextStatementLabel(0, "2026-11-25")).toBeNull();
    expect(nextStatementLabel(32, "2026-11-25")).toBeNull();
  });
});
