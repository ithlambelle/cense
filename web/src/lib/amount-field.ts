// Created with Claude Code (2026-12-05). Commas in every amount field as the
// student types (Ben, Dec 5: "once I get to the thousands, once I get to the
// millions ... that should just happen by formatting").
import type { ChangeEvent } from "react";

import { groupTypedDollars } from "@/lib/money";

// The text of an amount field after a keystroke, with its commas put back in
// (groupTypedDollars). Use it as the field's onChange value:
//   onChange={(event) => setAmount(typedAmount(event))}
// It writes the field itself first and puts the caret back beside the same
// digit, so typing or deleting in the middle of "12,500" does not throw the
// caret to the end, and React's re-render finds nothing left to change.
//
// Commas already in the text are moved only while the student types or
// deletes one character at a time. Text pasted or filled in whole with commas
// of its own is left as it is, so "12,34" is refused by the field's check
// rather than read as $1,234.
export function typedAmount(event: ChangeEvent<HTMLInputElement>): string {
  const input = event.currentTarget;
  const typed = input.value;
  const grouped = groupTypedDollars(typed);
  if (grouped === typed) return typed;
  // One character typed, or a delete. A paste, an autofill or a whole value
  // inserted at once (a keyboard suggestion, a test's fill) is not.
  const { inputType = "", data = null } = event.nativeEvent as Partial<InputEvent>;
  const keystroke = (inputType === "insertText" && (data ?? "").length <= 1) || inputType.startsWith("deleteContent");
  if (typed.includes(",") && !keystroke) return typed;
  // How many characters other than commas sit before the caret.
  const caret = input.selectionStart ?? typed.length;
  const before = typed.slice(0, caret).replace(/,/g, "").length;
  let at = 0;
  for (let seen = 0; at < grouped.length && seen < before; at++) {
    if (grouped[at] !== ",") seen++;
  }
  input.value = grouped;
  if (input.ownerDocument.activeElement === input) input.setSelectionRange(at, at);
  return grouped;
}
