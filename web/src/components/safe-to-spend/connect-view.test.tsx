// @vitest-environment jsdom
// Created with Claude Code (2026-11-18). "Link your bank" (Flow 5 C1, Figma
// 821:9643) as a student reads it, and its button still opening Plaid Link.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
const createLinkToken = vi.fn();
const linkBank = vi.fn();
vi.mock("@/lib/api-client/safe-to-spend", () => ({
  createLinkToken: (...args: unknown[]) => createLinkToken(...args),
  linkBank: (...args: unknown[]) => linkBank(...args),
}));
const openLink = vi.fn();
vi.mock("@/lib/plaid/link", () => ({ openLink: (...args: unknown[]) => openLink(...args) }));

import { ConnectView } from "./connect-view";

afterEach(() => {
  vi.clearAllMocks();
});

describe("ConnectView", () => {
  it("shows the frame's title, subtitle and three titled rows", () => {
    render(<ConnectView sandbox />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Link your bank");
    expect(screen.getByText("So Cense can find your next step and what’s safe to spend.")).toBeTruthy();
    const rows = within(screen.getByRole("list", { name: "What Cense reads and keeps" })).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Read onlyWe read balances and up to 2 years of transactions to find your bills and income. We can’t move money.",
      "PrivateWe never see your bank login.",
      "Yours to deleteWe keep it only while you’re linked. Disconnect anytime and we delete it all.",
    ]);
  });

  it("says the bank sign-in goes through Plaid or the bank, never Cense, under the button with Secured by Plaid (Ben, Dec 4)", () => {
    render(<ConnectView sandbox={false} />);
    const trust = screen.getByText("You sign in to your bank through Plaid or your bank, never Cense.");
    expect(trust.previousElementSibling?.textContent).toBe("Secured by Plaid. By continuing you agree to the Privacy Policy.");
  });

  it("links Plaid's End User Privacy Policy before Link opens, in a new tab", () => {
    render(<ConnectView sandbox={false} />);
    const link = screen.getByRole("link", { name: "How Plaid handles your data" });
    expect(link.getAttribute("href")).toBe("https://plaid.com/legal/#end-user-privacy-policy");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("offers Link your bank, Skip for now to Home, and no back arrow", () => {
    render(<ConnectView sandbox />);
    expect(screen.getByRole("button", { name: "Link your bank" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Skip for now" }).getAttribute("href")).toBe("/home");
    // No back arrow: the only links are Skip for now, our policy and Plaid's.
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Skip for now",
      "Privacy Policy",
      "How Plaid handles your data",
    ]);
  });

  it("draws Skip for now 36px tall with a tap area 4px beyond it above and below (44px)", () => {
    render(<ConnectView sandbox />);
    const skip = screen.getByRole("link", { name: "Skip for now" });
    const classes = skip.className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(["h-9", "relative", "after:absolute", "after:inset-x-0", "after:-inset-y-1"]));
    expect(classes).not.toContain("h-11");
  });

  it("says the frame's footer, linking the public Privacy Policy, and keeps the Preview and sandbox note", () => {
    const { container } = render(<ConnectView sandbox />);
    expect(container.textContent).toContain("Secured by Plaid. By continuing you agree to the Privacy Policy.");
    expect(screen.getByRole("link", { name: "Privacy Policy" }).getAttribute("href")).toBe("/privacy");
    expect(screen.getByText("Preview")).toBeTruthy();
    expect(screen.getByText("Sandbox only, no live data")).toBeTruthy();
  });

  it("drops the sandbox note on real banks for the pilot, keeping Preview", () => {
    const { container } = render(<ConnectView sandbox={false} />);
    expect(container.textContent).toContain("Secured by Plaid.");
    expect(screen.getByText("Preview")).toBeTruthy();
    expect(container.textContent).not.toMatch(/sandbox|no live data/i);
  });

  it("opens Plaid Link with the server's token, then goes on to Penny reading the bank", async () => {
    createLinkToken.mockResolvedValue({ kind: "ok", data: { linkToken: "link-sandbox-1" } });
    openLink.mockResolvedValue({ kind: "connected", publicToken: "public-sandbox-1", institutionId: "ins_109508" });
    linkBank.mockResolvedValue({ kind: "ok", data: {} });
    render(<ConnectView sandbox />);
    fireEvent.click(screen.getByRole("button", { name: "Link your bank" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/safe-to-spend/reading"));
    expect(openLink).toHaveBeenCalledWith("link-sandbox-1", expect.any(Object));
    expect(linkBank).toHaveBeenCalledWith("public-sandbox-1", "ins_109508");
  });

  it("stays on the screen and says so when the student closes Link", async () => {
    createLinkToken.mockResolvedValue({ kind: "ok", data: { linkToken: "link-sandbox-1" } });
    openLink.mockResolvedValue({ kind: "cancelled" });
    render(<ConnectView sandbox />);
    fireEvent.click(screen.getByRole("button", { name: "Link your bank" }));
    expect(await screen.findByRole("status")).toHaveProperty("textContent", "No bank connected. Try again when you’re ready.");
    expect(linkBank).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});

// Created with Claude Code (2026-11-19). E1, the same screen on first sign-in
// (Flow 1, 821:8502).
describe("ConnectView on first sign-in (E1)", () => {
  it("is the same screen, with Skip for now opening Your next step without a bank", () => {
    render(<ConnectView firstLogin sandbox />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Link your bank");
    expect(screen.getByRole("button", { name: "Link your bank" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Skip for now" }).getAttribute("href")).toBe("/start/next-step");
    // No back arrow: the only links are Skip for now, our policy and Plaid's.
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Skip for now",
      "Privacy Policy",
      "How Plaid handles your data",
    ]);
  });

  it("still sends a student who links a bank where linking leads today: Penny reading the bank", async () => {
    createLinkToken.mockResolvedValue({ kind: "ok", data: { linkToken: "link-sandbox-1" } });
    openLink.mockResolvedValue({ kind: "connected", publicToken: "public-sandbox-1", institutionId: "ins_109508" });
    linkBank.mockResolvedValue({ kind: "ok", data: {} });
    render(<ConnectView firstLogin sandbox />);
    fireEvent.click(screen.getByRole("button", { name: "Link your bank" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/safe-to-spend/reading"));
  });
});
