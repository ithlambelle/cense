// @vitest-environment jsdom
// Created with Claude Code (2026-12-04). The questions opened from Profile's
// Budget answers row (from=account): where the last button says it goes, and
// that signing in, from a deep link or a session that expired on Save, comes
// back to them from Profile. Also that a tampered `from` never counts.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn() }),
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
const save = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client/safe-to-spend", async (importOriginal) => ({ ...(await importOriginal<object>()), saveSafeToSpendAnswers: save }));

vi.mock("server-only", () => ({}));
const requireStudent = vi.hoisted(() => vi.fn<(path: string) => Promise<{ studentId: string }>>(async () => ({ studentId: "s" })));
vi.mock("@/lib/session", () => ({ requireStudent }));
vi.mock("@/lib/plaid/config", () => ({ plaidConfig: () => ({ environment: "sandbox" }) }));
vi.mock("@/lib/plaid/store", () => ({ loadSafeToSpend: async () => ({ ok: true, value: { bills: [], setAsideCents: 0, answered: true } }) }));

import SafeToSpendSetupPage from "@/app/(app)/safe-to-spend/setup/page";
import { openedFromAccount, safeToSpendSetupPath } from "@/lib/routes";

import { SetupFlow } from "./setup-flow";

const ALL_FAMILY = (["rent", "phone", "tuition", "groceries", "car"] as const).map((bill) => ({ bill, coveredBy: "family" as const, monthlyCents: null, dueDay: null }));

afterEach(() => {
  replace.mockClear();
  save.mockReset();
  requireStudent.mockClear();
});

describe("the questions from Profile", () => {
  it("the last step's button says Save, since it returns to Profile rather than to safe to spend", async () => {
    save.mockResolvedValue({ kind: "ok", data: {} });
    render(<SetupFlow step={6} savedBills={ALL_FAMILY} savedSetAsideCents={0} answered fromAccount />);
    const button = screen.getByRole("button", { name: "Save" });
    fireEvent.click(button);
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace).toHaveBeenCalledWith("/settings");
  });

  it("the Home path still says See safe to spend", () => {
    render(<SetupFlow step={6} savedBills={ALL_FAMILY} savedSetAsideCents={0} answered />);
    expect(screen.getByRole("button", { name: "See safe to spend" })).toBeTruthy();
  });

  it("a session that expires on Save comes back to the questions opened from Profile, not the Home path", async () => {
    save.mockResolvedValue({ kind: "signed-out" });
    render(<SetupFlow step={6} savedBills={ALL_FAMILY} savedSetAsideCents={0} answered fromAccount />);
    fireEvent.click(screen.getByRole("button", { name: /./ }));
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace).toHaveBeenCalledWith("/sign-in?next=%2Fsafe-to-spend%2Fsetup%3Ffrom%3Daccount");
  });

  it("a session that expires on Save on the Home path signs in back to the questions, as before", async () => {
    save.mockResolvedValue({ kind: "signed-out" });
    render(<SetupFlow step={6} savedBills={ALL_FAMILY} savedSetAsideCents={0} answered />);
    fireEvent.click(screen.getByRole("button", { name: /./ }));
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace).toHaveBeenCalledWith("/sign-in?next=%2Fsafe-to-spend%2Fsetup");
  });

  it("a signed-out deep link to the questions from Profile signs in and comes back with from=account", async () => {
    await SafeToSpendSetupPage({ searchParams: Promise.resolve({ from: "account", step: "3" }) } as never);
    expect(requireStudent).toHaveBeenCalledWith("/safe-to-spend/setup?from=account");
  });

  it("a signed-out deep link without from=account, or with a tampered one, signs in to the plain questions", async () => {
    await SafeToSpendSetupPage({ searchParams: Promise.resolve({}) } as never);
    await SafeToSpendSetupPage({ searchParams: Promise.resolve({ from: "//evil.com" }) } as never);
    expect(requireStudent.mock.calls.map((call) => call[0])).toEqual(["/safe-to-spend/setup", "/safe-to-spend/setup"]);
  });
});

describe("the questions from Profile: guards", () => {
  it.each<[string | string[] | undefined]>([
    ["evil"],
    ["//evil.com"],
    ["https://evil.com"],
    ["ACCOUNT"],
    ["account "],
    [" account"],
    ["account%00"],
    [["account", "x"]],
    [["account", "account"]],
    [""],
    [undefined],
  ])("from=%j never counts as Profile", (from) => {
    expect(openedFromAccount(from)).toBe(false);
  });

  it("a tampered from never reaches an address: Back and Save stay inside the app", async () => {
    const page = await SafeToSpendSetupPage({ searchParams: Promise.resolve({ from: "//evil.com", step: "1" }) } as never);
    expect((page as { props: { fromAccount: boolean } }).props.fromAccount).toBe(false);
  });

  it.each([1, 2, 3, 4, 5, 6])("step %i from Profile keeps from=account on Back, and step 1 goes to Profile", (step) => {
    render(<SetupFlow step={step} savedBills={ALL_FAMILY} savedSetAsideCents={0} answered fromAccount />);
    const back = screen.getAllByRole("link")[0];
    expect(back.getAttribute("href")).toBe(step === 1 ? "/settings" : safeToSpendSetupPath(step - 1, true));
    expect(back.getAttribute("aria-label")).toBe(step === 1 ? "Back to Profile" : "Back to the last question");
  });

  it("Back without saving saves nothing", () => {
    render(<SetupFlow step={1} savedBills={ALL_FAMILY} savedSetAsideCents={0} answered fromAccount />);
    fireEvent.click(screen.getAllByRole("link")[0]);
    expect(save).not.toHaveBeenCalled();
  });

  it("a failed Save stays on the step and shows the reason", async () => {
    save.mockResolvedValue({ kind: "error", code: "data_unavailable", message: "We couldn’t save that. Try again." });
    render(<SetupFlow step={6} savedBills={ALL_FAMILY} savedSetAsideCents={0} answered fromAccount />);
    fireEvent.click(screen.getByRole("button", { name: /./ }));
    await screen.findByText("We couldn’t save that. Try again.");
    expect(replace).not.toHaveBeenCalled();
  });

  it("Save sends the answers that change safe to spend", async () => {
    save.mockResolvedValue({ kind: "ok", data: {} });
    render(<SetupFlow step={6} savedBills={ALL_FAMILY} savedSetAsideCents={0} answered fromAccount />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: /./ }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0]).toMatchObject({ setAsideCents: 2500 });
    expect(save.mock.calls[0][0].bills).toHaveLength(5);
  });
});
