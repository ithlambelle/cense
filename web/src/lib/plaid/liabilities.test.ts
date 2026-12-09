import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const plaid = vi.hoisted(() => ({ getLiabilities: vi.fn() }));
vi.mock("./client", () => plaid);
// The token read is the store's own (store.test.ts): here it answers what a test gives it.
const store = vi.hoisted(() => ({ readAccessTokens: vi.fn() }));
vi.mock("./store", () => store);

import type { Student } from "@/lib/api/auth";

import type { PlaidConfig } from "./config";
import { BANK_CREDIT_LIMIT, cardDetailsFrom, dueDaysFrom, fillCardDueDays, loadCardBankDetails, readCardBankDetails, sameBank } from "./liabilities";
import type { TokenKey } from "./token-box";

const CONFIG: PlaidConfig = { clientId: "c", secret: "s", baseUrl: "https://sandbox.plaid.com", environment: "sandbox" as const, tokenKey: Buffer.alloc(32) as TokenKey };
const DISCOVER = { accessToken: "access-1", institutionName: "Discover" };

const card = (over: Record<string, unknown> = {}) => ({
  account_id: "card-1",
  last_statement_issue_date: "2026-10-24",
  next_payment_due_date: "2026-11-18",
  ...over,
});
const liabilities = (...credit: ReturnType<typeof card>[]) => ({ ok: true, data: { liabilities: { credit } } });

type Result = { data: unknown; error: { code?: string; message: string } | null };

// A student whose card_applications reads answer `cards` and whose update
// answers `updated`, recording every call made on the query.
function student(cards: Result, updated: Result = { data: [{ id: "app-1" }], error: null }) {
  const calls: { op: string; args: unknown[] }[] = [];
  const from = vi.fn(() => {
    let isUpdate = false;
    const query: Record<string, unknown> = {};
    for (const op of ["select", "eq", "is"]) {
      query[op] = (...args: unknown[]) => {
        calls.push({ op, args });
        return query;
      };
    }
    query.update = (...args: unknown[]) => {
      isUpdate = true;
      calls.push({ op: "update", args });
      return query;
    };
    query.then = (resolve: (value: Result) => unknown) => resolve(isUpdate ? updated : cards);
    return query;
  });
  return { value: { supabase: { from }, studentId: "student-1", email: null } as unknown as Student, calls };
}

const row = (over: Record<string, unknown> = {}) => ({
  id: "app-1",
  card_id: "discover-it-student-cash-back",
  card_name: null,
  statement_closing_day: null,
  payment_due_day: null,
  ...over,
});
const oneCard = (over: Record<string, unknown> = {}): Result => ({ data: [row(over)], error: null });

afterEach(() => {
  plaid.getLiabilities.mockReset();
  store.readAccessTokens.mockReset();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("dueDaysFrom", () => {
  it("takes the day of the month from the one card's statement and due dates", () => {
    expect(dueDaysFrom([card()])).toEqual({ statementClosingDay: 24, paymentDueDay: 18 });
    expect(dueDaysFrom([card({ last_statement_issue_date: "2026-10-31", next_payment_due_date: "2026-11-01" })])).toEqual({
      statementClosingDay: 31,
      paymentDueDay: 1,
    });
  });

  it("has nothing when there is not exactly one card, or a date is missing or malformed", () => {
    expect(dueDaysFrom([])).toBe("not_one");
    expect(dueDaysFrom(null)).toBe("not_one");
    expect(dueDaysFrom([card(), card({ account_id: "card-2" })])).toBe("not_one");
    expect(dueDaysFrom([card({ next_payment_due_date: null })])).toBeNull();
    expect(dueDaysFrom([card({ last_statement_issue_date: "Oct 24" })])).toBeNull();
    expect(dueDaysFrom([card({ next_payment_due_date: "2026-11-00" })])).toBeNull();
  });
});

describe("sameBank", () => {
  it("matches a catalog card when the bank's name contains its brand", () => {
    expect(sameBank("Discover", { card_id: "discover-it-student-cash-back", card_name: null })).toBe(true);
    expect(sameBank("Citibank Online", { card_id: "citi-double-cash", card_name: null })).toBe(true);
    expect(sameBank("U.S. Bank", { card_id: "us-bank-cash-plus", card_name: null })).toBe(true);
    expect(sameBank("Capital One", { card_id: "capital-one-savor-students", card_name: null })).toBe(true);
  });

  it("never matches a different bank, so a Discover never gets another bank's dates", () => {
    expect(sameBank("Bank of America", { card_id: "discover-it-student-cash-back", card_name: null })).toBe(false);
    expect(sameBank("Chase", { card_id: "citi-double-cash", card_name: null })).toBe(false);
    expect(sameBank("First Platypus Bank", { card_id: "capital-one-savor-students", card_name: null })).toBe(false);
    expect(sameBank("", { card_id: "discover-it-student-cash-back", card_name: null })).toBe(false);
  });

  it("matches the brand as whole words, so a Citi card never gets a Citizens Bank's dates", () => {
    expect(sameBank("Citizens Bank", { card_id: "citi-double-cash", card_name: null })).toBe(false);
    expect(sameBank("Citizens", { card_id: "citi-double-cash", card_name: null })).toBe(false);
    expect(sameBank("Citi", { card_id: "citi-double-cash", card_name: null })).toBe(true);
    expect(sameBank("Citibank", { card_id: "citi-double-cash", card_name: null })).toBe(true);
    expect(sameBank("US Bank", { card_id: "us-bank-cash-plus", card_name: null })).toBe(true);
    expect(sameBank("Fifth Third US Bancorp", { card_id: "us-bank-cash-plus", card_name: null })).toBe(false);
  });

  it("matches a card added by name when the name has the bank's own words", () => {
    expect(sameBank("First Platypus Bank", { card_id: null, card_name: "First Platypus Visa" })).toBe(true);
    expect(sameBank("Chase", { card_id: null, card_name: "my chase card" })).toBe(true);
    expect(sameBank("Chase", { card_id: null, card_name: "Discover it" })).toBe(false);
    // whole words here too: a Citi link is not a "Citizens" card
    expect(sameBank("Citi", { card_id: null, card_name: "Citizens Cash Back" })).toBe(false);
    // only generic words left: never a match
    expect(sameBank("Credit Card Bank", { card_id: null, card_name: "Credit card" })).toBe(false);
    expect(sameBank("Chase", { card_id: null, card_name: null })).toBe(false);
  });
});

describe("fillCardDueDays", () => {
  it("fills the one approved card's empty days from the same bank, only while they are still empty", async () => {
    plaid.getLiabilities.mockResolvedValue(liabilities(card()));
    const s = student(oneCard());
    expect(await fillCardDueDays(s.value, CONFIG, DISCOVER)).toEqual({ kind: "filled", applicationId: "app-1" });
    expect(plaid.getLiabilities).toHaveBeenCalledWith(CONFIG, "access-1");
    expect(s.calls).toContainEqual({ op: "eq", args: ["status", "approved"] });
    expect(s.calls).toContainEqual({ op: "update", args: [{ statement_closing_day: 24, payment_due_day: 18 }] });
    expect(s.calls).toContainEqual({ op: "is", args: ["statement_closing_day", null] });
    expect(s.calls).toContainEqual({ op: "is", args: ["payment_due_day", null] });
  });

  it("skips a card from a different bank without asking Plaid", async () => {
    const s = student(oneCard());
    expect(await fillCardDueDays(s.value, CONFIG, { accessToken: "access-1", institutionName: "Bank of America" })).toEqual({
      kind: "skipped",
      reason: "different_bank",
    });
    expect(await fillCardDueDays(s.value, CONFIG, { accessToken: "access-1", institutionName: null })).toEqual({
      kind: "skipped",
      reason: "different_bank",
    });
    expect(plaid.getLiabilities).not.toHaveBeenCalled();
    expect(s.calls.some((call) => call.op === "update")).toBe(false);
  });

  it("never asks Plaid when there is no card to fill, and never overwrites days the student entered", async () => {
    expect(await fillCardDueDays(student({ data: [], error: null }).value, CONFIG, DISCOVER)).toEqual({ kind: "skipped", reason: "not_one_card" });
    const two = student({ data: [row(), row({ id: "app-2" })], error: null });
    expect(await fillCardDueDays(two.value, CONFIG, DISCOVER)).toEqual({ kind: "skipped", reason: "not_one_card" });
    const set = student(oneCard({ payment_due_day: 5 }));
    expect(await fillCardDueDays(set.value, CONFIG, DISCOVER)).toEqual({ kind: "skipped", reason: "already_set" });
    expect(plaid.getLiabilities).not.toHaveBeenCalled();

    plaid.getLiabilities.mockResolvedValue(liabilities(card()));
    const meanwhile = student(oneCard(), { data: [], error: null });
    expect(await fillCardDueDays(meanwhile.value, CONFIG, DISCOVER)).toEqual({ kind: "skipped", reason: "already_set" });
  });

  it("skips when the bank has not exactly one credit card, or no dates", async () => {
    plaid.getLiabilities.mockResolvedValue(liabilities(card(), card({ account_id: "card-2" })));
    const s = student(oneCard());
    expect(await fillCardDueDays(s.value, CONFIG, DISCOVER)).toEqual({ kind: "skipped", reason: "not_one_bank_card" });
    plaid.getLiabilities.mockResolvedValue(liabilities(card({ last_statement_issue_date: null })));
    expect(await fillCardDueDays(s.value, CONFIG, DISCOVER)).toEqual({ kind: "skipped", reason: "no_dates" });
    expect(s.calls.some((call) => call.op === "update")).toBe(false);
  });

  it("skips quietly for a bank without Liabilities, and reports other Plaid and database failures", async () => {
    const s = student(oneCard());
    plaid.getLiabilities.mockResolvedValue({ ok: false, kind: "plaid", code: "PRODUCTS_NOT_SUPPORTED" });
    expect(await fillCardDueDays(s.value, CONFIG, DISCOVER)).toEqual({ kind: "skipped", reason: "no_liabilities" });
    plaid.getLiabilities.mockResolvedValue({ ok: false, kind: "network" });
    expect(await fillCardDueDays(s.value, CONFIG, DISCOVER)).toEqual({ kind: "plaid", code: null });
    plaid.getLiabilities.mockResolvedValue({ ok: false, kind: "plaid", code: "INTERNAL_SERVER_ERROR" });
    expect(await fillCardDueDays(s.value, CONFIG, DISCOVER)).toEqual({ kind: "plaid", code: "INTERNAL_SERVER_ERROR" });

    const broken = student({ data: null, error: { code: "57014", message: "canceling statement" } });
    expect(await fillCardDueDays(broken.value, CONFIG, DISCOVER)).toEqual({ kind: "database", code: "57014" });
  });
});

// Created with Claude Code (2026-12-09). Card details from the bank, part 2:
// the mapping from Plaid's answer to the card's fields, and the read the
// payment reminder screen makes when it opens.
describe("cardDetailsFrom", () => {
  const account = (limit: unknown, id = "card-1") => ({ account_id: id, balances: { limit } }) as { account_id: string; balances: { limit?: number | null } };

  it.each([
    {
      name: "both days and the limit",
      data: { accounts: [account(2000)], liabilities: { credit: [card()] } },
      details: { statementClosingDay: 24, paymentDueDay: 18, creditLimitCents: 200000 },
    },
    {
      name: "both days, no accounts read (the limit is off)",
      data: { liabilities: { credit: [card()] } },
      details: { statementClosingDay: 24, paymentDueDay: 18, creditLimitCents: null },
    },
    {
      name: "a due date and no statement date",
      data: { liabilities: { credit: [card({ last_statement_issue_date: null })] } },
      details: { statementClosingDay: null, paymentDueDay: 18, creditLimitCents: null },
    },
    {
      name: "a statement date and a malformed due date",
      data: { liabilities: { credit: [card({ next_payment_due_date: "Nov 18" })] } },
      details: { statementClosingDay: 24, paymentDueDay: null, creditLimitCents: null },
    },
    {
      name: "the limit alone",
      data: { accounts: [account(500)], liabilities: { credit: [card({ last_statement_issue_date: null, next_payment_due_date: null })] } },
      details: { statementClosingDay: null, paymentDueDay: null, creditLimitCents: 50000 },
    },
    {
      name: "a limit in dollars and cents",
      data: { accounts: [account(1250.5)], liabilities: { credit: [card()] } },
      details: { statementClosingDay: 24, paymentDueDay: 18, creditLimitCents: 125050 },
    },
    {
      name: "another account's limit is never taken",
      data: { accounts: [account(9000, "checking-1")], liabilities: { credit: [card()] } },
      details: { statementClosingDay: 24, paymentDueDay: 18, creditLimitCents: null },
    },
    {
      name: "a limit of $0 is no limit",
      data: { accounts: [account(0)], liabilities: { credit: [card()] } },
      details: { statementClosingDay: 24, paymentDueDay: 18, creditLimitCents: null },
    },
    {
      name: "a limit above $100,000 is not one a student could save",
      data: { accounts: [account(250000)], liabilities: { credit: [card()] } },
      details: { statementClosingDay: 24, paymentDueDay: 18, creditLimitCents: null },
    },
    {
      name: "a null limit",
      data: { accounts: [account(null)], liabilities: { credit: [card()] } },
      details: { statementClosingDay: 24, paymentDueDay: 18, creditLimitCents: null },
    },
    { name: "no dates and no limit", data: { liabilities: { credit: [card({ last_statement_issue_date: null, next_payment_due_date: null })] } }, details: null },
    { name: "no credit card", data: { liabilities: { credit: [] } }, details: "not_one" },
    { name: "no credit list", data: { liabilities: { credit: null } }, details: "not_one" },
    { name: "two credit cards", data: { accounts: [account(2000)], liabilities: { credit: [card(), card({ account_id: "card-2" })] } }, details: "not_one" },
  ])("$name", ({ data, details }) => {
    expect(cardDetailsFrom(data)).toEqual(details);
  });
});

// A student whose reads answer by table, recording which tables were read
// and whether anything was written.
function reader(tables: { card_applications: Result; bank_items: Result }) {
  const read: string[] = [];
  let wrote = false;
  const from = vi.fn((table: keyof typeof tables) => {
    read.push(table);
    const query: Record<string, unknown> = {};
    for (const op of ["select", "eq"]) query[op] = () => query;
    for (const op of ["update", "insert", "upsert", "delete"]) {
      query[op] = () => {
        wrote = true;
        return query;
      };
    }
    query.then = (resolve: (value: Result) => unknown) => resolve(tables[table]);
    return query;
  });
  return { value: { supabase: { from }, studentId: "student-1", email: null } as unknown as Student, read, wrote: () => wrote };
}

const approved = (...rows: Record<string, unknown>[]): Result => ({ data: rows, error: null });
const bank = (over: Record<string, unknown> = {}) => ({ id: "bank-1", institution_name: "Discover", status: "active", ...over });
const banks = (...rows: Record<string, unknown>[]): Result => ({ data: rows, error: null });
const token = (over: Record<string, unknown> = {}) => ({ kind: "token", accessToken: "access-1", bankId: "bank-1", itemId: "item-1", institutionId: null, ...over });
const tokens = (...items: Record<string, unknown>[]) => ({ ok: true, value: items });
const withLimit = { ok: true, data: { accounts: [{ account_id: "card-1", balances: { limit: 2000 } }], liabilities: { credit: [card()] } } };

describe("readCardBankDetails", () => {
  it("answers the one approved card's days from its own bank, writes nothing, and leaves the limit unread while it is off", async () => {
    expect(BANK_CREDIT_LIMIT).toBe(false);
    store.readAccessTokens.mockResolvedValue(tokens(token()));
    // Even if Plaid's answer carried a limit, it is dropped while the limit is off.
    plaid.getLiabilities.mockResolvedValue(withLimit);
    const s = reader({ card_applications: approved(row({ statement_closing_day: 14, payment_due_day: 9 })), bank_items: banks(bank()) });
    expect(await readCardBankDetails(s.value, CONFIG, "app-1")).toEqual({
      kind: "found",
      details: { statementClosingDay: 24, paymentDueDay: 18, creditLimitCents: null },
    });
    expect(plaid.getLiabilities).toHaveBeenCalledWith(CONFIG, "access-1", false);
    expect(s.read.sort()).toEqual(["bank_items", "card_applications"]);
    expect(s.wrote()).toBe(false);
  });

  it("reads the limit too once it is asked for", async () => {
    store.readAccessTokens.mockResolvedValue(tokens(token()));
    plaid.getLiabilities.mockResolvedValue(withLimit);
    const s = reader({ card_applications: approved(row()), bank_items: banks(bank()) });
    expect(await readCardBankDetails(s.value, CONFIG, "app-1", true)).toEqual({
      kind: "found",
      details: { statementClosingDay: 24, paymentDueDay: 18, creditLimitCents: 200000 },
    });
    expect(plaid.getLiabilities).toHaveBeenCalledWith(CONFIG, "access-1", true);
  });

  it("picks the card's own bank among several linked", async () => {
    store.readAccessTokens.mockResolvedValue(tokens(token({ bankId: "bank-0", accessToken: "access-0" }), token()));
    plaid.getLiabilities.mockResolvedValue(liabilities(card()));
    const s = reader({ card_applications: approved(row()), bank_items: banks(bank({ id: "bank-0", institution_name: "Bank of America" }), bank()) });
    expect((await readCardBankDetails(s.value, CONFIG, "app-1")).kind).toBe("found");
    expect(plaid.getLiabilities).toHaveBeenCalledWith(CONFIG, "access-1", false);
  });

  it.each([
    { reason: "not_one_card", name: "no approved card", cards: approved(), linked: banks(bank()) },
    { reason: "not_one_card", name: "two approved cards", cards: approved(row(), row({ id: "app-2" })), linked: banks(bank()) },
    { reason: "not_one_card", name: "the one approved card is another card", cards: approved(row({ id: "app-2" })), linked: banks(bank()) },
    { reason: "different_bank", name: "no bank linked", cards: approved(row()), linked: banks() },
    { reason: "different_bank", name: "a different bank", cards: approved(row()), linked: banks(bank({ institution_name: "Bank of America" })) },
    { reason: "different_bank", name: "a bank with no name", cards: approved(row()), linked: banks(bank({ institution_name: null })) },
    { reason: "several_banks", name: "two linked banks are the card's bank", cards: approved(row()), linked: banks(bank(), bank({ id: "bank-2", institution_name: "Discover Bank" })) },
    { reason: "bank_not_ready", name: "the bank wants a new sign-in", cards: approved(row()), linked: banks(bank({ status: "reconnect_needed" })) },
  ])("skips without asking Plaid or opening a token: $name ($reason)", async ({ reason, cards, linked }) => {
    const s = reader({ card_applications: cards, bank_items: linked });
    expect(await readCardBankDetails(s.value, CONFIG, "app-1")).toEqual({ kind: "skipped", reason });
    expect(store.readAccessTokens).not.toHaveBeenCalled();
    expect(plaid.getLiabilities).not.toHaveBeenCalled();
  });

  it.each([
    { name: "the token does not open", stored: tokens({ kind: "unreadable", bankId: "bank-1", itemId: "item-1", institutionId: null }) },
    { name: "no token for that bank", stored: tokens(token({ bankId: "bank-9" })) },
  ])("skips without asking Plaid when $name (token_unreadable)", async ({ stored }) => {
    store.readAccessTokens.mockResolvedValue(stored);
    const s = reader({ card_applications: approved(row()), bank_items: banks(bank()) });
    expect(await readCardBankDetails(s.value, CONFIG, "app-1")).toEqual({ kind: "skipped", reason: "token_unreadable" });
    expect(plaid.getLiabilities).not.toHaveBeenCalled();
  });

  it.each([
    { reason: "no_liabilities", name: "the bank has no Liabilities", answer: { ok: false, kind: "plaid", code: "PRODUCTS_NOT_SUPPORTED" } },
    { reason: "no_liabilities", name: "no consent for Liabilities", answer: { ok: false, kind: "plaid", code: "ADDITIONAL_CONSENT_REQUIRED" } },
    { reason: "not_one_bank_card", name: "the bank has two credit cards", answer: liabilities(card(), card({ account_id: "card-2" })) },
    { reason: "not_one_bank_card", name: "the bank has no credit card", answer: liabilities() },
    { reason: "no_dates", name: "the bank's card has no dates", answer: liabilities(card({ last_statement_issue_date: null, next_payment_due_date: null })) },
  ])("skips after Plaid answers: $name ($reason)", async ({ reason, answer }) => {
    store.readAccessTokens.mockResolvedValue(tokens(token()));
    plaid.getLiabilities.mockResolvedValue(answer);
    const s = reader({ card_applications: approved(row()), bank_items: banks(bank()) });
    expect(await readCardBankDetails(s.value, CONFIG, "app-1")).toEqual({ kind: "skipped", reason });
  });

  it("answers one day when the bank gives only one", async () => {
    store.readAccessTokens.mockResolvedValue(tokens(token()));
    plaid.getLiabilities.mockResolvedValue(liabilities(card({ last_statement_issue_date: null })));
    const s = reader({ card_applications: approved(row()), bank_items: banks(bank()) });
    expect(await readCardBankDetails(s.value, CONFIG, "app-1")).toEqual({
      kind: "found",
      details: { statementClosingDay: null, paymentDueDay: 18, creditLimitCents: null },
    });
  });

  it("reports Plaid and database failures by kind and code", async () => {
    const failed = { data: null, error: { code: "57014", message: "canceling statement" } };
    expect(await readCardBankDetails(reader({ card_applications: failed, bank_items: banks(bank()) }).value, CONFIG, "app-1")).toEqual({ kind: "database", code: "57014" });
    expect(await readCardBankDetails(reader({ card_applications: approved(row()), bank_items: failed }).value, CONFIG, "app-1")).toEqual({ kind: "database", code: "57014" });

    const s = reader({ card_applications: approved(row()), bank_items: banks(bank()) });
    store.readAccessTokens.mockResolvedValue({ ok: false, error: { code: "42501", message: "permission denied" } });
    expect(await readCardBankDetails(s.value, CONFIG, "app-1")).toEqual({ kind: "database", code: "42501" });
    store.readAccessTokens.mockResolvedValue(tokens(token()));
    plaid.getLiabilities.mockResolvedValue({ ok: false, kind: "network" });
    expect(await readCardBankDetails(s.value, CONFIG, "app-1")).toEqual({ kind: "plaid", code: null });
    plaid.getLiabilities.mockResolvedValue({ ok: false, kind: "plaid", code: "INTERNAL_SERVER_ERROR" });
    expect(await readCardBankDetails(s.value, CONFIG, "app-1")).toEqual({ kind: "plaid", code: "INTERNAL_SERVER_ERROR" });
  });
});

describe("loadCardBankDetails", () => {
  const ready = () => reader({ card_applications: approved(row()), bank_items: banks(bank()) });

  it("answers the details for the screen, and nothing when Plaid is off", async () => {
    store.readAccessTokens.mockResolvedValue(tokens(token()));
    plaid.getLiabilities.mockResolvedValue(liabilities(card()));
    expect(await loadCardBankDetails(ready().value, "app-1", CONFIG)).toEqual({ statementClosingDay: 24, paymentDueDay: 18, creditLimitCents: null });
    const off = ready();
    expect(await loadCardBankDetails(off.value, "app-1", null)).toBeNull();
    expect(off.read).toEqual([]);
  });

  it("answers nothing for a skip, without logging", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const s = reader({ card_applications: approved(row()), bank_items: banks(bank({ institution_name: "Chase" })) });
    expect(await loadCardBankDetails(s.value, "app-1", CONFIG)).toBeNull();
    expect(error).not.toHaveBeenCalled();
  });

  it("never fails the screen, and logs a failure's kind and code only", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    store.readAccessTokens.mockResolvedValue(tokens(token()));
    plaid.getLiabilities.mockResolvedValue({ ok: false, kind: "plaid", code: "INTERNAL_SERVER_ERROR" });
    expect(await loadCardBankDetails(ready().value, "app-1", CONFIG)).toBeNull();
    store.readAccessTokens.mockRejectedValue(new Error("access-1 2026-11-18 Discover"));
    expect(await loadCardBankDetails(ready().value, "app-1", CONFIG)).toBeNull();
    expect(error.mock.calls.map((call) => String(call[0]))).toEqual([
      JSON.stringify({ event: "plaid_card_details_failed", kind: "plaid", code: "INTERNAL_SERVER_ERROR" }),
      JSON.stringify({ event: "plaid_card_details_failed", kind: "unexpected", code: null }),
    ]);
  });

  it("opens the screen without the bank when the bank is slow", async () => {
    vi.useFakeTimers();
    store.readAccessTokens.mockResolvedValue(tokens(token()));
    plaid.getLiabilities.mockReturnValue(new Promise(() => {}));
    const loading = loadCardBankDetails(ready().value, "app-1", CONFIG);
    await vi.advanceTimersByTimeAsync(2500);
    expect(await loading).toBeNull();
  });
});
