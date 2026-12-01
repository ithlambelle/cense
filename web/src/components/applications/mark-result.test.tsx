// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Application } from "@/lib/api/application";

import { limitToCents, MarkResult } from "./mark-result";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ usePathname: () => "/home", useRouter: () => ({ push, replace, refresh: vi.fn() }) }));
const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/analytics")>()),
  track,
}));

const ID = "00000000-0000-4000-8000-000000000001";
const application: Application = {
  id: ID,
  cardId: "sample",
  cardName: "Sample Bank Card",
  status: "applied",
  creditLimitCents: null,
  appliedAt: null,
  statusUpdatedAt: "2026-10-16T00:00:00Z",
};

function server(status: number, body: unknown) {
  const fetchFn = vi.fn<typeof fetch>(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetchFn);
  return fetchFn;
}

const sent = (fetchFn: ReturnType<typeof server>) => JSON.parse(String(fetchFn.mock.calls[0][1]?.body));
const saved = { ...application, statusUpdatedAt: "2026-10-16T01:00:00Z" };

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockClear();
  replace.mockClear();
  track.mockClear();
});

describe("a card already marked approved", () => {
  it("opens on the saved answer with its limit ready to fix", () => {
    render(<MarkResult application={{ ...application, status: "approved", creditLimitCents: 50_000 }} />);
    expect(screen.getByRole("button", { name: "I was approved" }).getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByLabelText(/Credit limit/) as HTMLInputElement).value).toBe("500");
  });

  it("selects nothing while the student has not heard", () => {
    render(<MarkResult application={application} />);
    expect(screen.getByRole("button", { name: "I was approved" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByLabelText(/Credit limit/)).toBeNull();
  });
});

describe("limitToCents", () => {
  it("reads dollars with or without $, commas and cents", () => {
    expect(limitToCents("")).toBeNull();
    expect(limitToCents(" $ ")).toBeNull();
    expect(limitToCents("500")).toBe(50000);
    expect(limitToCents("$1,500")).toBe(150000);
    expect(limitToCents("500.00")).toBe(50000);
    expect(limitToCents("$ 750.5")).toBe(75050);
  });

  it("refuses words, bad comma grouping, a zero limit and impossible amounts", () => {
    expect(limitToCents("five hundred")).toBeUndefined();
    expect(limitToCents("$1,5,0,0")).toBeUndefined();
    expect(limitToCents("12,34")).toBeUndefined();
    expect(limitToCents("0")).toBeUndefined();
    expect(limitToCents("500.255")).toBeUndefined();
    expect(limitToCents("1000001")).toBeUndefined();
  });
});

describe("MarkResult", () => {
  it("saves a denial with no limit and opens the denial guide for this card", async () => {
    const fetchFn = server(200, { ...saved, status: "rejected" });
    render(<MarkResult application={application} />);
    fireEvent.click(screen.getByRole("button", { name: "I was denied" }));
    expect(fetchFn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Yes, mark as denied" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/denied?application=${ID}`));
    expect(fetchFn.mock.calls[0][0]).toBe(`/api/v1/applications/${ID}`);
    expect(sent(fetchFn)).toEqual({ status: "rejected", creditLimitCents: null });
  });

  it("saves an approval with the limit in cents, then celebrates once on Home", async () => {
    const fetchFn = server(200, { ...saved, status: "approved", creditLimitCents: 50000 });
    render(<MarkResult application={application} />);
    fireEvent.click(screen.getByRole("button", { name: "I was approved" }));
    fireEvent.change(screen.getByLabelText("Credit limit (optional)"), { target: { value: "$500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/home?celebrate=${ID}`));
    expect(sent(fetchFn)).toEqual({ status: "approved", creditLimitCents: 50000 });
    // The status only: the credit limit never reaches analytics.
    expect(track).toHaveBeenCalledExactlyOnceWith("outcome_reported", { outcome: "approved", source: "mark_result" });
  });

  it("keeps the saved limit when an approved card is marked again, and goes Home without a second celebration", async () => {
    const fetchFn = server(200, { ...saved, status: "approved", creditLimitCents: 50000 });
    render(<MarkResult application={{ ...application, status: "approved", creditLimitCents: 50000 }} />);
    fireEvent.click(screen.getByRole("button", { name: "I was approved" }));
    expect((screen.getByLabelText("Credit limit (optional)") as HTMLInputElement).value).toBe("500");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
    expect(sent(fetchFn)).toEqual({ status: "approved", creditLimitCents: 50000 });
  });

  it("shows the frame's hint under the credit limit", () => {
    render(<MarkResult application={application} />);
    fireEvent.click(screen.getByRole("button", { name: "I was approved" }));
    expect(screen.getByText("Find it in the approval email or the issuer’s app. Leave it blank if you don’t know yet.")).toBeTruthy();
  });

  it("asks for dollars instead of saving a limit it cannot read", () => {
    const fetchFn = server(200, saved);
    render(<MarkResult application={application} />);
    fireEvent.click(screen.getByRole("button", { name: "I was approved" }));
    fireEvent.change(screen.getByLabelText("Credit limit (optional)"), { target: { value: "five hundred" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toContain("like 500");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("saves nothing for not heard yet and explains the wait", () => {
    const fetchFn = server(200, saved);
    render(<MarkResult application={application} />);
    fireEvent.click(screen.getByRole("button", { name: "I haven’t heard yet" }));
    expect(replace).toHaveBeenCalledWith(`/applications/${ID}/waiting`);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("does not move a student who left while the update was saving", async () => {
    let release: (response: Response) => void = () => undefined;
    const fetchFn = vi.fn<typeof fetch>(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchFn);
    const { unmount } = render(<MarkResult application={application} />);
    fireEvent.click(screen.getByRole("button", { name: "I was denied" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, mark as denied" }));
    await waitFor(() => expect(fetchFn).toHaveBeenCalled());
    unmount();
    release(Response.json({ ...saved, status: "rejected" }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("stays on the screen with the API's reason when a save fails", async () => {
    server(409, { error: { code: "already_exists", message: "An active record for this card already exists." } });
    render(<MarkResult application={application} />);
    fireEvent.click(screen.getByRole("button", { name: "I was denied" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, mark as denied" }));
    expect((await screen.findByRole("alert")).textContent).toContain("already exists");
    expect(push).not.toHaveBeenCalled();
  });

  it("goes back Home by default, and to the card page when opened from it", () => {
    const { unmount } = render(<MarkResult application={application} />);
    expect(screen.getByRole("link", { name: "Back to Home" }).getAttribute("href")).toBe("/home");
    unmount();
    render(<MarkResult application={application} back={{ href: "/cards/chime-card", label: "Card details" }} />);
    expect(screen.getByRole("link", { name: "Back to Card details" }).getAttribute("href")).toBe("/cards/chime-card");
  });

  it("starts on the answer a \"Heard back yet?\" email button picked, still to confirm", () => {
    const fetchFn = server(200, saved);
    const { unmount } = render(<MarkResult application={application} initialChoice="approved" />);
    expect(screen.getByRole("button", { name: "I was approved" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText("Credit limit (optional)")).toBeTruthy();
    unmount();
    render(<MarkResult application={application} initialChoice="denied" />);
    expect(screen.getByRole("button", { name: "Yes, mark as denied" })).toBeTruthy();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("ignores an old email's pick once the card is decided", () => {
    render(<MarkResult application={{ ...saved, status: "approved", creditLimitCents: 50000 }} initialChoice="denied" />);
    expect(screen.queryByRole("button", { name: "Yes, mark as denied" })).toBeNull();
  });
});
