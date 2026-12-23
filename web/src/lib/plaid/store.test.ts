// Created with Claude Code (2026-12-04). loadSafeToSpend with safe to spend v2
// on: a failed or too-early read is income unknown, never today's model
// (review of #191: today's model counts savings, so a database blip could
// show about $500 a day).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./token-box", () => ({ openToken: vi.fn(), sealToken: vi.fn(), parseTokenKey: () => null }));

import type { Student } from "@/lib/api/auth";
import { todayDate } from "@/lib/api/safe-to-spend";
import { daysPerMonthOn } from "@/lib/safe-to-spend/plan";
import { addDays } from "@/lib/reminders/schedule";

import { loadSafeToSpend, readSafeToSpend, typedAmounts } from "./store";

const BANK = "11111111-1111-4111-8111-111111111111";
const TABLES: Record<string, unknown> = {
  bank_links: { linked_at: "2026-10-25T16:00:00+00:00", set_aside_cents: 0, answered_at: "2026-10-25T16:01:00+00:00" },
  bank_items: [{ id: BANK, institution_name: "Bank", status: "active", linked_at: "2026-10-25T16:00:00+00:00", refreshed_at: null, bank_update_at: null }],
  bank_accounts: [
    { bank_id: BANK, position: 0, account_id: "chk", name: "Checking", mask: "0000", kind: "cash", subtype: "checking", balance_cents: 90_000, counted: true },
    // Savings the student counts: today's model would spread it all over 30 days.
    { bank_id: BANK, position: 1, account_id: "sav", name: "Savings", mask: "1111", kind: "other", subtype: "savings", balance_cents: 1_500_000, counted: true },
  ],
  bill_coverage: [{ bill: "rent", covered_by: "me", monthly_cents: 60_000, due_day: 1 }],
};

// long_cycle_bills (Dec 7): what the table read answers, when a test sets it.
// Left unset: no row.
let longBills: { data: unknown; error: { code: string; message: string } | null } = { data: null, error: null };
// income_answers and paycheck_answers (Dec 7): what each read answers. Left unset: no rows.
let incomeAnswers: { data: unknown; error: { code: string; message: string } | null } = { data: null, error: null };
let paycheckAnswers: { data: unknown; error: { code: string; message: string } | null } = { data: [], error: null };
// transaction_corrections (Dec 23). Left unset: no rows.
let corrections: { data: unknown; error: { code: string; message: string } | null } = { data: [], error: null };
function student(rpc: (name: string, args?: Record<string, unknown>) => { data: unknown; error: { message: string } | null }): Student {
  const query = (table: string) => {
    const result = table === "long_cycle_bills" ? longBills : table === "income_answers" ? incomeAnswers : table === "paycheck_answers" ? paycheckAnswers : table === "transaction_corrections" ? corrections : { data: TABLES[table], error: null };
    // Awaitable after .eq() too: bill_coverage is read with no .order(), and
    // without this rent never reached the planner (audit of #191).
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: () => chain,
      order: () => Object.assign(Promise.resolve(result), { range: () => Promise.resolve(result) }),
      maybeSingle: () => Promise.resolve(result),
      then: (resolve: (value: typeof result) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject),
    };
    return chain;
  };
  // An rpc answers as PostgREST does: the rows in the range asked for, never
  // more than max_rows (1,000) a request, whatever the list's length.
  const call = (name: string, args?: Record<string, unknown>) => {
    // The keyset read (Dec 8): the same rows as my_recent_transactions, newest
    // first with ties by id, 1,000 after the cursor.
    if (name === "my_recent_transactions_page") {
      const all = rpc("my_recent_transactions", { p_days: args?.p_days });
      if (all.error || !Array.isArray(all.data)) return Promise.resolve(all);
      type R = { posted_on: string; transaction_id: string };
      const sorted = [...(all.data as R[])].sort((a, b) => b.posted_on.localeCompare(a.posted_on) || a.transaction_id.localeCompare(b.transaction_id));
      const before = args?.p_before_posted_on as string | null;
      const after = (args?.p_after_transaction_id as string | null) ?? "";
      const rows = sorted.filter((row) => before === null || row.posted_on < before || (row.posted_on === before && row.transaction_id > after));
      return Promise.resolve({ data: rows.slice(0, 1000), error: null });
    }
    let range: [number, number] = [0, 999];
    const builder = {
      order: () => builder,
      range: (from: number, to: number) => {
        range = [from, to];
        return builder;
      },
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
        const result = rpc(name, args);
        const data = Array.isArray(result.data) ? result.data.slice(range[0], Math.min(range[1] + 1, range[0] + 1000)) : result.data;
        return Promise.resolve({ ...result, data }).then(resolve, reject);
      },
    };
    return builder;
  };
  return { studentId: "s1", email: null, supabase: { from: query, rpc: call } } as unknown as Student;
}

describe("loadSafeToSpend with SAFE_TO_SPEND_MODEL=v2", () => {
  beforeEach(() => vi.stubEnv("SAFE_TO_SPEND_MODEL", "v2"));
  afterEach(() => {
    vi.unstubAllEnvs();
    longBills = { data: null, error: null };
    incomeAnswers = { data: null, error: null };
    paycheckAnswers = { data: [], error: null };
    corrections = { data: [], error: null };
  });

  // Dec 23: what the student left out comes off what they spent, and a
  // deposit that paid them back is never pay. Made-up rows.
  describe("corrections", () => {
    const today = todayDate();
    const first = `${today.slice(0, 7)}-01`;
    const month = [
      { transaction_id: "dinner", posted_on: first, merchant_name: "Lucia", description: "LUCIA", amount_cents: 12_000, category: "FOOD_AND_DRINK", category_detailed: "FOOD_AND_DRINK_RESTAURANT", in_income: false, in_spending: true },
      { transaction_id: "coffee", posted_on: first, merchant_name: "Tatte", description: "TATTE", amount_cents: 500, category: "FOOD_AND_DRINK", category_detailed: "FOOD_AND_DRINK_COFFEE", in_income: false, in_spending: true },
    ];
    const read = () => readSafeToSpend(student((name) => ({ data: name === "my_transactions" ? month : [], error: null })));

    it("come off what was spent; the same rows without them count in full", async () => {
      const before = await read();
      expect(before.ok && before.value.month).toMatchObject({ month: first, cents: 12_500, parts: ["counted", "counted"], available: true });
      corrections = { data: [{ transaction_id: "dinner", left_out_cents: "12000", for_transaction_id: null }], error: null };
      const after = await read();
      expect(after.ok && after.value.month).toMatchObject({ cents: 500, parts: ["left_out", "counted"] });
    });

    it("the table not applied yet: nothing left out, nothing offered, no warning", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      corrections = { data: null, error: { code: "PGRST205", message: "not found" } };
      const loaded = await read();
      expect(loaded.ok && loaded.value.month).toMatchObject({ cents: 12_500, available: false });
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it("a failed read never raises the number: everything counts, and it is logged", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      corrections = { data: null, error: { code: "57014", message: "timeout" } };
      const loaded = await read();
      expect(loaded.ok && loaded.value.month).toMatchObject({ cents: 12_500, available: false });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("corrections"));
      warn.mockRestore();
    });

    it("the month's rows never reach the browser", async () => {
      const loaded = await loadSafeToSpend(student((name) => ({ data: name === "my_transactions" ? month : [], error: null })));
      expect(JSON.stringify(loaded)).not.toMatch(/dinner|Lucia|transaction_id/);
    });
  });

  it("a failed transactions read is income unknown with $0, not today's model", async () => {
    const loaded = await loadSafeToSpend(student((name) => (name === "my_recent_transactions" ? { data: null, error: { message: "timeout" } } : { data: [], error: null })));
    expect(loaded.ok).toBe(true);
    const value = loaded.ok ? loaded.value! : null;
    // The rent answer reached the planner.
    expect(value?.bills).toEqual([{ bill: "rent", coveredBy: "me", monthlyCents: 60_000, dueDay: 1 }]);
    expect(value?.plan).toMatchObject({ incomeStatus: "read_failed", limitedBy: "no_income", billsMonthlyCents: 60_000, dailyCents: 0 });
    expect(value?.dailyCents).toBe(0);
    // Today's model from the same rows would be (15,900 − 600) ÷ 30 = $510 a day.
    vi.stubEnv("SAFE_TO_SPEND_MODEL", "");
    const v1 = await loadSafeToSpend(student(() => ({ data: [], error: null })));
    expect(v1.ok && v1.value?.dailyCents).toBe(51_000);
  });

  it("reads 124 days before the 1st too, so the pay found as of the 1st never changes in the month (Dec 7)", async () => {
    const asked: unknown[] = [];
    await loadSafeToSpend(student((name, args) => {
      if (name === "my_recent_transactions") asked.push(args?.p_days);
      return { data: [], error: null };
    }));
    // 124 days, plus the days since the 1st (0 on the 1st, 30 on the 31st).
    expect(asked).toEqual([124 + Number(todayDate().slice(8)) - 1]);
  });

  // Review of phase 2, Dec 7: the API answers 1,000 rows a request without
  // saying it cut the list, so a heavy student's older pay was lost.
  it("reads every page: 2,500 rows, the pay among the oldest, reach the planner", async () => {
    const today = todayDate();
    // 2,497 card swipes in the last 5 days (a heavy student, or a bank that
    // splits every payment), then three paychecks 6 to 34 days ago: newest
    // first, as the function orders them, the paychecks are rows 2,498 to 2,500.
    const coffees = Array.from({ length: 2_497 }, (_, n) => ({
      transaction_id: `c${String(n).padStart(4, "0")}`, account_id: "chk", posted_on: addDays(today, -(n % 5)), amount_cents: 450, pending: false,
      category: "FOOD_AND_DRINK", category_detailed: "FOOD_AND_DRINK_COFFEE", merchant_name: "Cafe", description: null,
    }));
    const pay = [-6, -20, -34].map((offset, index) => ({
      transaction_id: `p${index}`, account_id: "chk", posted_on: addDays(today, offset), amount_cents: -50_000, pending: false,
      category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: "Campus Cafe", description: null,
    }));
    const rows = [...coffees, ...pay];
    expect(rows).toHaveLength(2_500);
    const ranges: unknown[] = [];
    const loaded = await loadSafeToSpend(student((name, args) => {
      if (name !== "my_recent_transactions") return { data: [], error: null };
      ranges.push(args?.p_days);
      return { data: rows, error: null };
    }));
    // Three requests (1,000, 1,000, 500): the short page ends the read.
    expect(ranges).toHaveLength(3);
    expect(loaded.ok && loaded.value?.plan).toMatchObject({ incomeStatus: "found", streams: [{ name: "Campus Cafe", cadence: "biweekly", amountCents: 50_000 }] });
    // The first page alone (the read before) was 5 days of swipes: too little
    // history, so "still reading your bank" for as long as the student swipes that much.
    const firstPageOnly = await loadSafeToSpend(student((name) => (name === "my_recent_transactions" ? { data: rows.slice(0, 1000), error: null } : { data: [], error: null })));
    expect(firstPageOnly.ok && firstPageOnly.value?.plan?.incomeStatus).toBe("reading");
  });

  it("an empty read right after linking is still reading, not no income", async () => {
    const loaded = await loadSafeToSpend(student(() => ({ data: [], error: null })));
    expect(loaded.ok && loaded.value?.plan?.incomeStatus).toBe("reading");
  });

  it("a failed month read only drops the rollover: the number is the pace", async () => {
    const today = todayDate();
    const pay = [-14, -28, -42].map((offset, index) => ({
      transaction_id: `p${index}`, account_id: "chk", posted_on: addDays(today, offset), amount_cents: -50_000, pending: false,
      category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: "Campus Cafe", description: null,
    }));
    const loaded = await loadSafeToSpend(student((name) => (name === "my_transactions" ? { data: null, error: { message: "missing" } } : { data: pay, error: null })));
    expect(loaded.ok && loaded.value?.plan).toMatchObject({ incomeStatus: "found", spentThisMonthCents: null, rollover: null });
  });

  // Dec 7: bills every 3, 6 or 12 months come from one saved row, never 2 years.
  describe("bills every few months", () => {
    const today = todayDate();
    const pay = [-14, -28, -42].map((offset, index) => ({
      transaction_id: `p${index}`, account_id: "chk", posted_on: addDays(today, offset), amount_cents: -50_000, pending: false,
      category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: "Campus Cafe", description: null,
    }));
    const rpc = (name: string) => (name === "my_recent_transactions" ? { data: pay, error: null } : { data: [], error: null });

    it("the table not applied yet: the number as before, with no bills every few months, and no warning", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const before = await loadSafeToSpend(student(rpc));
      longBills = { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.long_cycle_bills' in the schema cache" } };
      const missing = await loadSafeToSpend(student(rpc));
      expect(missing.ok && missing.value?.plan).toMatchObject({ incomeStatus: "found", longBills: [], longBillsMonthlyCents: 0 });
      expect(missing.ok && missing.value?.dailyCents).toBe(before.ok && before.value?.dailyCents);
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it("a saved yearly bill reaches the planner: $600 a year is $50 a month", async () => {
      const next = addDays(today, 30);
      longBills = { data: { bills: [{ key: "annual:geico", name: "Geico", amountCents: 60_000, cadence: "annual", nextDue: next, lastSeen: addDays(next, -365), since: addDays(next, -364), categoryDetailed: "GENERAL_SERVICES_INSURANCE" }], checked_at: new Date().toISOString() }, error: null };
      const loaded = await loadSafeToSpend(student(rpc));
      expect(loaded.ok && loaded.value?.plan).toMatchObject({ longBillsMonthlyCents: 5_000, longBills: [{ name: "Geico", monthlyCents: 5_000 }] });
    });
  });

  // Dec 7, phase 3: the student's income answers.
  describe("income answers", () => {
    // A fixed day, not the real one. Counted back from the real date, the
    // gig's payouts line up like a paycheck on a schedule on some days (Sep
    // 30, Oct 30 and Nov 30 as seen from Dec 9, 2026), so the gig read as a
    // monthly job and three tests here failed on Dec 9, 10 and 11.
    const NOW = new Date("2026-12-08T17:00:00Z");
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const today = todayDate(NOW);
    // Money in on no schedule over 4 months (a gig), and an old row so the
    // history covers the last 3 full months.
    const gig = [-130, -100, -95, -70, -64, -40, -33, -12, -9].map((offset, index) => ({
      transaction_id: `g${index}`, account_id: "chk", posted_on: addDays(today, offset), amount_cents: -30_000 - index * 1_000, pending: false,
      category: "INCOME", category_detailed: "INCOME_OTHER_INCOME", merchant_name: "DoorDash", description: "DOORDASH PAYOUT",
    }));
    const rpc = (name: string) => (name === "my_recent_transactions" ? { data: gig, error: null } : { data: [], error: null });

    it("the tables not applied yet: nothing asked, the number as before, no warning", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      incomeAnswers = { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.income_answers' in the schema cache" } };
      paycheckAnswers = { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.paycheck_answers' in the schema cache" } };
      const loaded = await loadSafeToSpend(student(rpc));
      expect(loaded.ok && loaded.value?.income).toBeUndefined();
      expect(loaded.ok && loaded.value?.plan).toMatchObject({ incomeStatus: "not_found", dailyCents: 0, leastMonthlyCents: null });
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it("no answer yet: the average and lowest to ask with, and $0", async () => {
      const loaded = await loadSafeToSpend(student(rpc));
      expect(loaded.ok && loaded.value?.income).toMatchObject({ irregular: { months: 3 }, leastMonthlyCents: null, paycheckQuestion: null });
      expect(loaded.ok && loaded.value?.dailyCents).toBe(0);
    });

    // Audit, Dec 8: a Yes counts the job in this month's pace from the day
    // it was said (answered_at, on the student's calendar), not from the 1st
    // and not only from next month.
    it("a Yes saved today counts the job in this month's pace from today", async () => {
      const job = [-14, 0].map((offset, index) => ({
        transaction_id: `j${index}`, account_id: "chk", posted_on: addDays(today, offset), amount_cents: -50_000, pending: false,
        category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: null, description: "CAMPUS CAFE PAYROLL",
      }));
      const history = { transaction_id: "old", account_id: "chk", posted_on: addDays(today, -60), amount_cents: 500, pending: false, category: "FOOD_AND_DRINK", category_detailed: null, merchant_name: "Cafe", description: null };
      const rows = (name: string) => (name === "my_recent_transactions" ? { data: [...job, history], error: null } : { data: [], error: null });
      const asked = await loadSafeToSpend(student(rows));
      const key = asked.ok ? asked.value?.income?.paycheckQuestion?.key : undefined;
      expect(key).toMatch(/^[0-9a-f]{64}$/);
      paycheckAnswers = { data: [{ payer_key: key, answer: "yes", answered_at: new Date().toISOString() }], error: null };
      const loaded = await loadSafeToSpend(student(rows));
      expect(loaded.ok && loaded.value?.plan?.streams).toHaveLength(1);
      expect(loaded.ok && loaded.value?.plan?.rollover?.paceFrom).toBe(today.endsWith("-01") ? null : today);
      // Asked about it, the payer's bank is known; answered, it is listed by its name from today's reading (Dec 8).
      const askedRead = await readSafeToSpend(student(rows));
      expect(askedRead.ok && askedRead.value.answered).toEqual([{ key, answer: "yes", name: "Campus Cafe", accountId: "chk", bankId: BANK }]);
    });

    it("the payer asked about now: its bank, from the account its pay lands in, never sent to the browser", async () => {
      const job = [-14, 0].map((offset, index) => ({
        transaction_id: `k${index}`, account_id: "chk", posted_on: addDays(today, offset), amount_cents: -50_000, pending: false,
        category: "INCOME", category_detailed: "INCOME_WAGES", merchant_name: null, description: "CAMPUS CAFE PAYROLL",
      }));
      const history = { transaction_id: "old2", account_id: "chk", posted_on: addDays(today, -60), amount_cents: 500, pending: false, category: "FOOD_AND_DRINK", category_detailed: null, merchant_name: "Cafe", description: null };
      const read = await readSafeToSpend(student((name) => (name === "my_recent_transactions" ? { data: [...job, history], error: null } : { data: [], error: null })));
      expect(read.ok && read.value.askedBankId).toBe(BANK);
      expect(read.ok && read.value.safeToSpend?.income?.paycheckQuestion).toMatchObject({ kind: "confirm", name: "Campus Cafe" });
      expect(read.ok && Object.keys(read.value.safeToSpend?.income?.paycheckQuestion ?? {})).not.toContain("accountId");
    });

    it("answered: the planner counts it as the month's income", async () => {
      incomeAnswers = { data: { least_monthly_cents: "60800" }, error: null };
      const loaded = await loadSafeToSpend(student(rpc));
      // $608 a month, rent $600: (60,800 − 60,000) ÷ this month's days (31: 25.8 → 25¢ a day; 28: 28¢).
      expect(loaded.ok && loaded.value?.plan).toMatchObject({ incomeStatus: "found", leastMonthlyCents: 60_800, incomeMonthlyCents: 60_800, paceDailyCents: Math.floor(800 / daysPerMonthOn(todayDate())) });
      expect(loaded.ok && loaded.value?.income?.leastMonthlyCents).toBe(60_800);
    });
  });

  it("is today's model with the switch off", async () => {
    vi.stubEnv("SAFE_TO_SPEND_MODEL", "");
    const loaded = await loadSafeToSpend(student(() => ({ data: [], error: null })));
    expect(loaded.ok && loaded.value?.plan).toBeUndefined();
  });
});

// Option 2 (Ben, Dec 8): the numbers typed on This month that safe to spend counts.
describe("typedAmounts", () => {
  it("keeps income with the day it was typed, and need lines; leaves wants out", () => {
    const typed = typedAmounts([
      { line: "income", amount_cents: "50000", updated_at: "2026-12-08T17:00:00Z" },
      { line: "rent_and_bills", amount_cents: 43_000, updated_at: "2026-12-08T17:00:00Z" },
      { line: "groceries", amount_cents: 4_990, updated_at: null },
      { line: "eating_out", amount_cents: 9_000, updated_at: null },
    ]);
    expect(typed.income).toEqual({ monthlyCents: 50_000, typedOn: todayDate(new Date("2026-12-08T17:00:00Z")) });
    expect(typed.needs).toEqual({ rent_and_bills: 43_000, groceries: 4_990 });
  });

  it("nothing typed: none", () => {
    expect(typedAmounts([])).toEqual({ income: null, needs: {} });
  });
});
