// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { UI_VERSION } from "@/lib/ui-version";
import { AccountView } from "./account-view";

vi.mock("next/navigation", () => ({ usePathname: () => "/settings", useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

describe("AccountView", () => {
  // Profile is a tab, so it has no back arrow (Ben, Dec 2); the archived
  // three-tab bar has no Profile tab and keeps it.
  it("has no back arrow while Profile is a tab in the bar", () => {
    render(<AccountView email="maya@school.edu" cards={[]} />);
    const back = screen.queryByRole("link", { name: /^Back to/ });
    if (UI_VERSION.nav === "five-tab") expect(back).toBeNull();
    else expect(back).not.toBeNull();
  });

  const CARD = {
    id: "00000000-0000-4000-8000-000000000001",
    cardId: null,
    cardName: "Sample Bank Card",
    status: "approved" as const,
    creditLimitCents: 50000,
    appliedAt: null,
    statusUpdatedAt: "2026-10-16T00:00:00Z",
  };
  const hrefs = (names: string[]) => names.map((name) => screen.getByRole("link", { name }).getAttribute("href"));

  it("shows the tracked card's own art when it is from the catalog, else a plain card", () => {
    const { unmount } = render(
      <AccountView email="student@example.edu" cards={[{ ...CARD, cardId: "capital-one-quicksilver", cardName: "Capital One Quicksilver" }]} quizAnswered={6} quizResult="match" />,
    );
    const row = screen.getByRole("link", { name: /Capital One Quicksilver/ });
    expect(decodeURIComponent(row.querySelector("img")?.getAttribute("src") ?? "")).toContain("/cards/capital-one-quicksilver.png");
    unmount();
    render(<AccountView email="student@example.edu" cards={[CARD]} quizAnswered={6} quizResult="match" />);
    expect(screen.getByRole("link", { name: /Sample Bank Card/ }).querySelector('[data-testid="card-art-fallback"]')).not.toBeNull();
  });

  // Students expected all their cards in one place (Hailey, Abhi): Profile
  // showed one, with no way from here to the others.
  describe("several tracked cards", () => {
    const APPLIED = { ...CARD, id: "00000000-0000-4000-8000-000000000002", cardName: "Second Card", status: "applied" as const, creditLimitCents: null };
    const DENIED = { ...CARD, id: "00000000-0000-4000-8000-000000000003", cardName: "Third Card", status: "rejected" as const, creditLimitCents: null };
    const WAITING = { ...DENIED, id: "00000000-0000-4000-8000-000000000004", cardName: "Fourth Card" };
    const cardRows = () => [...screen.getByRole("region", { name: /^Your cards?$/ }).querySelectorAll("a")].map((link) => link.getAttribute("href"));

    it("lists every card, in the order given, each with its own line", () => {
      render(<AccountView email={null} cards={[CARD, APPLIED, DENIED]} />);
      const region = screen.getByRole("region", { name: "Your cards" });
      expect([...region.querySelectorAll("li")].map((row) => row.textContent)).toEqual([
        expect.stringMatching(/^Sample Bank Card\$500 limit$/),
        expect.stringMatching(/^Second Card/),
        expect.stringMatching(/^Third Card/),
      ]);
      expect(screen.queryByText("No card tracked yet.")).toBeNull();
    });

    it("the first opens Home, which leads with it; each other opens where Home's list sends it", () => {
      render(<AccountView email={null} cards={[CARD, { ...CARD, id: "00000000-0000-4000-8000-000000000005", cardName: "Fifth Card" }, APPLIED, DENIED, WAITING]} waitingOnLetter={[WAITING.id]} />);
      expect(cardRows()).toEqual([
        "/home",
        "/applications/00000000-0000-4000-8000-000000000005/setup",
        "/applications/00000000-0000-4000-8000-000000000002",
        "/denied/plan?application=00000000-0000-4000-8000-000000000003",
        "/denied?application=00000000-0000-4000-8000-000000000004",
      ]);
    });

    it("one card keeps the frame's heading and opens Home", () => {
      render(<AccountView email={null} cards={[CARD]} />);
      expect(screen.getByRole("region", { name: "Your card" })).toBeTruthy();
      expect(cardRows()).toEqual(["/home"]);
    });
  });

  it("shows the email, the tracked card with its limit, the Account rows in the frame's order, and Log out with Switch account", () => {
    render(<AccountView email="student@example.edu" cards={[CARD]} quizAnswered={6} quizResult="match" />);
    expect(screen.getByText("student@example.edu")).toBeTruthy();
    expect(screen.getByText("$500 limit")).toBeTruthy();
    const account = screen.getByRole("list", { name: "Account" });
    expect([...account.querySelectorAll("a")].map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Card quiz results", "/results"],
      ["Add a card I already have", "/home/add-card?from=account"],
      ["Reminder settings", "/settings/reminders"],
      ["Security and privacy", "/settings/privacy"],
    ]);
    expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Switch account" })).toBeTruthy();
    // No updates sent yet: the section is left out.
    expect(screen.queryByRole("heading", { name: "Updates" })).toBeNull();
  });

  it("shows Budget answers once a bank is linked, opening the same questions marked as from Profile", () => {
    render(<AccountView email={null} cards={[CARD]} bankLinked />);
    expect(screen.getByRole("link", { name: "Budget answers" }).getAttribute("href")).toBe("/safe-to-spend/setup?from=account");
  });

  it("hides Budget answers with no bank linked", () => {
    render(<AccountView email={null} cards={[CARD]} />);
    expect(screen.queryByRole("link", { name: "Budget answers" })).toBeNull();
  });

  it("shows Accounts (Figma E4) and Safe to spend, only once a bank is linked", () => {
    const { unmount } = render(<AccountView email={null} cards={[CARD]} bankLinked />);
    expect(screen.getByRole("link", { name: "Accounts" }).getAttribute("href")).toBe("/settings/accounts");
    expect(screen.getByRole("link", { name: "Safe to spend" }).getAttribute("href")).toBe("/settings/safe-to-spend");
    unmount();
    render(<AccountView email={null} cards={[CARD]} />);
    expect(screen.queryByRole("link", { name: "Safe to spend" })).toBeNull();
  });

  it("shows Goal and plan once a bank is linked, opening the plan from Profile (Ben, Dec 5)", () => {
    const { unmount } = render(<AccountView email={null} cards={[CARD]} bankLinked />);
    expect(screen.getByRole("link", { name: "Goal and plan" }).getAttribute("href")).toBe("/start/plan?from=account");
    unmount();
    render(<AccountView email={null} cards={[CARD]} />);
    expect(screen.queryByRole("link", { name: "Goal and plan" })).toBeNull();
  });

  it("shows Updates with the new count, the latest one and See all, both to Updates", () => {
    const latest = { title: "Statement closes Nov 13", body: "Pay it down before then.", when: "Today" };
    const { unmount } = render(<AccountView email={null} cards={[CARD]} updates={{ newCount: 2, latest }} />);
    expect(screen.getByRole("heading", { name: "Updates" })).toBeTruthy();
    expect(screen.getByText("2 new")).toBeTruthy();
    expect(screen.getByRole("link", { name: /^See all/ }).getAttribute("href")).toBe("/updates");
    expect(screen.getByRole("link", { name: /Statement closes Nov 13/ }).getAttribute("href")).toBe("/updates");
    unmount();
    render(<AccountView email={null} cards={[CARD]} updates={{ newCount: 0, latest }} />);
    expect(screen.queryByText(/new$/)).toBeNull();
  });

  it("invites the student to start when no card is tracked, in Home's words, without repeating a row", () => {
    const { unmount } = render(<AccountView email={null} cards={[]} />);
    expect(screen.getByText("No card tracked yet.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Start the quiz" }).getAttribute("href")).toBe("/quiz?from=account");
    // Adding a card is the Account row, once; the quiz is the box, once, and
    // never through Results, which has nothing to show yet.
    expect(screen.getAllByRole("link", { name: "Add a card I already have" })).toHaveLength(1);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).not.toContain("/results");
    unmount();
    render(<AccountView email={null} cards={[]} quizAnswered={2} />);
    expect(screen.getAllByRole("link", { name: "Continue the quiz" }).map((link) => link.getAttribute("href"))).toEqual(["/quiz?from=account"]);
  });

  it("leads to the result once the quiz is done, with a retake second, never Continue", () => {
    const { unmount } = render(<AccountView email={null} cards={[]} quizAnswered={6} quizResult="match" />);
    const box = () => screen.getByText("No card tracked yet.").parentElement!;
    expect([...box().querySelectorAll("a")].map((link) => link.textContent)).toEqual(["See your match", "Retake the quiz"]);
    expect(hrefs(["See your match", "Retake the quiz"])).toEqual(["/results", "/quiz?from=account"]);
    expect(screen.queryByRole("link", { name: "Continue the quiz" })).toBeNull();
    // The box leads to the result, so the row does not repeat it.
    expect(screen.queryByRole("link", { name: "Card quiz results" })).toBeNull();
    unmount();
    // No card fits: Home's words for that result.
    render(<AccountView email={null} cards={[]} quizAnswered={6} quizResult="no_card" />);
    expect([...box().querySelectorAll("a")].map((link) => link.textContent)).toEqual(["See why", "Retake the quiz"]);
    expect(hrefs(["See why"])).toEqual(["/results"]);
  });

  it("with a card tracked and no quiz result, the quiz row opens the quiz, not an empty result", () => {
    const { unmount } = render(<AccountView email={null} cards={[CARD]} />);
    expect(screen.getByRole("link", { name: "Start the quiz" }).getAttribute("href")).toBe("/quiz?from=account");
    expect(screen.queryByRole("link", { name: "Card quiz results" })).toBeNull();
    unmount();
    render(<AccountView email={null} cards={[CARD]} quizAnswered={3} />);
    expect(screen.getByRole("link", { name: "Continue the quiz" }).getAttribute("href")).toBe("/quiz?from=account");
  });
});
