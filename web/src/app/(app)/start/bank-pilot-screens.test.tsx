// Created with Claude Code (2026-11-25). The screens that offer Link, with
// real banks for the pilot (PLAID_ENV production): a student who cannot link
// (not in the pilot, or no room left) is never invited and never shown the
// consent screen, and the sandbox stays as it was. Each page is called as the
// server would call it; lib/plaid/offer.ts and lib/plaid/pilot.ts run for
// real against the mocked database answer.
import { isValidElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

class Redirect extends Error {
  constructor(readonly to: string) {
    super(`redirect ${to}`);
  }
}
class NotFound extends Error {}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
  notFound: () => {
    throw new NotFound();
  },
}));

const rpc = vi.fn();
const student = { supabase: { rpc }, studentId: "student-1", email: "ana@bu.edu" };
vi.mock("@/lib/session", () => ({ requireStudent: vi.fn(async () => student) }));
vi.mock("@/lib/first-login", () => ({ needsWelcome: vi.fn(async () => true) }));

const config = vi.hoisted(() => ({ plaidConfig: vi.fn() }));
vi.mock("@/lib/plaid/config", () => config);
const store = vi.hoisted(() => ({ loadSafeToSpend: vi.fn() }));
vi.mock("@/lib/plaid/store", () => store);
const data = vi.hoisted(() => ({
  loadStudentSnapshot: vi.fn(),
  loadApplicationDetail: vi.fn(),
  loadReminderSettings: vi.fn(),
  loadComingUpCards: vi.fn(),
  // Next step reads (#152): none here, so Home shows the bank card as before.
  loadNextStepData: vi.fn(async () => null),
}));
vi.mock("@/lib/student-data", () => data);

import HomePage from "@/app/(app)/home/page";
import SafeToSpendConnectPage from "@/app/(app)/safe-to-spend/connect/page";
import StartLinkBankPage from "@/app/(app)/start/link-bank/page";
import StartNextStepPage from "@/app/(app)/start/next-step/page";
import StartWelcomePage from "@/app/(app)/start/welcome/page";
import AccountsPage from "@/app/(app)/settings/accounts/page";

const SANDBOX = { clientId: "c", secret: "s", baseUrl: "https://sandbox.plaid.com", tokenKey: Buffer.alloc(32), environment: "sandbox" as const };
const PRODUCTION = { ...SANDBOX, baseUrl: "https://production.plaid.com", environment: "production" as const };
const LINKED = { institutionName: "Chase", answered: true, bills: [], days: 30, status: "active" };

const access = (value: unknown) =>
  rpc.mockImplementation(async (name: string) =>
    name === "plaid_pilot_access" ? { data: value, error: null } : { data: null, error: { message: `unexpected ${name}` } },
  );

async function outcome(page: () => Promise<unknown>): Promise<{ redirect?: string; notFound?: true; props?: Record<string, unknown> }> {
  try {
    const element = await page();
    if (!isValidElement(element)) throw new Error("not an element");
    return { props: (element as ReactElement<Record<string, unknown>>).props };
  } catch (error) {
    if (error instanceof Redirect) return { redirect: error.to };
    if (error instanceof NotFound) return { notFound: true };
    throw error;
  }
}

beforeEach(() => {
  config.plaidConfig.mockReturnValue(PRODUCTION);
  store.loadSafeToSpend.mockResolvedValue({ ok: true, value: null });
  data.loadStudentSnapshot.mockResolvedValue({ applications: [], quiz: { kind: "none" }, quizAnswered: false });
  data.loadComingUpCards.mockResolvedValue(null);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  rpc.mockReset();
});

describe("first sign-in with real banks", () => {
  it("sends a student outside the pilot from the welcome to Your next step, never Link your bank", async () => {
    access("none");
    expect((await outcome(StartWelcomePage)).props?.next).toBe("/start/next-step");
  });

  it("sends a pilot student with room to Link your bank", async () => {
    access("open");
    expect((await outcome(StartWelcomePage)).props?.next).toBe("/start/link-bank");
  });

  it("does not show Link your bank to a pilot student with no room left", async () => {
    access("full");
    expect((await outcome(StartWelcomePage)).props?.next).toBe("/start/next-step");
    expect(await outcome(StartLinkBankPage)).toEqual({ redirect: "/start/next-step" });
  });

  it("shows the consent screen without the sandbox note to a pilot student with room", async () => {
    access("open");
    expect((await outcome(StartLinkBankPage)).props).toEqual({ firstLogin: true, sandbox: false });
  });

  it("sends a student who already linked a bank on, whatever the pilot says", async () => {
    access("none");
    store.loadSafeToSpend.mockResolvedValue({ ok: true, value: LINKED });
    expect(await outcome(StartLinkBankPage)).toEqual({ redirect: "/safe-to-spend" });
  });

  it("says nothing about linking later on Your next step to a student who cannot link", async () => {
    access("none");
    expect((await outcome(StartNextStepPage)).props).toMatchObject({ canLinkLater: false, backHref: "/home" });
    access("open");
    expect((await outcome(StartNextStepPage)).props).toMatchObject({ canLinkLater: true, backHref: "/start/link-bank" });
  });
});

describe("first sign-in when the pilot cannot be read", () => {
  it("still welcomes the student and sends them to Your next step, never a server error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { code: "08006", message: "connection failure" } });
    expect((await outcome(StartWelcomePage)).props?.next).toBe("/start/next-step");
    expect((await outcome(StartNextStepPage)).props).toMatchObject({ canLinkLater: false });
    expect(await outcome(StartLinkBankPage)).toEqual({ redirect: "/start/next-step" });
  });
});

describe("Accounts with real banks", () => {
  const linked = (status: string) => store.loadSafeToSpend.mockResolvedValue({ ok: true, value: { ...LINKED, status } });

  it("lets a pilot student with room connect again", async () => {
    linked("relink_needed");
    access("open");
    expect((await outcome(AccountsPage)).props).toMatchObject({ canLink: true, canUpdate: true, sandbox: false });
  });

  it("never offers Connect again to a student with no room, and says it is their last link", async () => {
    linked("relink_needed");
    access("full");
    expect((await outcome(AccountsPage)).props).toMatchObject({ canLink: false, canUpdate: true, sandbox: false });
  });

  it("does not offer Reconnect to a student taken off the pilot", async () => {
    linked("reconnect_needed");
    access("none");
    expect((await outcome(AccountsPage)).props).toMatchObject({ canLink: false, canUpdate: false });
  });

  it("offers everything in the sandbox without asking the pilot", async () => {
    config.plaidConfig.mockReturnValue(SANDBOX);
    linked("relink_needed");
    expect((await outcome(AccountsPage)).props).toMatchObject({ canLink: true, canUpdate: true, sandbox: true });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("Connect with real banks", () => {
  it("sends a student outside the pilot Home instead of showing the consent screen", async () => {
    access("none");
    expect(await outcome(SafeToSpendConnectPage)).toEqual({ redirect: "/home" });
  });

  it("sends a pilot student with no room left Home too", async () => {
    access("full");
    expect(await outcome(SafeToSpendConnectPage)).toEqual({ redirect: "/home" });
  });

  it("shows a pilot student with room the screen without the sandbox note", async () => {
    access("open");
    expect((await outcome(SafeToSpendConnectPage)).props).toEqual({ sandbox: false });
  });

  it("is not found when safe to spend is off, as before", async () => {
    config.plaidConfig.mockReturnValue(null);
    expect(await outcome(SafeToSpendConnectPage)).toEqual({ notFound: true });
  });

  it("offers nothing, and sends the student Home, when the pilot cannot be read", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { code: "08006", message: "connection failure" } });
    expect(await outcome(SafeToSpendConnectPage)).toEqual({ redirect: "/home" });
    expect(error).toHaveBeenCalledWith(expect.stringContaining("plaid_pilot_read_failed"));
  });
});

describe("Home's safe to spend card", () => {
  const home = () => HomePage({ searchParams: Promise.resolve({}) } as never);

  it("leaves the invitation out for a student outside the pilot", async () => {
    access("none");
    expect((await outcome(home)).props?.safeToSpend).toBeUndefined();
  });

  it("invites a pilot student with room, in the words for real banks", async () => {
    access("open");
    expect((await outcome(home)).props).toMatchObject({ safeToSpend: null, bankSandbox: false });
  });

  it("shows a linked bank without asking the pilot at all", async () => {
    store.loadSafeToSpend.mockResolvedValue({ ok: true, value: LINKED });
    expect((await outcome(home)).props).toMatchObject({ safeToSpend: LINKED, bankSandbox: false });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("leaves the card out, and still loads Home, when the pilot cannot be read", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "08006", message: "connection failure" } });
    expect((await outcome(home)).props?.safeToSpend).toBeUndefined();
    expect((await outcome(home)).props?.bankCannotLink).toBeNull();
  });
});

// Outside the pilot (Ben, Dec 4): Home still has a next step, chosen by the
// same rules without Link your bank, and says linking is coming.
describe("Home's next step with real banks", () => {
  const home = () => HomePage({ searchParams: Promise.resolve({}) } as never);
  beforeEach(() => {
    data.loadStudentSnapshot.mockResolvedValue({ applications: [], quiz: { kind: "quiz_unfinished" }, quizAnswered: 0 });
    data.loadNextStepData.mockResolvedValue({ budgetChecked: false, lastMonth: null, goal: null } as never);
    data.loadComingUpCards.mockResolvedValue({ cards: [], today: "2026-12-04" });
  });

  // "full" is a pilot student with no room left, for example one who linked
  // and then disconnected: Home says to ask for a new spot, since linking
  // "opening to more students" would not be true for them.
  it.each(["none", "full"])("gives a student who cannot link (%s) a next step that needs no bank, and says why", async (value) => {
    access(value);
    const props = (await outcome(home)).props;
    expect(props?.safeToSpend).toBeUndefined();
    expect(props?.bankCannotLink).toBe(value);
    expect(props?.nextStep).toMatchObject({ id: "find_a_card", action: { label: "Take the card quiz", href: "/quiz" } });
  });

  it("gives a pilot student with room Link your bank, as before, and no coming-soon line", async () => {
    access("open");
    const props = (await outcome(home)).props;
    expect(props).toMatchObject({ safeToSpend: null, bankCannotLink: null });
    expect(props?.nextStep).toMatchObject({ id: "link_bank" });
  });

  it("gives a linked student the bank's steps without asking the pilot", async () => {
    store.loadSafeToSpend.mockResolvedValue({ ok: true, value: { ...LINKED, accounts: [] } });
    const props = (await outcome(home)).props;
    expect(props).toMatchObject({ bankCannotLink: null, nextStep: { id: "check_budget" } });
    expect(rpc).not.toHaveBeenCalled();
  });

  // Anything but "open" or "full" reads as outside the pilot (lib/plaid/pilot.ts).
  it.each([[null], [""], ["OPEN"], ["open "], [42], [{ value: "open" }], ["paused"]])("an unexpected pilot answer %j never offers Link", async (value) => {
    access(value);
    const props = (await outcome(home)).props;
    expect(props).toMatchObject({ safeToSpend: undefined, bankCannotLink: "none" });
    expect((props?.nextStep as { id: string }).id).not.toBe("link_bank");
  });

  it("leaves the step and the line out when the pilot cannot be read, rather than guess", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { code: "08006", message: "connection failure" } });
    const props = (await outcome(home)).props;
    expect(props).toMatchObject({ nextStep: null, bankCannotLink: null });
  });
});

describe("the sandbox, unchanged", () => {
  beforeEach(() => config.plaidConfig.mockReturnValue(SANDBOX));

  it("offers Link to every student without asking the pilot, with the sandbox note", async () => {
    expect((await outcome(StartWelcomePage)).props?.next).toBe("/start/link-bank");
    expect((await outcome(StartLinkBankPage)).props).toEqual({ firstLogin: true, sandbox: true });
    expect((await outcome(SafeToSpendConnectPage)).props).toEqual({ sandbox: true });
    expect((await outcome(() => HomePage({ searchParams: Promise.resolve({}) } as never))).props).toMatchObject({ safeToSpend: null, bankSandbox: true });
    expect(rpc).not.toHaveBeenCalled();
  });
});
