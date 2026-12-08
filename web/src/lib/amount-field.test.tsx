// @vitest-environment jsdom
// Created with Claude Code (2026-12-05).
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { typedAmount } from "./amount-field";

function Field() {
  const [value, setValue] = useState("");
  return <input aria-label="Amount" value={value} onChange={(event) => setValue(typedAmount(event))} />;
}

const field = () => screen.getByLabelText("Amount") as HTMLInputElement;

describe("typedAmount", () => {
  it("shows the commas as the student types", () => {
    render(<Field />);
    // One digit at a time, as a keyboard sends them.
    for (const digit of "1000000") {
      fireEvent.input(field(), { target: { value: field().value + digit }, inputType: "insertText" });
    }
    expect(field().value).toBe("1,000,000");
    fireEvent.input(field(), { target: { value: field().value + "0" }, inputType: "insertText" });
    expect(field().value).toBe("10,000,000");
    fireEvent.input(field(), { target: { value: field().value.slice(0, -1) }, inputType: "deleteContentBackward" });
    fireEvent.input(field(), { target: { value: field().value.slice(0, -1) }, inputType: "deleteContentBackward" });
    expect(field().value).toBe("100,000");
  });

  it("keeps the caret beside the digit it was next to when a comma moves", () => {
    render(<Field />);
    fireEvent.change(field(), { target: { value: "12,500" } });
    field().focus();
    // The field as the browser leaves it after a keystroke, caret included.
    const type = (value: string, caret: number) =>
      fireEvent.input(field(), { target: { value, selectionStart: caret, selectionEnd: caret }, inputType: value.length > field().value.length ? "insertText" : "deleteContentBackward" });
    // A 9 typed after the 1: "19|2,500" stays "192,500", caret after the 9.
    type("192,500", 2);
    expect([field().value, field().selectionStart]).toEqual(["192,500", 2]);
    // A 3 typed after the 1: "13|92,500" becomes "1,392,500", caret after the 3.
    type("1392,500", 2);
    expect([field().value, field().selectionStart]).toEqual(["1,392,500", 3]);
    // The 3 deleted again: "1|,92,500" becomes "192,500", caret after the 1.
    type("1,92,500", 1);
    expect([field().value, field().selectionStart]).toEqual(["192,500", 1]);
  });

  it("leaves pasted commas where they were, for the field's check", () => {
    render(<Field />);
    fireEvent.input(field(), { target: { value: "12,34" }, inputType: "insertFromPaste" });
    expect(field().value).toBe("12,34");
    // Inserted whole, as a keyboard suggestion or Playwright's fill does.
    fireEvent.input(field(), { target: { value: "12,345" }, inputType: "insertText", data: "12,345" });
    expect(field().value).toBe("12,345");
    fireEvent.input(field(), { target: { value: "1,23" }, inputType: "insertText", data: "1,23" });
    expect(field().value).toBe("1,23");
    // Pasted with no commas, it is grouped like typing.
    fireEvent.input(field(), { target: { value: "1234" }, inputType: "insertFromPaste" });
    expect(field().value).toBe("1,234");
  });

  it("leaves what is not an amount as typed", () => {
    render(<Field />);
    fireEvent.change(field(), { target: { value: "abc" } });
    expect(field().value).toBe("abc");
  });
});
