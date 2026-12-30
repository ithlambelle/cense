// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const reportError = vi.fn();
vi.mock("@/lib/report-error", () => ({ reportError: (...args: unknown[]) => reportError(...args) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/home", useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }));

import SignedInErrorPage from "./error";

describe("the signed-in error screen", () => {
  beforeEach(() => reportError.mockClear());

  it("keeps the student in the app: the bottom bar, Try again and Go to Home", () => {
    const retry = vi.fn();
    render(<SignedInErrorPage error={new Error("boom")} retry={retry} />);
    expect(screen.getByRole("heading", { level: 1, name: "Something went wrong" })).toBeTruthy();
    expect(screen.getByText("It’s on our side, not yours. Please try again.")).toBeTruthy();
    // The bar every signed-in screen has, so a failed screen is never a dead end.
    const bar = screen.getByRole("navigation");
    expect(bar.querySelectorAll("a").length).toBeGreaterThanOrEqual(3);
    expect(screen.getByRole("link", { name: "Go to Home" }).getAttribute("href")).toBe("/home");
    // Not the signed-out page's way out.
    expect(screen.queryByRole("link", { name: "Browse cards" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("reports the error once and never shows it", () => {
    const error = new Error("relation \"bank_links\" does not exist");
    const { rerender } = render(<SignedInErrorPage error={error} retry={() => {}} />);
    rerender(<SignedInErrorPage error={error} retry={() => {}} />);
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith("page", error);
    expect(document.body.textContent).not.toContain("bank_links");
  });
});
