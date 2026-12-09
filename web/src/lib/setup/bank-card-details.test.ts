// Created with Claude Code (2026-12-09). The rules the payment reminder
// screen follows for a card's days from its bank: what a field starts on,
// what is said under it, and when the screen opens on "Check your card's
// dates". Table-tested so every state the screen can be in is named.
import { describe, expect, it } from "vitest";

import { bankDayNote, bankLimitToShow, bankToCheck, checkIntro, checkRows, dayLine, startingDay, type BankCardDetails } from "./bank-card-details";

const BANK: BankCardDetails = { statementClosingDay: 18, paymentDueDay: 12, creditLimitCents: null };
const ON = { paymentDue: true, statementClosing: true };
const NONE = { statementClosingDay: null, paymentDueDay: null };

describe("startingDay", () => {
  it.each([
    { saved: null, bank: null, starts: "" },
    { saved: null, bank: 12, starts: "12" },
    // A saved day is the student's: the bank never replaces it.
    { saved: 9, bank: 12, starts: "9" },
    { saved: 9, bank: null, starts: "9" },
  ])("saved $saved, bank $bank: $starts", ({ saved, bank, starts }) => {
    expect(startingDay(saved, bank)).toBe(starts);
  });
});

describe("dayLine", () => {
  it("reads a day back as a day of the month, and says when it is the bank's", () => {
    expect(dayLine(11, false)).toBe("Day 11 each month");
    expect(dayLine(18, true)).toBe("Day 18 each month, from your bank");
  });
});

describe("bankDayNote", () => {
  it.each([
    { value: "12", bank: 12, note: "match" },
    { value: " 12 ", bank: 12, note: "match" },
    { value: "9", bank: 12, note: "offer" },
    // Emptied or mistyped: the bank's day is still on offer.
    { value: "", bank: 12, note: "offer" },
    { value: "11/22", bank: 12, note: "offer" },
    { value: "12", bank: null, note: null },
    { value: "", bank: null, note: null },
  ])("field '$value', bank $bank: $note", ({ value, bank, note }) => {
    expect(bankDayNote(value, bank)).toBe(note);
  });
});

describe("bankLimitToShow", () => {
  it.each([
    { saved: null, bank: 50000, shown: 50000 },
    { saved: 50000, bank: 50000, shown: 50000 },
    // The student's own limit stays, and the bank's is not put beside it.
    { saved: 30000, bank: 50000, shown: null },
    { saved: null, bank: null, shown: null },
    { saved: 30000, bank: null, shown: null },
  ])("saved $saved, bank $bank: $shown", ({ saved, bank, shown }) => {
    expect(bankLimitToShow(saved, bank)).toBe(shown);
  });
});

describe("bankToCheck", () => {
  const opens = (over: Partial<Parameters<typeof bankToCheck>[0]> = {}) =>
    bankToCheck({ saved: NONE, bank: BANK, confirmed: false, choices: ON, ...over }) !== null;

  it.each([
    { name: "no days saved, the bank gives both", over: {}, check: true },
    { name: "the days saved are the bank's (filled in on refresh)", over: { saved: { statementClosingDay: 18, paymentDueDay: 12 } }, check: true },
    { name: "one day saved, the same as the bank's", over: { saved: { statementClosingDay: 18, paymentDueDay: null } }, check: true },
    { name: "no answer from the bank", over: { bank: null }, check: false },
    { name: "the bank gives no statement day", over: { bank: { ...BANK, statementClosingDay: null } }, check: false },
    { name: "the bank gives no due day", over: { bank: { ...BANK, paymentDueDay: null } }, check: false },
    { name: "the student typed a different due day", over: { saved: { statementClosingDay: 18, paymentDueDay: 9 } }, check: false },
    { name: "the student typed a different statement day", over: { saved: { statementClosingDay: 14, paymentDueDay: null } }, check: false },
    { name: "the reminders were saved before", over: { confirmed: true }, check: false },
    { name: "the due-date email is off", over: { choices: { paymentDue: false, statementClosing: true } }, check: false },
    { name: "the statement email is off", over: { choices: { paymentDue: true, statementClosing: false } }, check: false },
  ])("$name: $check", ({ over, check }) => {
    expect(opens(over)).toBe(check);
  });

  it("answers the bank's own days and limit", () => {
    expect(bankToCheck({ saved: NONE, bank: { ...BANK, creditLimitCents: 50000 }, confirmed: false, choices: ON })).toEqual({
      statementClosingDay: 18,
      paymentDueDay: 12,
      creditLimitCents: 50000,
    });
  });
});

describe("checkRows", () => {
  const days = { ...BANK, statementClosingDay: 18, paymentDueDay: 12 };

  it("lists the two days in the frame's words, and no limit when the bank gave none", () => {
    expect(checkRows(days, null)).toEqual([
      { title: "Statement closes", detail: "Day 18 each month, from your bank" },
      { title: "Payment due", detail: "Day 12 each month, from your bank" },
    ]);
  });

  it("adds the bank's limit beside no saved limit or the same one, never beside a different one", () => {
    const withLimit = { ...days, creditLimitCents: 50000 };
    expect(checkRows(withLimit, null)[2]).toEqual({ title: "Credit limit", detail: "$500, from your bank" });
    expect(checkRows(withLimit, 50000)).toHaveLength(3);
    expect(checkRows(withLimit, 30000)).toHaveLength(2);
  });
});

describe("checkIntro", () => {
  it("names the card's brand when the catalog has it", () => {
    expect(checkIntro("Discover")).toBe("We found your Discover card at your bank and filled in its dates. Once they look right, your reminders turn on.");
    expect(checkIntro(null)).toBe("We found your card at your bank and filled in its dates. Once they look right, your reminders turn on.");
  });
});
