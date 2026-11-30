// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { IncomeEntry } from "./income-entry";
it("submits only a band choice, never the typed exact number", () => {
 const choose = vi.fn(); render(<IncomeEntry onChoose={choose} pending={false} />);
 fireEvent.change(screen.getByLabelText("Yearly income before taxes"), { target: { value: "12,345.67" } });
 fireEvent.click(screen.getByRole("button", { name: "Use this income range" }));
 expect(choose).toHaveBeenCalledExactlyOnceWith("5k-to-15k");
});
