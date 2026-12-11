// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PaymentReminderSetup } from "./payment-reminder-setup";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/applications/x/reminders",
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
}));

const ID = "00000000-0000-4000-8000-000000000001";
const ON = { paymentDue: true, statementClosing: true };

type Reply = { status: number; body?: unknown };

function server(...replies: Reply[]) {
  const fetchFn = vi.fn<typeof fetch>(async () => {
    const reply = replies.shift() ?? { status: 200, body: {} };
    return Response.json(reply.body ?? {}, { status: reply.status });
  });
  vi.stubGlobal("fetch", fetchFn);
  return fetchFn;
}

const sent = (fetchFn: ReturnType<typeof server>) =>
  fetchFn.mock.calls.map(([url, init]) => [init?.method, url, init?.body === undefined ? undefined : JSON.parse(String(init.body))]);

function renderSetup(
  days: { closing: number | null; due: number | null } = { closing: null, due: null },
  more: Partial<Parameters<typeof PaymentReminderSetup>[0]> = {},
) {
  render(
    <PaymentReminderSetup
      applicationId={ID}
      statementClosingDay={days.closing}
      paymentDueDay={days.due}
      savedChoices={ON}
      email="student@bu.edu"
      {...more}
    />,
  );
}

const closingField = () => screen.getByLabelText("Statement closes on day") as HTMLInputElement;
const dueField = () => screen.getByLabelText("Payment due on day") as HTMLInputElement;
const saveButton = () => screen.getByRole("button", { name: "Save reminders" });

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockClear();
  replace.mockClear();
});

describe("PaymentReminderSetup", () => {
  it("says the settings cover every card, and names the first-statement email only for a card that gets it", () => {
    renderSetup();
    expect(screen.getByText("Applies to all your cards.")).toBeTruthy();
    expect(screen.queryByText(/autopay check/)).toBeNull();
    cleanup();
    renderSetup(undefined, { firstStatementEmail: true });
    expect(
      screen.getByText("We’ll email you before your statement closes and before your bill is due, plus one autopay check after your first statement."),
    ).toBeTruthy();
  });

  it("with autopay on, neither promises nor offers the due-date email, and saves without touching it", async () => {
    const fetchFn = server({ status: 200 }, { status: 200 });
    renderSetup({ closing: 14, due: 9 }, { autopayOn: true });
    expect(screen.getByText("We’ll email you before your statement closes.")).toBeTruthy();
    expect(screen.queryByText(/before your bill is due/)).toBeNull();
    expect(screen.queryByRole("switch", { name: "3 days before the due date" })).toBeNull();
    expect(screen.getByText("Autopay is on, so no due-date email for this card.")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "3 days before the statement closes" })).toBeTruthy();
    fireEvent.click(saveButton());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    // The due-date setting covers other cards, so it is never sent from here.
    expect(sent(fetchFn).map(([method, url]) => `${method} ${url}`)).toEqual([
      `PATCH /api/v1/applications/${ID}`,
      `PUT /api/v1/applications/${ID}/plans/first_month/steps/payment_reminder`,
    ]);
  });

  it("goes back, and after saving returns, to the card's page when opened from it", async () => {
    const fetchFn = server({ status: 200 }, { status: 201, body: {} });
    renderSetup({ closing: 14, due: 9 }, { back: { href: "/cards/discover-it-student-cash-back", label: "Card details" }, doneHref: "/cards/discover-it-student-cash-back" });
    expect(screen.getByRole("link", { name: "Back to Card details" }).getAttribute("href")).toBe("/cards/discover-it-student-cash-back");
    fireEvent.click(saveButton());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/cards/discover-it-student-cash-back"));
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("starts from the saved days and choices", () => {
    renderSetup({ closing: 14, due: 9 });
    expect(closingField().value).toBe("14");
    expect(dueField().value).toBe("9");
    expect(screen.getByRole("switch", { name: "3 days before the due date" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Email to student@bu.edu")).toBeTruthy();
  });

  it("asks for a day from 1 to 31 and sends nothing until both are valid", () => {
    const fetchFn = server();
    renderSetup();
    fireEvent.change(closingField(), { target: { value: "32" } });
    fireEvent.change(dueField(), { target: { value: "0" } });
    fireEvent.click(saveButton());
    expect(screen.getAllByText("Enter a day from 1 to 31.")).toHaveLength(2);
    fireEvent.change(closingField(), { target: { value: "31" } });
    fireEvent.click(saveButton());
    expect(screen.getAllByText("Enter a day from 1 to 31.")).toHaveLength(1);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("saves the days, the changed toggle and the star in order, asks for the confirmation, then goes Home", async () => {
    const fetchFn = server({ status: 200 }, { status: 200 }, { status: 200 }, { status: 200, body: { confirmation: "skipped" } });
    renderSetup();
    fireEvent.change(closingField(), { target: { value: "14" } });
    fireEvent.change(dueField(), { target: { value: "9" } });
    fireEvent.click(screen.getByRole("switch", { name: "3 days before the statement closes" }));
    fireEvent.click(saveButton());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    expect(sent(fetchFn)).toEqual([
      ["PATCH", `/api/v1/applications/${ID}`, { statementClosingDay: 14, paymentDueDay: 9 }],
      ["PATCH", "/api/v1/me/reminder-settings", { statementClosing: false }],
      ["PUT", `/api/v1/applications/${ID}/plans/first_month/steps/payment_reminder`, undefined],
      // New days: the confirmation email is asked for last.
      ["POST", `/api/v1/applications/${ID}/reminder-confirmation`, undefined],
    ]);
    // Skipped, so the screen never claims an email.
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("says the confirmation was emailed when it was, then goes Home", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      server({ status: 200 }, { status: 200 }, { status: 200, body: { confirmation: "sent" } });
      renderSetup();
      fireEvent.change(closingField(), { target: { value: "12" } });
      fireEvent.change(dueField(), { target: { value: "7" } });
      fireEvent.click(saveButton());
      await waitFor(() => expect(screen.getByRole("status").textContent).toBe("We emailed you a confirmation."));
      expect(replace).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1500);
      await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for no confirmation when the days are the ones already saved", async () => {
    const fetchFn = server({ status: 200 }, { status: 200 });
    renderSetup({ closing: 14, due: 9 });
    fireEvent.click(saveButton());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    expect(sent(fetchFn).map(([method, url]) => `${method} ${url}`)).not.toContain(
      `POST /api/v1/applications/${ID}/reminder-confirmation`,
    );
  });

  it("stays with a clear message when the choices fail, never lights the star, and retries", async () => {
    const fetchFn = server(
      { status: 200 },
      { status: 503, body: { error: { code: "data_unavailable", message: "Your data is temporarily unavailable. Please try again." } } },
    );
    renderSetup({ closing: 14, due: 9 });
    fireEvent.click(screen.getByRole("switch", { name: "3 days before the due date" }));
    fireEvent.click(saveButton());
    expect((await screen.findByRole("alert")).textContent).toContain("Your dates are saved, but your reminder choices are not.");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(sent(fetchFn).some(([method]) => method === "PUT")).toBe(false);
    expect(replace).not.toHaveBeenCalled();

    // Try again: the unsaved choice is sent again, then the star.
    fireEvent.click(saveButton());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    expect(sent(fetchFn).slice(2).map(([method, url, body]) => [method, url, body])).toEqual([
      ["PATCH", `/api/v1/applications/${ID}`, { statementClosingDay: 14, paymentDueDay: 9 }],
      ["PATCH", "/api/v1/me/reminder-settings", { paymentDue: false }],
      // The due-date reminder is off, so the star is put out, not lit.
      ["DELETE", `/api/v1/applications/${ID}/plans/first_month/steps/payment_reminder`, undefined],
    ]);
  });

  it("shows the API's reason for a card that is not approved", async () => {
    server({ status: 400, body: { error: { code: "invalid_request", message: "Closing and due days are for an approved card." } } });
    renderSetup({ closing: 14, due: 9 });
    fireEvent.click(saveButton());
    expect((await screen.findByRole("alert")).textContent).toBe("Closing and due days are for an approved card.");
    expect(replace).not.toHaveBeenCalled();
  });

  it("sends a signed-out student to sign-in and back to this screen", async () => {
    server({ status: 401, body: { error: { code: "unauthorized", message: "Sign in to continue." } } });
    renderSetup({ closing: 14, due: 9 });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(`/sign-in?next=${encodeURIComponent(`/applications/${ID}/reminders`)}`),
    );
    expect(replace).not.toHaveBeenCalledWith("/home");
  });

  it("says where to find the days, and offers a way on without them before any are saved", () => {
    renderSetup(undefined, { doneHref: "/applications/x/setup" });
    expect(closingField().getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText("Find both days in your card’s app or on a statement.")).toBeTruthy();
    const skip = screen.getByRole("link", { name: "I don’t know yet" });
    expect(skip.getAttribute("href")).toBe("/applications/x/setup");
    cleanup();
    renderSetup({ closing: 12, due: 9 });
    expect(screen.queryByRole("link", { name: "I don’t know yet" })).toBeNull();
  });

  it("keeps I don't know yet from leaving while a save is in flight", () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(() => new Promise<Response>(() => {})));
    renderSetup();
    fireEvent.change(closingField(), { target: { value: "14" } });
    fireEvent.change(dueField(), { target: { value: "9" } });
    const skip = screen.getByRole("link", { name: "I don’t know yet" });
    expect(fireEvent.click(skip)).toBe(true);
    fireEvent.click(saveButton());
    expect(skip.getAttribute("aria-disabled")).toBe("true");
    // Cancelled: the click is prevented, so nothing navigates.
    expect(fireEvent.click(skip)).toBe(false);
  });
});


// Created with Claude Code (2026-12-09). The card's days from its linked bank
// (US-15 part 2, Figma N2 821:8640): the check screen, the fields that start
// on the bank's day, and the bank's day offered beside a typed one.
describe("PaymentReminderSetup with the card's days from its bank", () => {
  const BANK = { statementClosingDay: 18, paymentDueDay: 12, creditLimitCents: null };
  const CARD = { name: "Discover it Student Cash Back", art: null, brand: "Discover" };
  const checkHeading = () => screen.queryByRole("heading", { level: 1, name: "Check your card’s dates" });
  const looksRight = () => screen.getByRole("button", { name: "Looks right, turn on reminders" });

  it("opens on Check your card's dates, saying each day is from the bank, and one tap saves them and turns reminders on", async () => {
    const fetchFn = server({ status: 200 }, { status: 200 }, { status: 200, body: { confirmation: "skipped" } });
    renderSetup(undefined, { bank: BANK, card: CARD });
    expect(checkHeading()).toBeTruthy();
    expect(screen.getByText("We found your Discover card at your bank and filled in its dates. Once they look right, your reminders turn on.")).toBeTruthy();
    expect(screen.getByText("Discover it Student Cash Back")).toBeTruthy();
    expect(screen.getByText("Statement closes").closest("li")?.textContent).toBe("Statement closesDay 18 each month, from your bank");
    expect(screen.getByText("Payment due").closest("li")?.textContent).toBe("Payment dueDay 12 each month, from your bank");
    expect(screen.queryByText("Credit limit")).toBeNull();
    expect(screen.queryByLabelText("Statement closes on day")).toBeNull();
    fireEvent.click(looksRight());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    expect(sent(fetchFn)).toEqual([
      ["PATCH", `/api/v1/applications/${ID}`, { statementClosingDay: 18, paymentDueDay: 12 }],
      ["PUT", `/api/v1/applications/${ID}/plans/first_month/steps/payment_reminder`, undefined],
      ["POST", `/api/v1/applications/${ID}/reminder-confirmation`, undefined],
    ]);
  });

  it("opens on the check screen for days the refresh already filled in, and still asks for the confirmation", async () => {
    const fetchFn = server({ status: 200 }, { status: 200 }, { status: 200, body: { confirmation: "skipped" } });
    renderSetup({ closing: 18, due: 12 }, { bank: BANK, card: CARD });
    expect(checkHeading()).toBeTruthy();
    fireEvent.click(looksRight());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    expect(sent(fetchFn).map(([method, url]) => `${method} ${url}`)).toContain(`POST /api/v1/applications/${ID}/reminder-confirmation`);
  });

  it("shows the bank's limit beside no saved limit and saves it with the days; a saved limit is never sent", async () => {
    const withLimit = { ...BANK, creditLimitCents: 50000 };
    let fetchFn = server({ status: 200 }, { status: 200 }, { status: 200, body: { confirmation: "skipped" } });
    renderSetup(undefined, { bank: withLimit, card: CARD });
    expect(screen.getByText("Credit limit").closest("li")?.textContent).toBe("Credit limit$500, from your bank");
    fireEvent.click(looksRight());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    expect(sent(fetchFn)[0]).toEqual(["PATCH", `/api/v1/applications/${ID}`, { statementClosingDay: 18, paymentDueDay: 12, creditLimitCents: 50000 }]);

    cleanup();
    replace.mockClear();
    fetchFn = server({ status: 200 }, { status: 200 }, { status: 200, body: { confirmation: "skipped" } });
    renderSetup(undefined, { bank: withLimit, card: CARD, creditLimitCents: 30000 });
    expect(screen.queryByText("Credit limit")).toBeNull();
    fireEvent.click(looksRight());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    expect(sent(fetchFn)[0]).toEqual(["PATCH", `/api/v1/applications/${ID}`, { statementClosingDay: 18, paymentDueDay: 12 }]);
  });

  it("stays on the check screen with the reason when the save fails", async () => {
    server({ status: 503, body: { error: { code: "data_unavailable", message: "Your data is temporarily unavailable. Please try again." } } });
    renderSetup(undefined, { bank: BANK, card: CARD });
    fireEvent.click(looksRight());
    expect((await screen.findByRole("alert")).textContent).toBe("Your data is temporarily unavailable. Please try again.");
    expect(checkHeading()).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("Change a date opens the fields on the bank's days, still editable, and saves nothing by itself", () => {
    const fetchFn = server();
    renderSetup(undefined, { bank: BANK, card: CARD });
    fireEvent.click(screen.getByRole("button", { name: "Change a date" }));
    expect(checkHeading()).toBeNull();
    expect(closingField().value).toBe("18");
    expect(dueField().value).toBe("12");
    expect(screen.getByText("Day 18 each month, from your bank")).toBeTruthy();
    expect(screen.getByText("Day 12 each month, from your bank")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Use day/ })).toBeNull();
    fireEvent.change(dueField(), { target: { value: "15" } });
    expect(dueField().value).toBe("15");
    expect(screen.getByText("Day 15 each month")).toBeTruthy();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("never replaces a day the student typed: the bank's day is offered, and one tap takes it", async () => {
    const fetchFn = server({ status: 200 }, { status: 200 }, { status: 200, body: { confirmation: "skipped" } });
    renderSetup({ closing: 18, due: 9 }, { bank: BANK, card: CARD, confirmed: true });
    expect(checkHeading()).toBeNull();
    expect(dueField().value).toBe("9");
    expect(screen.getByText("Day 9 each month")).toBeTruthy();
    expect(screen.getByText("Your bank says day 12.")).toBeTruthy();
    // The statement day is already the bank's: said, not offered.
    expect(screen.getByText("Day 18 each month, from your bank")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Use day 18, statement closes" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use day 12, payment due" }));
    expect(dueField().value).toBe("12");
    expect(screen.getByText("Day 12 each month, from your bank")).toBeTruthy();
    expect(screen.queryByText("Your bank says day 12.")).toBeNull();
    // Taking the offer fills the field; only Save reminders saves.
    expect(fetchFn).not.toHaveBeenCalled();
    fireEvent.click(saveButton());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    expect(sent(fetchFn)[0]).toEqual(["PATCH", `/api/v1/applications/${ID}`, { statementClosingDay: 18, paymentDueDay: 12 }]);
  });

  it("opens on the fields, not the check screen, when a typed day differs, even before reminders were saved", () => {
    renderSetup({ closing: 14, due: 9 }, { bank: BANK, card: CARD });
    expect(checkHeading()).toBeNull();
    expect(closingField().value).toBe("14");
    expect(dueField().value).toBe("9");
    expect(screen.getByRole("button", { name: "Use day 18, statement closes" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Use day 12, payment due" })).toBeTruthy();
  });

  it("opens on the fields once reminders were saved, with days that are the bank's said so", () => {
    renderSetup({ closing: 18, due: 12 }, { bank: BANK, card: CARD, confirmed: true });
    expect(checkHeading()).toBeNull();
    expect(screen.getByText("Day 18 each month, from your bank")).toBeTruthy();
    expect(screen.getByText("Day 12 each month, from your bank")).toBeTruthy();
  });

  it("fills in the one day a bank gives and leaves the other to the student", () => {
    renderSetup(undefined, { bank: { ...BANK, statementClosingDay: null }, card: CARD });
    expect(checkHeading()).toBeNull();
    expect(closingField().value).toBe("");
    expect(dueField().value).toBe("12");
    expect(screen.getByText("Day 12 each month, from your bank")).toBeTruthy();
    expect(screen.getByText("Find both days in your card’s app or on a statement.")).toBeTruthy();
  });

  it("opens on the fields when a reminder email is off, so the screen never claims to turn reminders on", () => {
    renderSetup(undefined, { bank: BANK, card: CARD, savedChoices: { paymentDue: false, statementClosing: true } });
    expect(checkHeading()).toBeNull();
    expect(dueField().value).toBe("12");
  });
});

describe("PaymentReminderSetup day fields", () => {
  it("say a day of the month is wanted, and read the typed day back as one", () => {
    renderSetup();
    expect(closingField().placeholder).toBe("Day of the month, 1 to 31");
    expect(dueField().placeholder).toBe("Day of the month, 1 to 31");
    expect(screen.queryByText(/each month/)).toBeNull();
    fireEvent.change(closingField(), { target: { value: "11" } });
    expect(screen.getByText("Day 11 each month")).toBeTruthy();
    expect(closingField().getAttribute("aria-describedby")).toBeTruthy();
    // With one day in, the other field says where to find its day.
    expect(screen.getByText("Find it in your card’s app or on a statement.")).toBeTruthy();
    fireEvent.change(dueField(), { target: { value: "11/22" } });
    expect(screen.queryByText(/Day 11\/22/)).toBeNull();
    // With no bank answer there is never an offer.
    expect(screen.queryByText(/Your bank says/)).toBeNull();
  });
});
