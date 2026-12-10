// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UI_VERSION } from "@/lib/ui-version";
import { listCards } from "@/lib/cards/catalog";
import { cardDisplayName, RESULT_HEADLINES } from "@/lib/copy/results";
import type { Application } from "@/lib/api/application";
import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import { comingUpRows } from "@/lib/home/coming-up";
import { homeState } from "@/lib/home/state";
import { QUIZ_STEP_COUNT } from "@/lib/quiz/spending";
import { computeResult } from "@/lib/results/compute";

import { updatedLabel } from "@/components/safe-to-spend/updated-time";

import { HomeView } from "./home-view";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/home", useRouter: () => router }));

// An approved or denied card loads its plan's stars (approved-card.test.tsx and
// denied-card.test.tsx cover them).
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ applicationId: "x", plan: "first_month", completedSteps: [] })));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const cards = listCards();
const NONE = computeResult(undefined, cards);
const ALL_SIX = { under21: true, incomeBand: "under_5k", student: true, standing: "none", recentDenial: false, canDeposit: true };
const ID = "00000000-0000-4000-8000-000000000001";

function app(status: Application["status"], extra: Partial<Application> = {}): Application {
  return { id: ID, cardId: null, cardName: "Student Cash Card", status, creditLimitCents: null, appliedAt: null, statusUpdatedAt: new Date().toISOString(), ...extra };
}

const link = (name: string) => screen.getByRole("link", { name }).getAttribute("href");

describe("HomeView", () => {
  it("offers the quiz when nothing is saved, and to continue it when started", () => {
    const { unmount } = render(<HomeView state={homeState([], NONE, 0)} initial="M" />);
    expect(screen.getByRole("heading", { name: `${QUIZ_STEP_COUNT} questions to a card that fits` })).toBeTruthy();
    // Never "your first card": it may not be the student's first (Mikhaela, Nov 9).
    expect(screen.getByText("Let’s find a card that fits.")).toBeTruthy();
    expect(screen.queryByText(/first card/)).toBeNull();
    expect(link("Start the quiz")).toBe("/quiz");
    unmount();
    render(<HomeView state={homeState([], computeResult({ under21: true }, cards), 1)} initial="M" />);
    expect(link("Continue the quiz")).toBe("/quiz");
  });

  // The quiz reopens on "Question 3 of 7" after two answers: Home says what is left.
  it("counts the questions left once the quiz is started, with a star lit per answer", () => {
    const stars = (container: HTMLElement) => [...container.querySelectorAll("section ol li")].map((li) => li.querySelector("img") !== null);
    const fresh = render(<HomeView state={homeState([], NONE, 0)} initial="M" />);
    expect(stars(fresh.container)).toEqual([true, ...Array(QUIZ_STEP_COUNT - 1).fill(false)]);
    fresh.unmount();
    const resumed = render(<HomeView state={homeState([], computeResult({ under21: true, incomeBand: "under_5k" }, cards), 2)} initial="M" />);
    expect(screen.getByRole("heading", { name: `${QUIZ_STEP_COUNT - 2} more questions to a card that fits` })).toBeTruthy();
    expect(stars(resumed.container)).toEqual([true, true, ...Array(QUIZ_STEP_COUNT - 2).fill(false)]);
  });

  // Audit M4 (Dec 8): a bank that shows a credit card is not invited as if it had none.
  it("before the quiz, says the bank shows a credit card and offers to add it, and the quiz fills in what it can", () => {
    const card = { bankId: "11111111-1111-4111-8111-111111111111", accountId: "crd", name: "Student card", mask: "4242", kind: "card" as const, subtype: "credit card", balanceCents: 0, counted: null };
    const { unmount } = render(<HomeView state={homeState([], NONE, 0)} initial="M" safeToSpend={linked({ accounts: [card] })} />);
    expect(screen.getByText("We found a credit card at your bank.")).toBeTruthy();
    expect(screen.queryByText("Let’s find a card that fits.")).toBeNull();
    expect(screen.getByRole("heading", { name: `${QUIZ_STEP_COUNT} questions to see what else fits` })).toBeTruthy();
    expect(screen.getByText("We fill in what your bank shows. You just check it.")).toBeTruthy();
    expect(link("Start the quiz")).toBe("/quiz");
    expect(link("Add your card")).toBe("/home/add-card");
    expect(screen.queryByText("I already have a card")).toBeNull();
    unmount();
    // No card at the bank: as before.
    render(<HomeView state={homeState([], NONE, 0)} initial="M" safeToSpend={linked()} />);
    expect(screen.getByText("Let’s find a card that fits.")).toBeTruthy();
    expect(link("I already have a card")).toBe("/home/add-card");
  });

  it("shows the match and sends the student to its card page", () => {
    const state = homeState([], computeResult(ALL_SIX, cards), 1);
    if (state.kind !== "matched") throw new Error("expected a match");
    expect(state.result.fit.tier).toBe("likely_fit");
    render(<HomeView state={state} initial="M" />);
    expect(screen.getByText("Likely fit")).toBeTruthy();
    expect(screen.getByText(`${RESULT_HEADLINES.likely_fit}.`)).toBeTruthy();
    expect(link("View card")).toBe(`/cards/${state.result.card.id}?from=home`);
    // The whole match card opens the result (students tapped it in interviews).
    expect(link("See your match")).toBe("/results");
  });

  it("never calls a stretch a sure match: tier label, its first caution and a link to the reasons", () => {
    const state = homeState([], computeResult({ ...ALL_SIX, recentDenial: true }, cards), 1);
    if (state.kind !== "matched") throw new Error("expected a match");
    expect(state.result.fit.tier).toBe("stretch");
    render(<HomeView state={state} initial="M" />);
    expect(screen.getByText("Stretch")).toBeTruthy();
    expect(screen.getByText(`${RESULT_HEADLINES.stretch}.`)).toBeTruthy();
    expect(screen.getByText(state.result.fit.reasons[0])).toBeTruthy();
    expect(link("See why")).toBe("/results");
    expect(screen.queryByText("Likely fit")).toBeNull();
    expect(screen.queryByText(/match is ready/)).toBeNull();
    expect(screen.queryByText(/does not affect your credit score/)).toBeNull();
  });

  it("explains a no-card result and links to the reason", () => {
    render(<HomeView state={homeState([], computeResult({ ...ALL_SIX, incomeBand: "none" }, cards), 1)} initial="M" />);
    expect(screen.getByRole("heading", { name: "No card fits yet" })).toBeTruthy();
    expect(link("See why")).toBe("/results");
  });

  it("asks an applied student what the issuer decided", () => {
    render(<HomeView state={homeState([app("applied", { appliedAt: "2026-11-28T15:00:00.000Z" })], NONE, 1)} initial="M" />);
    const card = screen.getByRole("region", { name: "Student Cash Card" });
    expect(within(card).getByText("Applied Nov 28")).toBeTruthy();
    expect(within(card).getByText("Status")).toBeTruthy();
    expect(within(card).queryByText("Decision")).toBeNull();
    expect(within(card).getByText("Waiting to hear back")).toBeTruthy();
    expect(link("Update my status")).toBe(`/applications/${ID}`);
  });

  it("says what to expect while an applied student waits, in two short lines", () => {
    render(<HomeView state={homeState([app("applied")], NONE, 1)} initial="M" />);
    const lines = within(screen.getByRole("region", { name: "Did you hear back?" })).getAllByRole("listitem");
    expect(lines.map((line) => line.textContent)).toEqual([
      "By law, an issuer has to tell you its decision within 30 days of getting your completed application.",
      "Don’t apply for other cards while you wait. Each application can lower your score a little.",
    ]);
  });

  it("draws the applied and match cards as the approved card is: a violet border, no glow, the issuer's art", () => {
    const applied = { cardId: "discover-it-student-cash-back", appliedAt: "2026-11-28T15:00:00.000Z" };
    const { unmount } = render(<HomeView state={homeState([app("applied", applied)], NONE, 1)} initial="M" />);
    const card = screen.getByRole("region", { name: "Student Cash Card" });
    expect(card.className).toContain("border-violet");
    expect(card.className).not.toContain("shadow-glow");
    expect(card.querySelector("img")?.getAttribute("src")).toContain("discover-it-student-cash-back");
    unmount();
    const state = homeState([], computeResult(ALL_SIX, cards), 1);
    if (state.kind !== "matched") throw new Error("expected a match");
    render(<HomeView state={state} initial="M" />);
    const match = screen.getByRole("region", { name: cardDisplayName(state.result.card) });
    expect(match.className).not.toContain("shadow-glow");
    expect(within(match).getByText("Annual fee")).toBeTruthy();
    expect(within(match).getByText("$0")).toBeTruthy();
    expect(within(match).queryByText("STUDENT")).toBeNull();
  });

  it("says how long since an update when a tracked card has no application date", () => {
    render(<HomeView state={homeState([app("applied")], NONE, 1)} initial="M" />);
    expect(screen.getByText("Application updated today")).toBeTruthy();
  });

  it("makes a catalog card on Home one link to its card page, and leaves a hand-added card to its next step", () => {
    const { unmount } = render(<HomeView state={homeState([app("applied", { cardId: "discover-it-student-cash-back" })], NONE, 1)} initial="M" />);
    expect(link("View card details")).toBe("/cards/discover-it-student-cash-back?from=home");
    unmount();
    render(<HomeView state={homeState([app("rejected")], NONE, 1)} initial="M" />);
    expect(screen.queryByRole("link", { name: "View card details" })).toBeNull();
  });

  it("shows a denied card as one module with its plan (denied-card.test.tsx covers it)", async () => {
    render(<HomeView state={homeState([app("rejected")], NONE, 1)} initial="M" />);
    expect(screen.getByText("NOT APPROVED")).toBeTruthy();
    expect(link("See my plan")).toBe(`/denied/plan?application=${ID}`);
    expect(await screen.findByText("0 of 5 lit")).toBeTruthy();
  });

  it("calls a denied card in the list NOT APPROVED and opens its plan, or its options while it waits on the letter", () => {
    const older = app("rejected", { id: "00000000-0000-4000-8000-000000000002", cardName: "Older Card", statusUpdatedAt: "2026-01-01T00:00:00Z" });
    const { unmount } = render(<HomeView state={homeState([older, app("applied")], NONE, 1)} initial="M" />);
    expect(screen.getByRole("link", { name: /Older Card/ }).textContent).toContain("NOT APPROVED");
    expect(screen.getByRole("link", { name: /Older Card/ }).getAttribute("href")).toBe(
      "/denied/plan?application=00000000-0000-4000-8000-000000000002",
    );
    unmount();
    render(<HomeView state={homeState([older, app("applied")], NONE, 1)} initial="M" waitingOnLetter={[older.id]} />);
    expect(screen.getByRole("link", { name: /Older Card/ }).getAttribute("href")).toBe(
      "/denied?application=00000000-0000-4000-8000-000000000002",
    );
  });

  it("shows an approved card as one module: limit, first month and three steps, without a status pill", async () => {
    render(<HomeView state={homeState([app("approved", { creditLimitCents: 50000 })], NONE, 1)} initial="M" />);
    expect(screen.getByText("$500")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Your first month" })).toBeTruthy();
    // Nothing ticks here: each step opens the screen where it is done.
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("link", { name: /^Turn on autopay/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Set a spend limit/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Choose your reminders/ })).toBeTruthy();
    expect(screen.queryByText("APPROVED")).toBeNull();
    expect(await screen.findByText("0 of 3 lit")).toBeTruthy();
  });

  it("never says Preview on the approval celebration, and still does on a calm Home", async () => {
    const state = homeState([app("approved", { creditLimitCents: 50000 })], NONE, 1);
    const { unmount } = render(<HomeView state={state} initial="M" celebrateId={ID} safeToSpend={null} />);
    expect(screen.getByRole("region", { name: "See what’s safe to spend" })).toBeTruthy();
    expect(screen.queryByText("Preview")).toBeNull();
    await screen.findByText("0 of 3 lit");
    unmount();
    render(<HomeView state={state} initial="M" safeToSpend={null} />);
    expect(screen.getByText("Preview")).toBeTruthy();
    await screen.findByText("0 of 3 lit");
  });

  it("invites a student to a sandbox bank on test banks, and to their own bank with real ones", async () => {
    const state = homeState([app("approved", { creditLimitCents: 50000 })], NONE, 1);
    const { unmount } = render(<HomeView state={state} initial="M" safeToSpend={null} />);
    expect(screen.getByText("A daily number from a sandbox bank. No real bank data.")).toBeTruthy();
    await screen.findByText("0 of 3 lit");
    unmount();
    render(<HomeView state={state} initial="M" safeToSpend={null} bankSandbox={false} />);
    expect(screen.getByText("A daily number from your bank. Read only.")).toBeTruthy();
    expect(screen.queryByText(/sandbox/i)).toBeNull();
    await screen.findByText("0 of 3 lit");
  });

  it("writes a limit with a thousands separator, and cents only when there are some", async () => {
    const { unmount } = render(<HomeView state={homeState([app("approved", { creditLimitCents: 150000 })], NONE, 1)} initial="M" />);
    expect(screen.getByText("$1,500")).toBeTruthy();
    unmount();
    render(<HomeView state={homeState([app("approved", { creditLimitCents: 150050 })], NONE, 1)} initial="M" />);
    expect(screen.getByText("$1,500.50")).toBeTruthy();
    await screen.findByText("0 of 3 lit");
  });

  it("lists other tracked cards below the newest one", () => {
    const older = app("approved", { id: "00000000-0000-4000-8000-000000000002", cardName: "Older Card", statusUpdatedAt: "2026-01-01T00:00:00Z" });
    render(<HomeView state={homeState([older, app("applied")], NONE, 1)} initial="M" />);
    expect(screen.getByRole("heading", { name: "Your other cards" })).toBeTruthy();
    // Each approved card opens its own setup list, as Home's own card does,
    // never the retired first-month plan.
    expect(screen.getByRole("link", { name: /Older Card/ }).getAttribute("href")).toBe(
      "/applications/00000000-0000-4000-8000-000000000002/setup",
    );
  });

  // Ben, Dec 10 (Abhi's walk): a second approved card keeps its full module,
  // stars and all, never a one-line row; each shrinks on its own once its
  // three steps are done. An applied card stays a row.
  it("gives every approved card its full module; applied cards stay rows under Your other cards", async () => {
    const second = app("approved", { id: "00000000-0000-4000-8000-000000000002", cardName: "Older Card", statusUpdatedAt: "2026-01-01T00:00:00Z", creditLimitCents: 30_000 });
    const applied = app("applied", { id: "00000000-0000-4000-8000-000000000003", cardName: "Applied Card", statusUpdatedAt: "2025-12-01T00:00:00Z" });
    const detail = { denialReason: null, denialReasonNote: null, autopayStatus: "on", autopayPaymentType: null, statementClosingDay: 12, paymentDueDay: 5, spendLimitCents: null };
    render(
      <HomeView
        state={homeState([app("approved", { creditLimitCents: 50_000 }), second, applied], NONE, 1)}
        initial="M"
        otherDetails={{ [second.id]: detail as never }}
      />,
    );
    const olderModule = screen.getByRole("region", { name: "Older Card" });
    expect(olderModule.textContent).toContain("Your first month");
    expect(olderModule.textContent).toContain("$300");
    expect(screen.getByRole("region", { name: "Student Cash Card" }).textContent).toContain("Your first month");
    // Only the applied card is a row.
    expect(screen.getByRole("heading", { name: "Your other cards" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /Applied Card/ })).toHaveLength(1);
    expect(screen.queryByRole("link", { name: /^Older Card\s*APPROVED/ })).toBeNull();
    await screen.findAllByText("0 of 3 lit");
  });

  it("opens a catalog card in the list on its setup list too, never /plan", () => {
    const older = app("approved", {
      id: "00000000-0000-4000-8000-000000000002",
      cardId: "chase-freedom-rise",
      cardName: "Chase Freedom Rise",
      statusUpdatedAt: "2026-01-01T00:00:00Z",
    });
    render(<HomeView state={homeState([older, app("approved", { creditLimitCents: 50000 })], NONE, 1)} initial="M" />);
    const href = screen.getByRole("link", { name: /Chase Freedom Rise/ }).getAttribute("href");
    expect(href).toBe("/applications/00000000-0000-4000-8000-000000000002/setup");
    expect(document.querySelector('a[href^="/plan"]')).toBeNull();
  });

  // Profile is a tab, so the avatar that also opened it is gone (Katie and Ben,
  // Dec 2); the archived three-tab bar has no Profile tab and keeps it.
  it("opens Your account from the bar's Profile tab only, with the bell alone in the header", () => {
    render(<HomeView state={homeState([], NONE, 0)} initial="M" />);
    const banner = screen.getByRole("banner");
    const header = within(banner);
    const bar = within(screen.getByRole("navigation", { name: "Main" }));
    expect(header.getByRole("link", { name: "Updates" }).getAttribute("href")).toBe("/updates");
    if (UI_VERSION.nav === "five-tab") {
      expect(header.queryByRole("link", { name: "Profile" })).toBeNull();
      expect(banner.querySelector("img")).toBeNull();
      expect(banner.className).toContain("justify-end");
      expect(bar.getByRole("link", { name: "Profile" }).getAttribute("href")).toBe("/settings");
    } else {
      expect(header.getByRole("link", { name: "Profile" }).getAttribute("href")).toBe("/settings");
    }
    expect(bar.getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBe("page");
  });

  // D1 (709:1470): the designers' hero, with when the bank was last read.
  it("shows safe to spend as D1 draws it: the number, the next 30 days, when the bank was read, and one link to Your money", async () => {
    const readAt = new Date();
    readAt.setHours(15, 10, 0, 0);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(readAt.getTime() + 20 * 60_000));
    try {
      render(<HomeView state={homeState([], NONE, 0)} initial="M" safeToSpend={linked({ refreshedAt: readAt.toISOString() })} />);
      const hero = screen.getByRole("region", { name: "Safe to spend" });
      expect(hero.textContent).toContain("Safe to spend today:");
      expect(hero.textContent).toContain("$35 a day");
      expect(hero.textContent).toContain("For the next 30 days");
      expect(hero.textContent).toMatch(/Updated 3:10\sPM/);
      expect(within(hero).getAllByRole("link").map((a) => [a.getAttribute("aria-label"), a.getAttribute("href")])).toEqual([["Your money", "/safe-to-spend"]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says the day, not just a time, when the bank was last read on an earlier day", () => {
    const now = new Date(2026, 10, 19, 9, 0);
    expect(updatedLabel(new Date(2026, 10, 19, 8, 5).toISOString(), now)).toMatch(/^Updated 8:05\sAM$/);
    expect(updatedLabel(new Date(2026, 10, 17, 15, 10).toISOString(), now)).toBe("Updated Nov 17");
  });

  it("shows what to do, not the number, when the bank link is broken", () => {
    render(<HomeView state={homeState([], NONE, 0)} initial="M" safeToSpend={linked({ status: "reconnect_needed" })} />);
    const hero = screen.getByRole("region", { name: "Safe to spend" });
    expect(hero.textContent).toContain("Your bank needs you to sign in again.");
    expect(hero.textContent).not.toContain("$35");
    expect(within(hero).getByRole("link", { name: "Reconnect your bank" }).getAttribute("href")).toBe("/settings/accounts");
    expect(within(hero).queryByRole("link", { name: "Your money" })).toBeNull();
  });

  it("lists Coming up under the card module, each row a link, and leaves it out when nothing is ahead", () => {
    const rows = comingUpRows({
      today: "2026-11-09",
      cards: [{ applicationId: ID, name: "Discover", creditLimitCents: 50000, statementClosingDay: 13, paymentDueDay: 6, autopayStatus: "off" }],
      bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 65000, dueDay: 15 }],
    });
    const { container, unmount } = render(
      <HomeView state={homeState([app("approved", { creditLimitCents: 50000 })], NONE, 1)} initial="M" comingUp={rows} />,
    );
    const list = screen.getByRole("list", { name: "Coming up" });
    expect(within(list).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Nov 13  Statement closesDiscover · pay down to $150", `/applications/${ID}/reminders`],
      ["Nov 15  Rent, $650You cover it", "/safe-to-spend"],
      ["Dec 6  Payment dueAutopay is off. Set it up", `/applications/${ID}/setup/autopay`],
    ]);
    // After the approved card's module.
    const headings = [...container.querySelectorAll("h1, h2")].map((h) => h.textContent);
    expect(headings.indexOf("Coming up")).toBeGreaterThan(headings.indexOf("Student Cash Card"));
    unmount();
    render(<HomeView state={homeState([], NONE, 0)} initial="M" comingUp={[]} />);
    expect(screen.queryByRole("heading", { name: "Coming up" })).toBeNull();
  });

  // D1 (709:1465): with a number on the card, Coming up sits right under it,
  // above the card module; with no number it stays under the card.
  it("puts Coming up right under the safe to spend number, and back under the card when there is no number", () => {
    const rows = comingUpRows({
      today: "2026-11-09",
      cards: [{ applicationId: ID, name: "Discover", creditLimitCents: 50000, statementClosingDay: 13, paymentDueDay: 6, autopayStatus: "off" }],
      bills: [{ bill: "rent", coveredBy: "me", monthlyCents: 65000, dueDay: 15 }],
    });
    const order = (container: HTMLElement) =>
      [...container.querySelectorAll("main > *")].map((el) =>
        el.getAttribute("aria-label") === "Safe to spend" ? "number" : el.querySelector("#coming-up") ? "coming up" : el.textContent?.includes("Student Cash Card") ? "card" : null,
      ).filter(Boolean);
    const approved = homeState([app("approved", { creditLimitCents: 50000 })], NONE, 1);
    const shown = render(<HomeView state={approved} initial="M" safeToSpend={linked()} comingUp={rows} />);
    expect(order(shown.container)).toEqual(["number", "coming up", "card"]);
    expect(within(screen.getByRole("list", { name: "Coming up" })).getAllByRole("link")).toHaveLength(3);
    shown.unmount();
    for (const safeToSpend of [linked({ status: "reconnect_needed" }), linked({ answered: false }), undefined]) {
      const { container, unmount } = render(<HomeView state={approved} initial="M" safeToSpend={safeToSpend} comingUp={rows} />);
      const seen = order(container);
      expect(seen.indexOf("coming up")).toBeGreaterThan(seen.indexOf("card"));
      expect(screen.getAllByRole("heading", { name: "Coming up" })).toHaveLength(1);
      unmount();
    }
  });
});

function linked(extra: Partial<SafeToSpend> = {}): SafeToSpend {
  return {
    institutionName: "Bank",
    status: "active",
    linkedAt: "2026-11-01T12:00:00.000Z",
    refreshedAt: null,
    answered: true,
    banks: [{ id: "11111111-1111-4111-8111-111111111111", institutionName: "Bank", status: "active", linkedAt: "2026-11-01T12:00:00.000Z", refreshedAt: null, bankUpdateAt: null }],
    accounts: [],
    bills: [],
    setAsideCents: 0,
    cashCents: 105000,
    cardCents: 0,
    billsCents: 0,
    leftCents: 105000,
    days: 30,
    dailyCents: 3500,
    ...extra,
  };
}
