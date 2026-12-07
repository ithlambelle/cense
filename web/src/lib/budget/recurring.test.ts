import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { detectRecurringTransactions, namesInstitution, type RecurringTransaction } from "./recurring";

function series(dates: string[], overrides: Partial<RecurringTransaction> = {}): RecurringTransaction[] {
  return dates.map((posted_on) => ({
    transaction_id: `${overrides.account_id ?? "checking"}:${overrides.merchant_name ?? "Internet"}:${overrides.amount_cents ?? 5000}:${posted_on}`,
    account_id: "checking", posted_on, amount_cents: 5000, pending: false,
    category: "GENERAL_SERVICES", merchant_name: "Internet", ...overrides,
  }));
}

describe("recurring transaction suggestions", () => {
  it("preserves the calendar anchor across February and estimates the median bill", () => {
    const rows = series(["2026-01-31", "2026-02-28", "2026-03-31"]);
    rows[0].amount_cents = 4900;
    rows[2].amount_cents = 5200;
    expect(detectRecurringTransactions(rows.reverse(), "2026-04-04")).toMatchObject([
      { name: "Internet", kind: "bill", cadence: "monthly", amountCents: 5000, nextDate: "2026-04-30", occurrences: 3 },
    ]);
  });

  it("uses Plaid's sign convention and separates weekly bills from biweekly wages", () => {
    const bills = series(["2026-10-23", "2026-10-30", "2026-11-06"]);
    const pay = series(["2026-10-09", "2026-10-23", "2026-11-06"], { merchant_name: "Campus payroll", category: "INCOME", amount_cents: -32500 });
    expect(detectRecurringTransactions([...bills, ...pay], "2026-11-11")).toMatchObject([
      { kind: "bill", cadence: "weekly", nextDate: "2026-11-13" },
      { kind: "income", cadence: "biweekly", nextDate: "2026-11-20", amountCents: 32500 },
    ]);
  });

  it.each([
    {
      dates: ["2026-08-01", "2026-08-15", "2026-09-01", "2026-09-15", "2026-10-01", "2026-10-15"],
      asOf: "2026-10-16", paydayDays: [1, 15], nextDate: "2026-11-01",
    },
    {
      dates: ["2026-09-01", "2026-09-15", "2026-10-01", "2026-10-15"],
      asOf: "2026-10-16", paydayDays: [1, 15], nextDate: "2026-11-01",
    },
    {
      dates: ["2026-01-15", "2026-01-31", "2026-02-13", "2026-02-28", "2026-03-15", "2026-03-29"],
      asOf: "2026-04-01", paydayDays: [15, "last"], nextDate: "2026-04-15",
    },
  ])("recognizes calendar paydays $paydayDays, including early deposits", ({ dates, asOf, paydayDays, nextDate }) => {
    expect(detectRecurringTransactions(series(dates, { category: "INCOME", amount_cents: -32500 }), asOf))
      .toMatchObject([{ cadence: "semimonthly", paydayDays, nextDate }]);
  });

  it.each([
    { dates: ["2026-07-10", "2026-07-24", "2026-08-07", "2026-08-21", "2026-09-04", "2026-09-18", "2026-10-02"], asOf: "2026-10-03", cadence: "biweekly" },
    { dates: ["2026-09-11", "2026-09-18", "2026-09-25", "2026-10-02"], asOf: "2026-10-03", cadence: "weekly" },
    { dates: ["2026-07-15", "2026-08-15", "2026-09-15", "2026-10-15"], asOf: "2026-10-16", cadence: "monthly" },
  ])("keeps $cadence income on its existing schedule", ({ dates, asOf, cadence }) => {
    expect(detectRecurringTransactions(series(dates, { category: "INCOME", amount_cents: -32500 }), asOf))
      .toMatchObject([{ cadence }]);
  });

  it("keeps an internal key stable across runs and normalizes merchant casing and spaces", () => {
    const rows = series(["2026-07-03", "2026-08-03", "2026-09-03", "2026-10-03"], { merchant_name: "City Internet" });
    rows[1].merchant_name = " city  internet ";
    rows[2].merchant_name = "CITY INTERNET";
    const before = detectRecurringTransactions(rows.slice(0, 3), "2026-09-04");
    const after = detectRecurringTransactions(rows.slice(1), "2026-10-04");
    expect(before).toHaveLength(1);
    expect(after).toHaveLength(1);
    expect(after[0].key).toBe(before[0].key);
  });

  it("does not treat pending rows, refunds, transfers, loan payments, or duplicate IDs as evidence", () => {
    const dates = ["2026-09-03", "2026-10-03", "2026-11-03"];
    const inputs = [
      ...series(dates, { pending: true }),
      ...series(dates, { merchant_name: "Refund", amount_cents: -5000 }),
      ...series(dates, { merchant_name: "Transfer", category: "TRANSFER_OUT" }),
      ...series(dates, { merchant_name: "Payment", category: "LOAN_PAYMENTS" }),
      ...series(dates, { merchant_name: "Duplicate", transaction_id: "same-id" }),
    ];
    expect(detectRecurringTransactions(inputs, "2026-11-11")).toEqual([]);
  });

  it("suggests named family support but excludes matched transfers and payment-app cash-outs", () => {
    const dates = ["2026-09-03", "2026-10-03", "2026-11-03"];
    const transfer = { category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_OTHER_TRANSFER_IN" };
    const inputs = [
      ...series(dates, { ...transfer, merchant_name: "Zelle from Ana", amount_cents: -15000 }),
      ...series(dates, { ...transfer, merchant_name: "Bank move", amount_cents: -10000 }),
      ...series(["2026-09-01", "2026-10-01", "2026-11-01"], {
        account_id: "savings", category: "TRANSFER_OUT", amount_cents: 10000,
      }),
      ...series(dates, { ...transfer, merchant_name: "Venmo Cash-Out", amount_cents: -25000 }),
      ...series(dates, { ...transfer, category_detailed: "TRANSFER_IN_ACCOUNT_TRANSFER", amount_cents: -30000 }),
      ...series(dates, { ...transfer, category_detailed: "TRANSFER_IN_TRANSFER_IN_FROM_APPS", amount_cents: -35000 }),
    ];
    expect(detectRecurringTransactions(inputs, "2026-11-11")).toMatchObject([
      { name: "Zelle from Ana", kind: "income", familySupport: true, amountCents: 15000 },
    ]);
  });

  it("recognizes recurring family support from bank descriptions without grouping by app or reference number", () => {
    const dates = ["2026-09-03", "2026-10-03", "2026-11-03"];
    const incoming = { category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_TRANSFER_IN_FROM_APPS", merchant_name: null };
    const payments = (sender: string, amount_cents: number) => series(dates, { ...incoming, amount_cents })
      .map((row, index) => ({
        ...row,
        transaction_id: `${sender}-${index}`,
        category_detailed: index === 1 ? "TRANSFER_IN_ACCOUNT_TRANSFER" : incoming.category_detailed,
        description: `ZELLE PAYMENT FROM ${sender} CONF# TEST${index}`,
      }));

    const candidates = detectRecurringTransactions([
      ...payments("DANA EXAMPLE", -15000),
      ...payments("TAYLOR EXAMPLE", -15000),
    ], "2026-11-11");
    expect(candidates).toMatchObject(Array.from({ length: 2 }, () => ({
      name: "Family support", kind: "income", familySupport: true, cadence: "monthly", amountCents: 15000, occurrences: 3,
    })));
    expect(new Set(candidates.map(({ key }) => key)).size).toBe(2);
  });

  it("never counts the student's own money from an unlinked bank as family money, and keeps a parent's Zelle (D34)", () => {
    const dates = ["2026-09-02", "2026-10-02", "2026-11-02"];
    const incoming = { category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_ACCOUNT_TRANSFER", merchant_name: null };
    const from = (description: string, amount_cents: number, overrides: Partial<RecurringTransaction> = {}) =>
      series(dates, { ...incoming, amount_cents, ...overrides }).map((row, index) => ({ ...row, transaction_id: `${description}-${index}`, description: `${description} CONF# ${index}` }));
    const candidates = detectRecurringTransactions([
      // The student's own accounts at banks Cense cannot see: never income.
      ...from("ONLINE TRANSFER FROM ALLY BANK SAVINGS", -40000),
      ...from("TRANSFER FROM CHASE", -41000),
      ...from("ONLINE TRANSFER FROM MARCUS SAVINGS", -42000),
      ...from("EXTERNAL TRANSFER FROM WEALTHFRONT", -43000),
      ...from("ACH FROM NAVY FEDERAL CREDIT UNION", -44000),
      ...from("XFER FROM SCHWAB BROKERAGE", -45000),
      // Plaid's merchant name naming a bank, with no description sender.
      ...series(dates, { ...incoming, category_detailed: "TRANSFER_IN_OTHER_TRANSFER_IN", merchant_name: "Capital One", amount_cents: -46000 }),
      // People, including first names that are also bank names: family money.
      ...from("ZELLE PAYMENT FROM JANE DOE", -15000),
      ...from("ZELLE PAYMENT FROM MARCUS JOHNSON", -16000),
      ...from("ZELLE PAYMENT FROM CHASE MILLER", -17000),
    ], "2026-11-11");
    expect(candidates.map(({ amountCents, familySupport }) => [amountCents, familySupport]).sort()).toEqual([
      [15000, true],
      [16000, true],
      [17000, true],
    ]);
  });

  it("reads a bank's name from the sender only, never a person's", () => {
    expect(namesInstitution("ALLY BANK SAVINGS")).toBe(true);
    expect(namesInstitution("CHASE")).toBe(true);
    expect(namesInstitution("ALLY SAV 1234")).toBe(true);
    expect(namesInstitution("TD")).toBe(true);
    expect(namesInstitution("FIDELITY INVESTMENTS")).toBe(true);
    expect(namesInstitution("CHASE MILLER")).toBe(false);
    expect(namesInstitution("MARCUS JOHNSON")).toBe(false);
    expect(namesInstitution("DAVID ROSS")).toBe(false);
  });

  it("is lenient only when asked, and only for income: bank findings and bills keep the strict schedule", () => {
    // Biweekly pay with one paycheck skipped, and a bill with one month skipped.
    const skipped = ["2026-08-21", "2026-09-04", "2026-09-18", "2026-10-16", "2026-10-30", "2026-11-13"];
    const pay = series(skipped, { category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: "Campus Cafe", amount_cents: -50000 });
    const bill = series(["2026-07-05", "2026-08-05", "2026-10-05", "2026-11-05"], { merchant_name: "Gym", amount_cents: 3000 });
    expect(detectRecurringTransactions([...pay, ...bill], "2026-11-20")).toEqual([]);
    expect(detectRecurringTransactions([...pay, ...bill], "2026-11-20", { lenientIncome: true })).toMatchObject([{ kind: "income", cadence: "biweekly", nextDate: "2026-11-27" }]);
  });

  // Audit of #191: a surname that is also a bank's name is a person (D34),
  // often the student's own family; brands that are never names count anywhere.
  it("reads a parent named Schwab, Santander or Varo as a person, and Acorns, Coinbase, M1 or Marcus as institutions", () => {
    for (const person of ["DAVID SCHWAB", "MARIA SANTANDER", "LUIS VARO"]) expect(namesInstitution(person), person).toBe(false);
    for (const bank of ["SCHWAB", "XFER SCHWAB", "SANTANDER", "VARO", "CHARLES SCHWAB", "SANTANDER BANK", "VARO BANK"]) expect(namesInstitution(bank), bank).toBe(true);
    for (const bank of ["ACORNS", "COINBASE", "M1 FINANCE", "MARCUS BY GOLDMAN"]) expect(namesInstitution(bank), bank).toBe(true);
    const dates = ["2026-09-02", "2026-10-02", "2026-11-02"];
    const rows = series(dates, { category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_ACCOUNT_TRANSFER", merchant_name: null, amount_cents: -30000 })
      .map((row, index) => ({ ...row, transaction_id: `schwab-${index}`, description: "ZELLE PAYMENT FROM DAVID SCHWAB" }));
    expect(detectRecurringTransactions(rows, "2026-11-11")).toMatchObject([{ kind: "income", familySupport: true }]);
  });

  it("rejects cash-outs, own account descriptions and matched linked-account transfers", () => {
    const dates = ["2026-09-03", "2026-10-03", "2026-11-03"];
    const incoming = { category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_TRANSFER_IN_FROM_APPS", merchant_name: null };
    expect(detectRecurringTransactions([
      ...series(dates, { ...incoming, amount_cents: -15000, description: "VENMO CASHOUT PPD ID TEST" }),
      ...series(dates, { ...incoming, amount_cents: -16000, description: "ZELLE PAYMENT FROM CHK 1234" }),
      ...series(dates, { ...incoming, amount_cents: -17000, description: "ZELLE PAYMENT FROM DANA EXAMPLE" }),
      ...series(dates, { account_id: "savings", category: "TRANSFER_OUT", amount_cents: 17000 }),
      ...series(dates, { ...incoming, amount_cents: -18000, description: "VENMO INSTANT TRANSFER FROM DANA EXAMPLE" }),
    ], "2026-11-11")).toEqual([]);
  });

  it("suggests recurring payments to a named recipient but skips own transfers and unnamed cash activity", () => {
    const dates = ["2026-09-03", "2026-10-03", "2026-11-03"];
    const transfer = { category: "TRANSFER_OUT", category_detailed: "TRANSFER_OUT_TRANSFER_OUT_FROM_APPS", merchant_name: null };
    const rent = series(dates, { ...transfer, amount_cents: 50000 }).map((row, index) => ({
      ...row, description: `ZELLE PAYMENT TO RENT EXAMPLE CONF# RENT${index}`,
    }));
    expect(detectRecurringTransactions([
      ...rent,
      ...series(dates, { ...transfer, amount_cents: 30000, description: "ZELLE PAYMENT TO DANA EXAMPLE" }),
      ...series(dates, { account_id: "savings", category: "TRANSFER_IN", amount_cents: -30000 }),
      ...series(dates, { ...transfer, amount_cents: 20000, description: "TRANSFER TO SAVINGS 1234" }),
      ...series(dates, { ...transfer, amount_cents: 6000, description: "VENMO INSTANT TRANSFER TO DANA EXAMPLE" }),
      ...series(dates, { ...transfer, amount_cents: 7000, merchant_name: "Venmo" }),
      ...series(dates, { ...transfer, amount_cents: 8000, merchant_name: "ATM", category_detailed: "TRANSFER_OUT_WITHDRAWAL" }),
    ], "2026-11-11")).toMatchObject([
      { name: "Recurring payment", kind: "bill", cadence: "monthly", amountCents: 50000, occurrences: 3 },
    ]);
  });

  // Audit of #191: "TO ALLY SAVINGS" each month was found as a $100 bill and
  // taken on top of the savings goal. Sent to a bank, it is the student's own money.
  it("never suggests money sent to the student's own bank or savings as a bill, and keeps a person", () => {
    const dates = ["2026-08-20", "2026-09-20", "2026-10-20", "2026-11-20"];
    const out = { category: "TRANSFER_OUT", category_detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", merchant_name: null, amount_cents: 10000 };
    const to = (description: string) => series(dates, out).map((row, index) => ({ ...row, transaction_id: `${description}-${index}`, description }));
    expect(detectRecurringTransactions([
      ...to("ONLINE TRANSFER TO ALLY SAVINGS"),
      ...to("TRANSFER TO MARCUS BY GOLDMAN"),
      ...to("ONLINE TRANSFER TO CAPITAL ONE 360"),
    ], "2026-12-03")).toEqual([]);
    // A landlord named Chase Miller is a person: still a bill.
    expect(detectRecurringTransactions(to("ZELLE PAYMENT TO CHASE MILLER"), "2026-12-03")).toMatchObject([{ kind: "bill", cadence: "monthly", amountCents: 10000 }]);
  });

  it("keeps distinct unnamed income amounts apart and leaves deposits unlabeled as family support", () => {
    const dates = ["2026-09-03", "2026-10-03", "2026-11-03"];
    const wages = { merchant_name: null, category: "INCOME", category_detailed: "INCOME_WAGES" };
    const candidates = detectRecurringTransactions([
      ...series(dates, { ...wages, amount_cents: -30000 }),
      ...series(dates, { ...wages, amount_cents: -65000 }),
      ...series(dates, { ...wages, category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_DEPOSIT", amount_cents: -10000 }),
    ], "2026-11-11");
    expect(candidates.map(({ name, kind, amountCents, familySupport }) => [name, kind, amountCents, familySupport]).sort())
      .toEqual([["Deposit", "income", 10000, undefined], ["Income", "income", 30000, undefined], ["Income", "income", 65000, undefined]]);
    expect(new Set(candidates.map(({ key }) => key)).size).toBe(3);
  });

  it("suggests every loan payment but a credit card's, named by its kind when the bank names no one", () => {
    const dates = ["2026-09-03", "2026-10-03", "2026-11-03"];
    const loan = (category_detailed: string, merchant_name: string | null, amount_cents: number) =>
      series(dates, { category: "LOAN_PAYMENTS", category_detailed, merchant_name, amount_cents });
    expect(detectRecurringTransactions([
      ...loan("LOAN_PAYMENTS_MORTGAGE_PAYMENT", null, 180000),
      ...loan("LOAN_PAYMENTS_OTHER_PAYMENT", "Affirm", 4500),
      ...loan("LOAN_PAYMENTS_PERSONAL_LOAN_PAYMENT", null, 9000),
      ...loan("LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", "Card payment", 30000),
    ], "2026-11-11").map(({ name, amountCents }) => [name, amountCents]).sort()).toEqual([
      ["Affirm", 4500], ["Loan payment", 9000], ["Mortgage payment", 180000],
    ]);
  });

  it("reads a utility that varies with use from its dates, at the most of the last three months", () => {
    const rows = series(["2026-07-18", "2026-08-18", "2026-09-18", "2026-10-19", "2026-11-18"], {
      category: "RENT_AND_UTILITIES", category_detailed: "RENT_AND_UTILITIES_GAS_AND_ELECTRICITY", merchant_name: "Eversource",
    }).map((row, k) => ({ ...row, amount_cents: [6012, 7430, 11250, 15870, 19030][k] }));
    expect(detectRecurringTransactions(rows, "2026-12-06")).toMatchObject([{ cadence: "monthly", amountCents: 19030, nextDate: "2026-12-18" }]);
    // A subscription whose price jumps is still held to the 30% band.
    expect(detectRecurringTransactions(rows.map((row) => ({ ...row, category: "ENTERTAINMENT", category_detailed: "ENTERTAINMENT_TV_AND_MOVIES" })), "2026-12-06")).toEqual([]);
  });

  it("suggests student loan payments while excluding credit card payments", () => {
    const dates = ["2026-09-03", "2026-10-03", "2026-11-03"];
    expect(detectRecurringTransactions([
      ...series(dates, { merchant_name: null, category: "LOAN_PAYMENTS", category_detailed: "LOAN_PAYMENTS_STUDENT_LOAN_PAYMENT" }),
      ...series(dates, { merchant_name: "Card payment", category: "LOAN_PAYMENTS", category_detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
    ], "2026-11-11")).toMatchObject([
      { name: "Student loan payment", kind: "bill", cadence: "monthly" },
    ]);
  });

  it("does not combine evidence across accounts or extrapolate stale, irregular or out-of-window rows", () => {
    const inputs = [
      ...series(["2026-09-03", "2026-10-03"], { merchant_name: "Phone" }),
      ...series(["2026-11-03"], { merchant_name: "Phone", account_id: "card" }),
      ...series(["2026-06-01", "2026-07-01", "2026-08-01"], { merchant_name: "Stale" }),
      ...series(["2026-08-03", "2026-10-01", "2026-11-02"], { merchant_name: "Irregular" }),
      ...series(["2026-03-11", "2026-04-11", "2026-05-11"], { merchant_name: "Old" }),
    ];
    expect(detectRecurringTransactions(inputs, "2026-11-11")).toEqual([]);
  });

  // The database keeps only the last 4 digits of long numbers
  // (plaid.mask_digit_runs, 20261204120000_bank_data_hardening.sql), so this
  // reads masked descriptions. Each pair is a description and the database's
  // masked form of it; both must give the same suggestions.
  it.each([
    ["PAYROLL FROM ACME CORP TO 000123456789", "PAYROLL FROM ACME CORP TO …6789"],
    ["ZELLE PAYMENT TO MAYA PATEL 0044-1783-9921", "ZELLE PAYMENT TO MAYA PATEL …9921"],
    ["ONLINE TRANSFER TO X123456789", "ONLINE TRANSFER TO X6789"],
    ["TRANSFER FROM #1234567", "TRANSFER FROM #4567"],
    ["TRANSFER TO *00123456", "TRANSFER TO *3456"],
    ["TRANSFER FROM 4111 1111 1111 1111 ACME", "TRANSFER FROM …1111 ACME"],
    ["ZELLE PAYMENT FROM JANE DOE REF 123456789", "ZELLE PAYMENT FROM JANE DOE REF …6789"],
    ["VENMO123456CASHOUT FROM SAM", "VENMO3456CASHOUT FROM SAM"],
    ["ZELLE PAYMENT FROM MY 123456789", "ZELLE PAYMENT FROM MY …6789"],
  ])("%s gives the same suggestions once masked", (original, masked) => {
    const dates = ["2026-08-05", "2026-09-05", "2026-10-05"];
    const flows = [
      { category: "TRANSFER_IN", category_detailed: "TRANSFER_IN_ACCOUNT_TRANSFER", amount_cents: -15000, merchant_name: null },
      { category: "TRANSFER_OUT", category_detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", amount_cents: 15000, merchant_name: null },
    ];
    const shape = (description: string) => flows.map((flow) =>
      detectRecurringTransactions(series(dates, { ...flow, description }), "2026-10-20").map((candidate) => ({ ...candidate, key: "" })));
    expect(shape(masked)).toEqual(shape(original));
  });
});
