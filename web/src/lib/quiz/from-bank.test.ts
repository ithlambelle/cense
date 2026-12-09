// Created with Claude Code (2026-12-08).
import { describe, expect, it } from "vitest";

import { annualIncomeCents, fromBankChoiceId, fromBankNote, incomeChoiceId } from "./from-bank";
import { QUESTIONS } from "./questions";

const question = (field: string) => QUESTIONS.find((entry) => entry.field === field)!;

describe("annualIncomeCents", () => {
  it("counts paychecks in a year, not in the shortest month", () => {
    // The judge account: $612.50 every two weeks.
    expect(annualIncomeCents([{ cadence: "biweekly", amountCents: 61_250 }])).toBe(1_592_500);
    expect(annualIncomeCents([{ cadence: "weekly", amountCents: 10_000 }])).toBe(520_000);
    expect(annualIncomeCents([{ cadence: "semimonthly", amountCents: 10_000 }])).toBe(240_000);
    expect(annualIncomeCents([{ cadence: "monthly", amountCents: 10_000 }])).toBe(120_000);
  });

  it("adds every stream, and is null when none was found", () => {
    expect(annualIncomeCents([{ cadence: "monthly", amountCents: 20_000 }, { cadence: "weekly", amountCents: 5_000 }])).toBe(500_000);
    expect(annualIncomeCents([])).toBeNull();
    expect(annualIncomeCents([{ cadence: "monthly", amountCents: -500 }])).toBeNull();
  });
});

describe("incomeChoiceId", () => {
  it("uses the labels' $5k and $15k lines, and never says None for pay not found", () => {
    expect(incomeChoiceId(null)).toBeNull();
    expect(incomeChoiceId(0)).toBeNull();
    expect(incomeChoiceId(499_999)).toBe("under-5k");
    expect(incomeChoiceId(500_000)).toBe("5k-to-15k");
    expect(incomeChoiceId(1_500_000)).toBe("5k-to-15k");
    expect(incomeChoiceId(1_500_001)).toBe("over-15k");
  });

  it("names a choice the income question has", () => {
    const ids = question("incomeBand").choices.map((choice) => choice.id);
    for (const cents of [100_000, 1_000_000, 2_000_000]) expect(ids).toContain(incomeChoiceId(cents));
  });
});

describe("fromBankChoiceId", () => {
  const bank = { annualIncomeCents: 1_592_500, hasCard: true };

  it("picks income from the bank only while none is saved", () => {
    expect(fromBankChoiceId(question("incomeBand"), {}, bank)).toBe("over-15k");
    expect(fromBankChoiceId(question("incomeBand"), { incomeBand: "none" }, bank)).toBeNull();
    expect(fromBankChoiceId(question("incomeBand"), {}, null)).toBeNull();
    expect(fromBankChoiceId(question("incomeBand"), {}, { annualIncomeCents: null, hasCard: true })).toBeNull();
  });

  it("never picks credit history or any other answer for the student", () => {
    for (const entry of QUESTIONS.filter((item) => item.field !== "incomeBand")) expect(fromBankChoiceId(entry, {}, bank)).toBeNull();
  });
});

describe("fromBankNote", () => {
  it("says the pay found, roughly, and the card found", () => {
    const bank = { annualIncomeCents: 1_592_500, hasCard: true };
    expect(fromBankNote(question("incomeBand"), bank)).toBe("From your bank: about $15,900 a year.");
    expect(fromBankNote(question("standing"), bank)).toBe("From your bank: you have a credit card.");
    expect(fromBankNote(question("under21"), bank)).toBeNull();
    expect(fromBankNote(question("canDeposit"), bank)).toBeNull();
  });

  it("says nothing the bank did not show", () => {
    const none = { annualIncomeCents: null, hasCard: false };
    expect(fromBankNote(question("incomeBand"), none)).toBeNull();
    expect(fromBankNote(question("standing"), none)).toBeNull();
    expect(fromBankNote(question("incomeBand"), null)).toBeNull();
  });
});
