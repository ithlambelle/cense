import { describe, expect, it } from "vitest";

import { saveSafeToSpendAnswersSchema, safeToSpendFromRows, safeToSpendSchema } from "./safe-to-spend";

const BILLS = [
  { bill: "rent", coveredBy: "me", monthlyCents: 65_000, dueDay: 31 },
  { bill: "phone", coveredBy: "split", monthlyCents: 4_000, dueDay: 31 },
  { bill: "tuition", coveredBy: "family", monthlyCents: null, dueDay: null },
  { bill: "groceries", coveredBy: "none", monthlyCents: null, dueDay: null },
  { bill: "car", coveredBy: "none", monthlyCents: null, dueDay: null },
];

describe("saveSafeToSpendAnswersSchema", () => {
  it("takes one answer per bill and a set-aside", () => {
    expect(saveSafeToSpendAnswersSchema.safeParse({ bills: BILLS, setAsideCents: 5_000 }).success).toBe(true);
  });

  it("needs an amount for me and split, and none for family or not applicable", () => {
    const missing = BILLS.map((b) => (b.bill === "rent" ? { ...b, monthlyCents: null } : b));
    const extra = BILLS.map((b) => (b.bill === "tuition" ? { ...b, monthlyCents: 100 } : b));
    expect(saveSafeToSpendAnswersSchema.safeParse({ bills: missing, setAsideCents: 0 }).success).toBe(false);
    expect(saveSafeToSpendAnswersSchema.safeParse({ bills: extra, setAsideCents: 0 }).success).toBe(false);
  });

  it("needs a due day for a monthly bill the student pays, and none for tuition", () => {
    const noDay = BILLS.map((b) => (b.bill === "rent" ? { ...b, dueDay: null } : b));
    const tuitionDay = BILLS.map((b) => (b.bill === "tuition" ? { ...b, coveredBy: "me", monthlyCents: 100, dueDay: 5 } : b));
    const tuitionNoDay = BILLS.map((b) => (b.bill === "tuition" ? { ...b, coveredBy: "me", monthlyCents: 100 } : b));
    expect(saveSafeToSpendAnswersSchema.safeParse({ bills: noDay, setAsideCents: 0 }).success).toBe(false);
    expect(saveSafeToSpendAnswersSchema.safeParse({ bills: tuitionDay, setAsideCents: 0 }).success).toBe(false);
    expect(saveSafeToSpendAnswersSchema.safeParse({ bills: tuitionNoDay, setAsideCents: 0 }).success).toBe(true);
  });

  it("refuses a missing or repeated bill, a negative or huge amount, and unknown fields", () => {
    const repeated = BILLS.map((b) => (b.bill === "car" ? { ...b, bill: "rent" } : b));
    for (const body of [
      { bills: BILLS.slice(1), setAsideCents: 0 },
      { bills: repeated, setAsideCents: 0 },
      { bills: BILLS, setAsideCents: -1 },
      { bills: BILLS, setAsideCents: 10_000_001 },
      { bills: BILLS, setAsideCents: 1.5 },
      { bills: BILLS, setAsideCents: 0, note: "hi" },
      { bills: BILLS.map((b) => ({ ...b, extra: true })), setAsideCents: 0 },
    ]) {
      expect(saveSafeToSpendAnswersSchema.safeParse(body).success).toBe(false);
    }
  });
});

const BANK = "11111111-1111-4111-8111-111111111111";
const BANK_2 = "22222222-2222-4222-8222-222222222222";
const bankRow = (overrides: Partial<{ id: string; institution_name: string; status: string; linked_at: string; refreshed_at: string | null; bank_update_at: string | null }> = {}) => ({
  id: BANK,
  institution_name: "First Platypus Bank",
  status: "active",
  linked_at: "2026-10-25T16:00:00+00:00",
  refreshed_at: "2026-10-25T16:00:01+00:00",
  bank_update_at: null,
  ...overrides,
});
const account = (overrides: Partial<{ bank_id: string; position: number; account_id: string | null; name: string; mask: string | null; kind: string; subtype: string | null; balance_cents: number | string; counted: boolean | null }>) => ({
  bank_id: BANK,
  position: 0,
  account_id: "acc",
  name: "Account",
  mask: null,
  kind: "cash",
  subtype: "checking",
  balance_cents: 0,
  counted: true,
  ...overrides,
});

describe("safeToSpendFromRows", () => {
  it("orders accounts, reads bigint strings and works out the sum", () => {
    const result = safeToSpendFromRows(
      { linked_at: "2026-10-25T16:00:00+00:00", set_aside_cents: "5000", answered_at: "2026-10-25T16:01:00+00:00" },
      [bankRow()],
      [
        account({ position: 1, account_id: "acc-card", name: "Plaid Credit Card", mask: "3333", kind: "card", subtype: "credit card", balance_cents: "31000", counted: null }),
        account({ position: 0, account_id: "acc-chk", name: "Plaid Checking", mask: "0000", balance_cents: 124000 }),
      ],
      BILLS.map((b) => ({ bill: b.bill, covered_by: b.coveredBy, monthly_cents: b.monthlyCents === null ? null : String(b.monthlyCents), due_day: b.dueDay })),
      "2026-10-25",
    );
    expect(result.accounts.map((a) => a.name)).toEqual(["Plaid Checking", "Plaid Credit Card"]);
    expect(result).toMatchObject({ answered: true, cashCents: 124_000, cardCents: 31_000, billsCents: 69_000, setAsideCents: 5_000, dailyCents: 633 });
    expect(result.refreshedAt).toBe("2026-10-25T16:00:01.000Z");
    expect(result.institutionName).toBe("First Platypus Bank");
    expect(safeToSpendSchema.safeParse(result).success).toBe(true);
  });

  it("adds up counted accounts at every bank and every card, and leaves out what the student does not count", () => {
    const result = safeToSpendFromRows(
      { linked_at: "2026-10-25T16:00:00+00:00", set_aside_cents: 0, answered_at: null },
      [bankRow(), bankRow({ id: BANK_2, institution_name: "Wealthfront", linked_at: "2026-12-01T10:00:00+00:00" })],
      [
        account({ bank_id: BANK_2, account_id: "wf", name: "Cash", kind: "cash", subtype: "cash management", balance_cents: 1_550_000, counted: false }),
        account({ bank_id: BANK, account_id: "chk", name: "Checking", balance_cents: 100_000 }),
        account({ bank_id: BANK, position: 1, account_id: "sav", name: "Savings", kind: "other", subtype: "savings", balance_cents: 50_000, counted: true }),
        account({ bank_id: BANK_2, position: 1, account_id: "card", name: "Card", kind: "card", subtype: "credit card", balance_cents: 30_000, counted: null }),
      ],
      [],
      "2026-10-25",
    );
    expect(result.banks.map((bank) => bank.institutionName)).toEqual(["First Platypus Bank", "Wealthfront"]);
    expect(result.accounts.map((a) => a.accountId)).toEqual(["chk", "sav", "wf", "card"]);
    expect(result).toMatchObject({ cashCents: 150_000, cardCents: 30_000, leftCents: 120_000 });
    expect(safeToSpendSchema.safeParse(result).success).toBe(true);
  });

  it("shows the worst bank's status, the oldest read and the newest notice", () => {
    const result = safeToSpendFromRows(
      { linked_at: "2026-10-25T16:00:00+00:00", set_aside_cents: 0, answered_at: null },
      [
        bankRow({ refreshed_at: "2026-12-01T10:00:00+00:00", bank_update_at: "2026-12-01T09:00:00+00:00" }),
        bankRow({ id: BANK_2, status: "reconnect_needed", linked_at: "2026-11-01T00:00:00+00:00", refreshed_at: "2026-11-30T10:00:00+00:00", bank_update_at: "2026-12-02T09:00:00+00:00" }),
      ],
      [],
      [],
    );
    expect(result).toMatchObject({ status: "reconnect_needed", refreshedAt: "2026-11-30T10:00:00.000Z", bankUpdateAt: "2026-12-02T09:00:00+00:00" });
    const unread = safeToSpendFromRows({ linked_at: "2026-10-25T16:00:00+00:00", set_aside_cents: 0, answered_at: null }, [bankRow(), bankRow({ id: BANK_2, refreshed_at: null })], [], []);
    expect(unread.refreshedAt).toBeNull();
  });

  it("preserves database timestamp precision for clearing a bank notice", () => {
    const timestamp = "2026-10-25T16:00:00.123456+00:00";
    const result = safeToSpendFromRows(
      { linked_at: timestamp, set_aside_cents: 0, answered_at: null },
      [bankRow({ linked_at: timestamp, refreshed_at: null, bank_update_at: timestamp })], [], [],
    );
    expect(result.bankUpdateAt).toBe(timestamp);
    expect(result.banks[0].bankUpdateAt).toBe(timestamp);
  });

  it("preserves microseconds in the link generation used by atomic inference", () => {
    const linkedAt = "2026-11-30T14:00:00.123456+00:00";
    const result = safeToSpendFromRows({ linked_at: linkedAt, set_aside_cents: 0, answered_at: null }, [bankRow({ refreshed_at: null })], [], []);
    // initialize_safe_to_spend_answers compares this to PostgreSQL's stored
    // generation. Millisecond rounding makes every fresh link look stale.
    expect(result.linkedAt).toBe(linkedAt);
    expect(safeToSpendSchema.safeParse(result).success).toBe(true);
  });

  it("with v2's inputs, carries the plan and shows its number; without them, today's model", () => {
    const rows: [...Parameters<typeof safeToSpendFromRows>] = [
      { linked_at: "2026-10-25T16:00:00+00:00", set_aside_cents: "5000", answered_at: "2026-10-25T16:01:00+00:00" },
      [bankRow()],
      [account({ account_id: "chk", name: "Checking", balance_cents: 62_000 })],
      [{ bill: "rent", covered_by: "me", monthly_cents: "50000", due_day: 1 }, { bill: "phone", covered_by: "me", monthly_cents: 4_000, due_day: 15 }],
      "2026-12-04",
    ];
    const v1 = safeToSpendFromRows(...rows);
    expect(v1.plan).toBeUndefined();
    const v2 = safeToSpendFromRows(rows[0], rows[1], rows[2], rows[3], rows[4], {
      income: [{ name: "Campus cafe", familySupport: false, amountCents: 50_000, cadence: "biweekly", nextDate: "2026-12-11" }],
      incomeRead: "ok",
      spentThisMonthCents: 2_000,
    });
    // Maya (plan.test.ts): (1,000 − 540 − 50) = $410 a month, all of it
    // December's spending money; ÷ 31 = $13.22 a day. $20 spent by Dec 4:
    // (41,000 − 2,000) ÷ 28 days left = 1,392.9 → 1,392¢ (Ben, Dec 7: money not spent rolls over).
    expect(v2.dailyCents).toBe(1_392);
    expect(v2.plan).toMatchObject({ model: "v2", dailyCents: 1_392, limitedBy: "pace", leftMonthlyCents: 41_000, paceDailyCents: 1_322, rollover: { monthSpendingCents: 41_000, leftCents: 39_000, daysLeft: 28 } });
    // The old sum's fields stay as they were for anything still reading them.
    expect(v2).toMatchObject({ cashCents: v1.cashCents, leftCents: v1.leftCents, days: 30 });
    expect(safeToSpendSchema.safeParse(v2).success).toBe(true);
  });

  it("is not answered until the questions are saved", () => {
    const result = safeToSpendFromRows(
      { linked_at: "2026-10-25T16:00:00Z", set_aside_cents: 0, answered_at: null },
      [bankRow({ status: "reconnect_needed", refreshed_at: null })],
      [],
      [],
    );
    expect(result).toMatchObject({ answered: false, status: "reconnect_needed", bills: [], dailyCents: 0, refreshedAt: null });
  });
});
