// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Application } from "@/lib/api/application";
import { listCards } from "@/lib/cards/catalog";
import { homeState } from "@/lib/home/state";
import { computeResult } from "@/lib/results/compute";

import { CONFETTI_MS } from "./approved-card";
import { HomeView } from "./home-view";

const replace = vi.fn();
// One router for every render, as in the app (useLoaded reloads when it changes).
const router = { push: vi.fn(), replace, refresh: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/home", useRouter: () => router }));

const ID = "00000000-0000-4000-8000-000000000001";
const approved: Application = {
  id: ID,
  cardId: "discover-it-student-cash-back",
  cardName: "Discover it Student Cash Back",
  status: "approved",
  creditLimitCents: 50000,
  appliedAt: null,
  statusUpdatedAt: new Date().toISOString(),
};
const state = homeState([approved], computeResult(undefined, listCards()), 0);
const NO_DETAIL = { denialReason: null, denialReasonNote: null, autopayStatus: "unknown", autopayPaymentType: null, statementClosingDay: null, paymentDueDay: null, spendLimitCents: null } as const;
// The card's reminder days are saved, so a done payment_reminder step lights its star.
const DAYS_SAVED = { ...NO_DETAIL, statementClosingDay: 14, paymentDueDay: 9 };

const PLAN_URL = `/api/v1/applications/${ID}/plans/first_month`;
const plan = (...steps: string[]) => ({
  applicationId: ID,
  plan: "first_month",
  completedSteps: steps.map((step) => ({ step, completedAt: "2026-10-22T00:00:00Z" })),
});

function server(replies: { status: number; body: unknown }[]) {
  const fetchFn = vi.fn<typeof fetch>(async () => {
    const reply = replies.shift();
    if (!reply) throw new Error("unexpected request");
    return reply.status === 204 ? new Response(null, { status: 204 }) : Response.json(reply.body, { status: reply.status });
  });
  vi.stubGlobal("fetch", fetchFn);
  return fetchFn;
}

function stubMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query.includes("reduce") }));
  const vibrate = vi.fn(() => true);
  Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
  return vibrate;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  replace.mockClear();
  Reflect.deleteProperty(navigator, "vibrate");
  window.history.replaceState(null, "", "/");
});

describe("Home approved card", () => {
  it("celebrates once on the arrival from Mark result, then drops the flag", async () => {
    vi.useFakeTimers({ now: new Date(2026, 9, 22, 14, 0), toFake: ["Date"] });
    server([{ status: 200, body: plan() }, { status: 200, body: plan() }]);
    const vibrate = stubMotion(false);
    window.history.replaceState(null, "", `/home?celebrate=${ID}`);
    const { unmount } = render(<HomeView state={state} initial="M" celebrateId={ID} />);
    expect(screen.getByRole("heading", { level: 1, name: "You’re approved!" })).toBeTruthy();
    expect(screen.getByText("Thursday, October 22")).toBeTruthy();
    expect(screen.getByText("Approved Oct 22")).toBeTruthy();
    expect(screen.getByTestId("confetti").children).toHaveLength(36);
    await screen.findByText("0 of 3 lit");
    expect(vibrate).toHaveBeenCalledExactlyOnceWith(40);
    // A reload reads the address without the flag.
    expect(window.location.search).toBe("");
    unmount();

    render(<HomeView state={state} initial="M" celebrateId={null} />);
    expect(screen.queryByTestId("confetti")).toBeNull();
    expect(screen.queryByText("You’re approved!")).toBeNull();
    expect(screen.queryByText(/^Approved /)).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Good afternoon" })).toBeTruthy();
    expect(screen.getByText("$500")).toBeTruthy();
    await screen.findByText("0 of 3 lit");
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it("lets the star confetti fall once, then removes it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    server([{ status: 200, body: plan() }]);
    stubMotion(false);
    render(<HomeView state={state} initial="M" celebrateId={ID} />);
    expect(screen.getByTestId("confetti")).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(CONFETTI_MS + 200);
    });
    expect(screen.queryByTestId("confetti")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "You’re approved!" })).toBeTruthy();
    vi.useRealTimers();
  });

  it("ignores a flag for another card, and keeps still for reduced motion", async () => {
    server([{ status: 200, body: plan() }, { status: 200, body: plan() }]);
    const vibrate = stubMotion(true);
    const { unmount } = render(<HomeView state={state} initial="M" celebrateId="00000000-0000-4000-8000-000000000009" />);
    expect(screen.queryByTestId("confetti")).toBeNull();
    await screen.findByText("0 of 3 lit");
    unmount();
    render(<HomeView state={state} initial="M" celebrateId={ID} />);
    await screen.findByText("0 of 3 lit");
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("shows the card's own art, and a plain card for one added by hand", async () => {
    server([{ status: 200, body: plan() }]);
    const { unmount } = render(<HomeView state={state} initial="M" detail={NO_DETAIL} />);
    const card = await screen.findByRole("region", { name: "Discover it Student Cash Back" });
    expect(decodeURIComponent(card.querySelector("img")?.getAttribute("src") ?? "")).toContain("/cards/discover-it-student-cash-back.png");
    expect(card.querySelector('[data-testid="card-art-fallback"]')).toBeNull();
    unmount();
    server([{ status: 200, body: plan() }]);
    const added = homeState([{ ...approved, cardId: null, cardName: "Student Cash Card" }], computeResult(undefined, listCards()), 0);
    render(<HomeView state={added} initial="M" detail={NO_DETAIL} />);
    const plain = await screen.findByRole("region", { name: "Student Cash Card" });
    expect(plain.querySelector('[data-testid="card-art-fallback"]')).not.toBeNull();
  });

  it("loads the saved stars, and the spend limit row opens its screens instead of ticking (US-04)", async () => {
    const fetchFn = server([{ status: 200, body: plan("payment_reminder") }, { status: 200, body: plan() }]);
    const { unmount } = render(<HomeView state={state} initial="M" detail={DAYS_SAVED} />);
    expect(await screen.findByText("1 of 3 lit")).toBeTruthy();
    expect(fetchFn.mock.calls[0][0]).toBe(PLAN_URL);
    expect(screen.queryByRole("checkbox")).toBeNull();
    // A credit limit is saved, so it opens the suggestion (S2), and Back returns Home.
    const row = screen.getByRole("link", { name: /^Set a spend limit/ });
    expect(row.getAttribute("href")).toBe(`/applications/${ID}/setup/spend-limit/suggestion?from=home`);
    expect(row.textContent).not.toContain("done");
    fireEvent.click(row);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    unmount();

    render(<HomeView state={state} initial="M" detail={{ ...NO_DETAIL, spendLimitCents: 15000 }} />);
    await screen.findByText("1 of 3 lit");
    expect(screen.getByRole("link", { name: /^Set a spend limit\s*, done/ })).toBeTruthy();
  });

  it("lights the spend limit star from the saved limit, never from the step alone", async () => {
    // A lower credit limit cleared the spend limit: a leftover step does not light it.
    server([{ status: 200, body: plan("spend_limit") }]);
    render(<HomeView state={state} initial="M" detail={NO_DETAIL} />);
    expect(await screen.findByText("0 of 3 lit")).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Set a spend limit/ }).textContent).not.toContain("done");
  });

  it("opens the credit limit question (S1) from the spend limit row when no limit is saved", async () => {
    server([{ status: 200, body: plan() }]);
    const noLimit = homeState([{ ...approved, creditLimitCents: null }], computeResult(undefined, listCards()), 0);
    render(<HomeView state={noLimit} initial="M" />);
    await screen.findByText("0 of 3 lit");
    expect(screen.getByRole("link", { name: /^Set a spend limit/ }).getAttribute("href")).toBe(
      `/applications/${ID}/setup/spend-limit?from=home`,
    );
  });

  it("opens the reminder screen from the payment reminder row instead of ticking it, lit or not", async () => {
    const fetchFn = server([{ status: 200, body: plan() }, { status: 200, body: plan("payment_reminder") }]);
    const { unmount } = render(<HomeView state={state} initial="M" />);
    await screen.findByText("0 of 3 lit");
    expect(screen.queryByRole("checkbox", { name: /Choose your reminders/ })).toBeNull();
    const row = screen.getByRole("link", { name: /^Choose your reminders/ });
    expect(row.getAttribute("href")).toBe(`/applications/${ID}/reminders`);
    expect(row.textContent).not.toContain("done");
    fireEvent.click(row);
    // Nothing is saved from Home: the reminder screen lights the star when it saves.
    expect(fetchFn).toHaveBeenCalledTimes(1);
    unmount();

    render(<HomeView state={state} initial="M" detail={DAYS_SAVED} />);
    await screen.findByText("1 of 3 lit");
    const lit = screen.getByRole("link", { name: /^Choose your reminders\s*, done/ });
    expect(lit.getAttribute("href")).toBe(`/applications/${ID}/reminders`);
  });

  it("once the three stars are lit, shows the card as set up: limit, spend limit and next statement, no first month", async () => {
    const fetchFn = server([{ status: 200, body: plan("payment_reminder") }]);
    render(
      <HomeView
        state={state}
        initial="M"
        today="2026-11-25"
        detail={{ ...DAYS_SAVED, autopayStatus: "on", autopayPaymentType: "statement_balance", spendLimitCents: 10000 }}
      />,
    );
    // Known from the server already, so it opens set up, without the star list first.
    expect(screen.getByText("Set up")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Your first month" })).toBeNull();
    await waitFor(() => expect(fetchFn).toHaveBeenCalledOnce());
    expect(screen.queryByRole("heading", { name: "Your first month" })).toBeNull();
    expect(screen.queryByText(/stars lit/)).toBeNull();
    expect(screen.getByText("$500")).toBeTruthy();
    expect(screen.getByText("Spend limit").nextElementSibling?.textContent).toBe("$100 a month");
    // Closing day 14, today Nov 25: the next one is Dec 14.
    expect(screen.getByText("Next statement").nextElementSibling?.textContent).toBe("Dec 14");
    expect(screen.getByRole("link", { name: "Set up your card" }).getAttribute("href")).toBe(`/applications/${ID}/setup`);
  });

  it("goes back to the star list when the saved step says one is not done after all", async () => {
    server([{ status: 200, body: plan() }]);
    render(<HomeView state={state} initial="M" detail={{ ...DAYS_SAVED, autopayStatus: "on", spendLimitCents: 10000 }} />);
    expect(await screen.findByText("2 of 3 lit")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Your first month" })).toBeTruthy();
  });

  it("reopens a saved spend limit of the student's own on it, not on the suggestion", async () => {
    server([{ status: 200, body: plan() }]);
    render(<HomeView state={homeState([{ ...approved, creditLimitCents: 100000 }], computeResult(undefined, listCards()), 0)} initial="M" detail={{ ...NO_DETAIL, spendLimitCents: 10000 }} />);
    await screen.findByText("1 of 3 lit");
    expect(screen.getByRole("link", { name: /^Set a spend limit/ }).getAttribute("href")).toBe(
      `/applications/${ID}/setup/spend-limit/pick?from=home`,
    );
  });

  it("opens the card setup list from the autopay row instead of ticking it (US-10)", async () => {
    const fetchFn = server([{ status: 200, body: plan() }]);
    render(<HomeView state={state} initial="M" />);
    await screen.findByText("0 of 3 lit");
    expect(screen.queryByRole("checkbox", { name: /Turn on autopay/ })).toBeNull();
    const row = screen.getByRole("link", { name: /^Turn on autopay/ });
    expect(row.getAttribute("href")).toBe(`/applications/${ID}/setup`);
    fireEvent.click(row);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("leaves the reminder star out when the step is done but no days are saved", async () => {
    server([{ status: 200, body: plan("payment_reminder") }]);
    render(<HomeView state={state} initial="M" detail={NO_DETAIL} />);
    expect(await screen.findByText("0 of 3 lit")).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Choose your reminders/ }).textContent).not.toContain("done");
  });

  it("leaves the reminder star out while the due-date email or every email is off, from any card", async () => {
    server([{ status: 200, body: plan("payment_reminder") }, { status: 200, body: plan("payment_reminder") }, { status: 200, body: plan("payment_reminder") }]);
    const { unmount } = render(<HomeView state={state} initial="M" detail={DAYS_SAVED} reminderSettings={{ paymentDue: false, statementClosing: true, emailsOn: true }} />);
    expect(await screen.findByText("0 of 3 lit")).toBeTruthy();
    unmount();
    const second = render(<HomeView state={state} initial="M" detail={DAYS_SAVED} reminderSettings={{ paymentDue: true, statementClosing: true, emailsOn: false }} />);
    expect(await screen.findByText("0 of 3 lit")).toBeTruthy();
    second.unmount();
    // back on: the saved step lights it again
    render(<HomeView state={state} initial="M" detail={DAYS_SAVED} reminderSettings={{ paymentDue: true, statementClosing: true, emailsOn: true }} />);
    expect(await screen.findByText("1 of 3 lit")).toBeTruthy();
  });

  it("with autopay on, lights the reminder star from the statement email, not the due-date email it never sends", async () => {
    server([{ status: 200, body: plan("payment_reminder") }, { status: 200, body: plan("payment_reminder") }]);
    const autopay = { ...DAYS_SAVED, autopayStatus: "on" as const };
    const { unmount } = render(
      <HomeView state={state} initial="M" detail={autopay} reminderSettings={{ paymentDue: false, statementClosing: true, emailsOn: true }} />,
    );
    // Autopay and the reminder.
    expect(await screen.findByText("2 of 3 lit")).toBeTruthy();
    unmount();
    render(<HomeView state={state} initial="M" detail={autopay} reminderSettings={{ paymentDue: true, statementClosing: false, emailsOn: true }} />);
    expect(await screen.findByText("1 of 3 lit")).toBeTruthy();
  });

  it("counts a visit from a reminder email once, and drops the mark from the address", async () => {
    server([{ status: 200, body: plan() }]);
    window.history.replaceState(null, "", "/home?reminder=payment_due");
    render(<HomeView state={state} initial="M" fromReminder="payment_due" />);
    await screen.findByText("0 of 3 lit");
    expect(window.location.search).toBe("");
  });

  it("lights the autopay star when the card's autopay is on, and only then", async () => {
    server([{ status: 200, body: plan() }, { status: 200, body: plan() }]);
    const autopay = () => screen.getByRole("link", { name: /^Turn on autopay/ });
    const { unmount } = render(<HomeView state={state} initial="M" detail={{ ...NO_DETAIL, autopayStatus: "on" }} />);
    // On from the first paint, before the plan steps load.
    expect(autopay().textContent).toContain("done");
    expect(await screen.findByText("1 of 3 lit")).toBeTruthy();
    unmount();
    render(<HomeView state={state} initial="M" detail={{ ...NO_DETAIL, autopayStatus: "unknown" }} />);
    expect(await screen.findByText("0 of 3 lit")).toBeTruthy();
    expect(autopay().textContent).not.toContain("done");
  });

  it("words the autopay row from the saved payment type", async () => {
    server([{ status: 200, body: plan() }, { status: 200, body: plan() }]);
    const autopay = () => screen.getByRole("link", { name: /^Turn on autopay/ });
    const { unmount } = render(<HomeView state={state} initial="M" detail={{ ...NO_DETAIL, autopayStatus: "on", autopayPaymentType: "minimum" }} />);
    await screen.findByText("1 of 3 lit");
    expect(autopay().textContent).toContain("Minimum only, every month");
    unmount();
    render(<HomeView state={state} initial="M" detail={NO_DETAIL} />);
    await screen.findByText("0 of 3 lit");
    expect(autopay().textContent).toContain("Every month");
    expect(autopay().textContent).not.toContain("Statement balance");
  });

  it("keeps the dev gallery's sample stars on the page, with no requests", () => {
    const fetchFn = server([]);
    render(<HomeView state={state} initial="M" sampleStars={2} />);
    expect(screen.getByText("2 of 3 lit")).toBeTruthy();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("shows a failed load with a retry", async () => {
    server([
      { status: 503, body: { error: { code: "service_unavailable", message: "Try again in a moment." } } },
      { status: 200, body: plan("payment_reminder") },
    ]);
    render(<HomeView state={state} initial="M" detail={DAYS_SAVED} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Try again in a moment.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("1 of 3 lit")).toBeTruthy();
  });

  it("sends a student whose session ended to sign in", async () => {
    server([{ status: 401, body: { error: { code: "unauthorized", message: "Sign in to continue." } } }]);
    render(<HomeView state={state} initial="M" />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in?next=%2Fhome"));
  });

  it("edits the limit in place and saves only the limit", async () => {
    const fetchFn = server([{ status: 200, body: plan() }, { status: 200, body: { ...approved, creditLimitCents: 125000 } }]);
    render(<HomeView state={state} initial="M" />);
    await screen.findByText("0 of 3 lit");
    fireEvent.click(screen.getByRole("button", { name: "Edit credit limit" }));
    const field = screen.getByLabelText("Credit limit") as HTMLInputElement;
    expect(field.value).toBe("500");
    // A bad amount is refused without a request.
    fireEvent.change(field, { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Enter the limit in dollars, like 500 or 1,500.")).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    fireEvent.change(field, { target: { value: "$1,250" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("$1,250");
    const [url, init] = fetchFn.mock.calls[1];
    expect(String(url)).toContain(`/api/v1/applications/${ID}`);
    expect(init?.method?.toUpperCase()).toBe("PATCH");
    expect(JSON.parse(String(init?.body))).toEqual({ creditLimitCents: 125000 });
  });

  // CI, Nov 26: Edit tapped before the saved stars arrived closed again when
  // they did, taking the typed limit with it.
  it("keeps the limit being edited open when the saved stars arrive after Edit", async () => {
    let answer: (response: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(() => new Promise<Response>((resolve) => (answer = resolve))),
    );
    render(<HomeView state={state} initial="M" detail={DAYS_SAVED} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit credit limit" }));
    fireEvent.change(screen.getByLabelText("Credit limit"), { target: { value: "750" } });
    await act(async () => answer(Response.json(plan("payment_reminder"))));
    await screen.findByText("1 of 3 lit");
    const field = screen.getByLabelText("Credit limit") as HTMLInputElement;
    expect(field.value).toBe("750");
    expect(document.activeElement).toBe(field);
  });

  it("offers to add a limit when none is saved, and Cancel leaves it", async () => {
    server([{ status: 200, body: plan() }]);
    const noLimit = homeState([{ ...approved, creditLimitCents: null }], computeResult(undefined, listCards()), 0);
    render(<HomeView state={noLimit} initial="M" />);
    await screen.findByText("0 of 3 lit");
    expect(screen.getByText("Not added")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add credit limit" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Not added")).toBeTruthy();
  });

  it("opens card setup (I1) from its title row, and keeps Edit on the limit (Flow C 477:1514)", async () => {
    server([{ status: 200, body: plan() }]);
    const { unmount } = render(<HomeView state={state} initial="M" />);
    await screen.findByText("0 of 3 lit");
    const row = screen.getByRole("link", { name: "Set up your card" });
    expect(row.getAttribute("href")).toBe(`/applications/${ID}/setup`);
    expect(row.textContent).toContain(approved.cardName);
    expect(row.textContent).toContain("Approved");
    expect(row.querySelector("svg")).toBeTruthy();
    expect(row.contains(screen.getByRole("button", { name: "Edit credit limit" }))).toBe(false);
    expect(screen.queryByRole("link", { name: `${approved.cardName} details` })).toBeNull();
    unmount();

    // A card added from outside the catalog gets the same way in.
    server([{ status: 200, body: plan() }]);
    const outside = homeState([{ ...approved, cardId: null, cardName: "Student Cash Card" }], computeResult(undefined, listCards()), 0);
    render(<HomeView state={outside} initial="M" />);
    await screen.findByText("0 of 3 lit");
    expect(screen.getByRole("link", { name: "Set up your card" }).getAttribute("href")).toBe(`/applications/${ID}/setup`);
  });
});
