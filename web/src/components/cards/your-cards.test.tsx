// @vitest-environment jsdom
// Created with Claude Code (2026-12-09). "Your cards" on the Cards tab: who
// sees it, in what order, and where each row opens.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Application } from "@/lib/api/application";
import { listCards } from "@/lib/cards/catalog";

import { CardListView } from "./card-list-view";
import { YourCards } from "./your-cards";

vi.mock("next/navigation", () => ({ usePathname: () => "/cards" }));

// A few cards are enough: rendering all 53 is slow in jsdom.
const catalog = listCards().filter((card) => card.brand === "Capital One").slice(0, 3);
const QUICKSILVER = listCards().find((card) => card.id === "capital-one-quicksilver")!;

function tracked(id: number, status: Application["status"], cardName: string, cardId: string | null = null): Application {
  return {
    id: `00000000-0000-4000-8000-00000000000${id}`,
    cardId,
    cardName,
    status,
    creditLimitCents: null,
    appliedAt: null,
    statusUpdatedAt: "2026-12-01T00:00:00Z",
  };
}

const APPROVED = tracked(1, "approved", "Capital One Quicksilver", QUICKSILVER.id);
const ADDED = tracked(2, "approved", "Campus Credit Union Card");
const APPLIED = tracked(3, "applied", "Third Card");
const DENIED = tracked(4, "rejected", "Fourth Card");
const WAITING = tracked(5, "rejected", "Fifth Card");

const section = () => screen.queryByRole("region", { name: /^Your cards?$/ });
const rows = () => [...section()!.querySelectorAll("li")];

describe("Your cards on the Cards tab", () => {
  it("is not shown to a visitor with no session, and the page is exactly as before", () => {
    const { container, unmount } = render(<CardListView cards={catalog} signedIn={false} tracked={null} />);
    expect(section()).toBeNull();
    const withProp = container.innerHTML;
    unmount();
    expect(render(<CardListView cards={catalog} signedIn={false} />).container.innerHTML).toBe(withProp);
    expect(screen.getByRole("link", { name: "Take the quiz" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
  });

  it("is not shown to a signed-in student who tracks no card, and the page is exactly as before", () => {
    const { container, unmount } = render(<CardListView cards={catalog} signedIn tracked={{ cards: [], waitingOnLetter: [] }} />);
    expect(section()).toBeNull();
    const withNone = container.innerHTML;
    unmount();
    expect(render(<CardListView cards={catalog} signedIn />).container.innerHTML).toBe(withNone);
  });

  it("shows one tracked card with its status, and opens Home, which leads with it", () => {
    render(<CardListView cards={catalog} signedIn tracked={{ cards: [ADDED], waitingOnLetter: [] }} />);
    expect(screen.getByRole("region", { name: "Your card" })).toBeTruthy();
    expect(rows().map((row) => row.textContent)).toEqual(["Campus Credit Union CardAPPROVED"]);
    expect(within(section()!).getByRole("link", { name: /Campus Credit Union Card/ }).getAttribute("href")).toBe("/home");
  });

  it("lists several cards in the order given, each with its own status", () => {
    render(<CardListView cards={catalog} signedIn tracked={{ cards: [DENIED, APPROVED, APPLIED, ADDED], waitingOnLetter: [] }} />);
    expect(screen.getByRole("region", { name: "Your cards" })).toBeTruthy();
    expect(rows().map((row) => row.textContent)).toEqual([
      "Fourth CardNOT APPROVED",
      "Capital One QuicksilverAPPROVED",
      "Third CardAPPLIED",
      "Campus Credit Union CardAPPROVED",
    ]);
  });

  it("opens Home for the first card, and each other where Home's list sends it", () => {
    render(<CardListView cards={catalog} signedIn tracked={{ cards: [APPROVED, ADDED, APPLIED, DENIED, WAITING], waitingOnLetter: [WAITING.id] }} />);
    expect([...section()!.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual([
      "/home",
      `/applications/${ADDED.id}/setup`,
      `/applications/${APPLIED.id}`,
      `/denied/plan?application=${DENIED.id}`,
      `/denied?application=${WAITING.id}`,
    ]);
  });

  it("opens Home for a turned-down card when it is the one Home leads with", () => {
    render(<YourCards cards={[DENIED, APPROVED]} waitingOnLetter={[]} />);
    expect([...section()!.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual(["/home", `/applications/${APPROVED.id}/setup`]);
  });

  it("shows a catalog card's own art, and a plain card for one added by hand", () => {
    render(<YourCards cards={[APPROVED, ADDED]} waitingOnLetter={[]} />);
    const [fromCatalog, byHand] = rows();
    expect(decodeURIComponent(fromCatalog.querySelector("img")?.getAttribute("src") ?? "")).toContain("/cards/capital-one-quicksilver.png");
    expect(byHand.querySelector('[data-testid="card-art-fallback"]')).not.toBeNull();
  });

  it("sits above the intro, the match and the banks, which stay as they were", () => {
    const match = { name: "Chase Freedom Rise", tier: "likely_fit" as const };
    const cards = [...catalog, QUICKSILVER];
    const { container, unmount } = render(<CardListView cards={cards} signedIn yourMatch={match} tracked={{ cards: [APPROVED, APPLIED], waitingOnLetter: [] }} />);
    const order = (node: Element) => [...container.querySelectorAll("main *")].indexOf(node);
    const yours = section()!;
    const intro = screen.getByText("Cards picked for students. Your match is on top.");
    const bank = screen.getByRole("region", { name: "Capital One" });
    expect(order(screen.getByRole("heading", { level: 1, name: "Cards" }))).toBeLessThan(order(yours));
    expect(order(yours)).toBeLessThan(order(intro));
    expect(order(intro)).toBeLessThan(order(screen.getByRole("link", { name: /Your match/ })));
    expect(order(screen.getByRole("link", { name: "Retake quiz" }))).toBeLessThan(order(bank));
    // The tracked card is still in its bank's list, opening its card page.
    expect(bank.querySelector(`a[href="/cards/${QUICKSILVER.id}"]`)?.textContent).toContain("Capital One Quicksilver");
    const withCards = bank.outerHTML;
    unmount();
    render(<CardListView cards={cards} signedIn yourMatch={match} />);
    expect(screen.getByRole("region", { name: "Capital One" }).outerHTML).toBe(withCards);
  });
});
