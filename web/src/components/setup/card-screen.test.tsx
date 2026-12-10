// @vitest-environment jsdom
// Created with Claude Code (2026-12-09). The card screen Home's card opens
// (Flow 2 Combined, D1 821:9043 and D2 821:9122).
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { findCard } from "@/lib/cards/catalog";
import { cardRewards } from "@/lib/cards/rewards";
import { infoBoxes } from "@/lib/setup/card-screen";
import type { SetupProgress } from "@/lib/setup/progress";

import { CardScreen, type CardScreenProps } from "./card-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));

const ID = "00000000-0000-4000-8000-000000000001";
const NONE: SetupProgress = { dates: false, autopay: false, spendLimit: false, reminders: false };
const DISCOVER = findCard("discover-it-student-cash-back")!;
const links = { dates: "/dates", spendLimit: "/limit", autopay: "/autopay" };

function props(extra: Partial<CardScreenProps> = {}): CardScreenProps {
  return {
    applicationId: ID,
    cardName: "Discover it Student Cash Back",
    brand: "Discover",
    card: DISCOVER,
    rewards: cardRewards(DISCOVER.id),
    estimate: null,
    fit: null,
    progress: NONE,
    creditLimitCents: 50000,
    spendLimitCents: null,
    mask: null,
    boxes: infoBoxes({ today: "2026-12-09", statementClosingDay: null, paymentDueDay: null, spendLimitCents: null, autopayOn: false, bankCard: null, links }),
    removable: false,
    ...extra,
  };
}

describe("CardScreen", () => {
  it("leads with the first month's count, what lights the next star, and the card", () => {
    render(<CardScreen {...props({ progress: { ...NONE, dates: true, autopay: true, spendLimit: true }, mask: "4821" })} />);
    expect(screen.getByRole("heading", { level: 1, name: "Your first month: 2 of 3" })).toBeTruthy();
    expect(screen.getByText("Choose your reminders to light the last star")).toBeTruthy();
    expect(screen.getByText("2 of 3 lit")).toBeTruthy();
    const hero = screen.getByRole("region", { name: "Your first month" });
    expect(hero.textContent).toContain("Discover it Student Cash Back");
    expect(hero.textContent).toContain("•••• 4821");
    expect(within(hero).getByRole("link", { name: "Back to Home" }).getAttribute("href")).toBe("/home");
  });

  it("shows no last four digits without the bank's card", () => {
    render(<CardScreen {...props()} />);
    expect(screen.getByRole("region", { name: "Your first month" }).textContent).not.toContain("••••");
  });

  it("shows the four boxes, each that can be changed opening where it is", () => {
    render(<CardScreen {...props()} />);
    const boxes = within(screen.getByRole("list", { name: "Your card" })).getAllByRole("listitem");
    expect(boxes.map((box) => box.textContent)).toEqual([
      "Statement closesNot addedAdd your dates",
      "DueNot addedAdd your dates",
      "Spend limitNot setSet one",
      "AutopayOff",
    ]);
    expect(boxes.map((box) => box.querySelector("a")?.getAttribute("href"))).toEqual(["/dates", "/dates", "/limit", "/autopay"]);
  });

  it("opens on Next steps: the dates, then autopay Up next, then the other two stars", () => {
    render(<CardScreen {...props()} />);
    expect(screen.getByRole("tab", { name: "Next steps" }).getAttribute("aria-selected")).toBe("true");
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByRole("link", { name: /^Add your dates/ }).getAttribute("href")).toBe(`/applications/${ID}/reminders?from=setup`);
    expect(within(panel).getByText("UP NEXT")).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "See steps" }).getAttribute("href")).toBe(`/applications/${ID}/setup/autopay`);
    expect(within(panel).getByRole("link", { name: /^Set a spend limit/ })).toBeTruthy();
    expect(within(panel).getByRole("link", { name: /^Choose your reminders/ })).toBeTruthy();
  });

  it("keeps Up next for autopay only: once it is on, every step is a row that opens its screen", () => {
    render(<CardScreen {...props({ progress: { ...NONE, autopay: true } })} />);
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByRole("link", { name: /^Turn on autopay at Discover\s*, done/ })).toBeTruthy();
    expect(within(panel).queryByText("UP NEXT")).toBeNull();
    expect(within(panel).getByRole("link", { name: /^Set a spend limit/ }).getAttribute("href")).toBe(`/applications/${ID}/setup/spend-limit/suggestion`);
  });

  it("switches to Card details: Rewards and Fees and rates, and the card's own page", () => {
    render(<CardScreen {...props()} />);
    fireEvent.click(screen.getByRole("tab", { name: "Card details" }));
    expect(screen.getByRole("tab", { name: "Card details" }).getAttribute("aria-selected")).toBe("true");
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByRole("button", { name: /^Rewards/ }).getAttribute("aria-expanded")).toBe("false");
    expect(within(panel).getByRole("button", { name: /^Fees and rates/ })).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "See the card page" }).getAttribute("href")).toBe(`/cards/${DISCOVER.id}`);
    expect(screen.queryByText("UP NEXT")).toBeNull();
  });

  it("gives a card added from outside the catalog both tabs, with what Cense holds about it under Card details", () => {
    const detail = { id: ID, cardId: null, cardName: "Credit Union Card", status: "approved", creditLimitCents: 50000, appliedAt: null, statusUpdatedAt: "2026-12-01T12:00:00.000Z", statementClosingDay: 18, paymentDueDay: 12, autopayStatus: "off", autopayPaymentType: null, spendLimitCents: null, denialReason: null, denialReasonNote: null } as unknown as CardScreenProps["detail"];
    render(<CardScreen {...props({ card: null, rewards: null, brand: null, cardName: "Credit Union Card", detail, reminders: "on" })} />);
    expect(screen.getByRole("tab", { name: "Next steps" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("link", { name: "See steps" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Card details" }));
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByRole("button", { name: /^Your dates/ })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: /^Autopay and reminders/ })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: /^Spend limit/ })).toBeTruthy();
    expect(within(panel).getByText("We don’t have this card’s rewards and fees yet.")).toBeTruthy();
    expect(within(panel).queryByRole("link", { name: "See the card page" })).toBeNull();
  });
});
