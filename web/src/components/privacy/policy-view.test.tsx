// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/privacy", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

import { POLICY_SECTIONS } from "@/lib/copy/privacy-policy";

import { PolicyView } from "./policy-view";

describe("PolicyView", () => {
  it("names itself and shows every section as a heading", () => {
    render(<PolicyView />);
    expect(screen.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeTruthy();
    for (const section of POLICY_SECTIONS) {
      expect(screen.getByRole("heading", { level: 2, name: section.title })).toBeTruthy();
    }
  });

  it("links Plaid's policy and the privacy mailbox", () => {
    render(<PolicyView />);
    expect(screen.getByRole("link", { name: "Plaid’s End User Privacy Policy" }).getAttribute("href")).toBe(
      "https://plaid.com/legal/#end-user-privacy-policy",
    );
    expect(screen.getAllByRole("link", { name: "privacy@censefinance.com" })[0].getAttribute("href")).toBe(
      "mailto:privacy@censefinance.com",
    );
  });
});
