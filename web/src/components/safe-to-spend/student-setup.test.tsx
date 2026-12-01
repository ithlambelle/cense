// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
const save = vi.fn().mockResolvedValue({ kind: "ok", data: null });
vi.mock("@/lib/api-client/safe-to-spend", async original => ({ ...(await original<object>()), saveSafeToSpendAnswers: (...args: unknown[]) => save(...args) }));
import { SetupFlow } from "./setup-flow";
const bills = ["rent", "phone", "tuition", "groceries", "car"].map(bill => ({ bill, coveredBy: "none", monthlyCents: null, dueDay: null })) as Parameters<typeof SetupFlow>[0]["savedBills"];
describe("student money questions", () => {
 it("never asks for a grocery due date", () => { render(<SetupFlow step={4} savedBills={bills} savedSetAsideCents={0} answered studentOptions />); fireEvent.click(screen.getByRole("button", { name: "I pay it" })); expect(screen.queryByLabelText("Due on day")).toBeNull(); expect(screen.getByLabelText("Your groceries each month")).toBeTruthy(); });
 it("saves the normalized monthly amount through the existing API", async () => {
  render(<SetupFlow step={6} savedBills={bills} savedSetAsideCents={0} answered studentOptions />);
  fireEvent.change(screen.getByLabelText("Amount to save"), { target: { value: "1200" } });
  fireEvent.change(screen.getByLabelText("How often?"), { target: { value: "yearly" } });
  fireEvent.click(screen.getByRole("button", { name: "See safe to spend" }));
  await waitFor(() => expect(save).toHaveBeenCalledWith({ bills, setAsideCents: 10000 }));
 });
});

it("saves ongoing groceries and transit without inventing payment days", async () => {
 save.mockClear();
 const ongoing = bills.map(b => b.bill === "groceries" || b.bill === "car" ? {...b, coveredBy: "me" as const, monthlyCents: 20000, dueDay: null} : b);
 render(<SetupFlow step={6} savedBills={ongoing} savedSetAsideCents={0} answered studentOptions />);
 fireEvent.click(screen.getByRole("button", {name: "See safe to spend"}));
 await waitFor(() => expect(save).toHaveBeenCalledWith({bills: ongoing, setAsideCents: 0}));
});
it("labels transport's fixed payment day as optional", () => {
 render(<SetupFlow step={5} savedBills={bills} savedSetAsideCents={0} answered studentOptions />);
 fireEvent.click(screen.getByRole("button", {name: "I pay for a car or public transit"}));
 expect(screen.getByLabelText("Payment day (optional)")).toBeTruthy();
});
