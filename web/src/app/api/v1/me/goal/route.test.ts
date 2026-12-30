// Created with Claude Code (2026-11-26). PUT and DELETE /me/goal: only
// the session's own row, only sensible values, and the plan fixed when the
// goal is saved, on the app's calendar.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const auth = vi.hoisted(() => ({ authenticatedStudent: vi.fn() }));
vi.mock("@/lib/api/auth", () => auth);

// The month a goal has to fit in comes from safe to spend (loadSafeToSpend):
// null is no bank linked, a value with no plan is safe to spend v2 off.
const money = vi.hoisted(() => ({ loadSafeToSpend: vi.fn() }));
vi.mock("@/lib/plaid/store", () => money);

import { DELETE, PUT } from "./route";

type Result = { data: unknown; error: unknown };
type Calls = { table?: string; eq?: [string, string][]; upsert?: Record<string, unknown>; onConflict?: string; deleted?: boolean };

// A Supabase client whose goals table answers `existing` to the read before a
// save, `saved` to the save and `deleted` to a delete, recording what was asked.
function student({ existing = { data: null, error: null }, saved = { data: null, error: null }, deleted = { data: null, error: null } }: { existing?: Result; saved?: Result; deleted?: Result } = {}) {
  const calls: Calls = { eq: [] };
  const chain = {
    select: () => chain,
    eq: (column: string, value: string) => (calls.eq!.push([column, value]), chain),
    upsert: (values: Record<string, unknown>, options: { onConflict: string }) => ((calls.upsert = values), (calls.onConflict = options.onConflict), chain),
    delete: () => ((calls.deleted = true), chain),
    maybeSingle: async () => existing,
    single: async () => saved,
    then: (resolve: (value: Result) => unknown) => Promise.resolve(deleted).then(resolve),
  };
  return {
    calls,
    value: { studentId: "student-1", email: null, supabase: { from: (table: string) => ((calls.table = table), chain) } },
  };
}

const ROW = { preset: "emergency_fund", name: "Emergency fund", amount_cents: "124000", target_date: "2027-05-26", monthly_cents: "20667", accepted_monthly_cents: null, updated_at: "2026-11-26T15:00:00+00:00" };
const saved = (row: Record<string, unknown> = ROW) => ({ saved: { data: row, error: null } });
const BODY = { preset: "emergency_fund", name: "Emergency fund", amountCents: 124_000, targetDate: null };

const put = (body: unknown, type = "application/json") =>
  PUT(new Request("http://localhost/api/v1/me/goal", { method: "PUT", headers: { "content-type": type }, body: JSON.stringify(body) }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // Noon in Boston, November 26.
  vi.setSystemTime(new Date("2026-11-26T17:00:00Z"));
  money.loadSafeToSpend.mockResolvedValue({ ok: true, value: null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  auth.authenticatedStudent.mockReset();
  money.loadSafeToSpend.mockReset();
});

describe("PUT /me/goal", () => {
  it("saves the goal as the session's student, with its date and monthly amount fixed at the save", async () => {
    const s = student(saved({ ...ROW, preset: "trip", name: "Trip", amount_cents: 60_000, target_date: "2027-03-01", monthly_cents: 20_000 }));
    auth.authenticatedStudent.mockResolvedValue(s.value);
    const response = await put({ preset: "trip", name: "  Trip ", amountCents: 60_000, targetDate: "2027-03-01" });
    expect(response.status).toBe(200);
    expect(s.calls.upsert).toEqual({ student_id: "student-1", preset: "trip", name: "Trip", amount_cents: 60_000, target_date: "2027-03-01", target_date_chosen: true, monthly_cents: 20_000 });
    expect(s.calls.onConflict).toBe("student_id");
    expect(((await response.json()) as { goal: unknown }).goal).toMatchObject({ targetDate: "2027-03-01", monthlyCents: 20_000 });
  });

  it("fixes a goal with no date at 6 months from the save, with the date left out or null", async () => {
    for (const body of [{ preset: "emergency_fund", name: "Emergency fund", amountCents: 124_000 }, BODY]) {
      const s = student(saved());
      auth.authenticatedStudent.mockResolvedValue(s.value);
      expect((await put(body)).status).toBe(200);
      expect(s.calls.upsert).toMatchObject({ target_date: "2027-05-26", monthly_cents: 20_667 });
    }
  });

  it("sets nothing aside for Pay off my card", async () => {
    const s = student(saved({ ...ROW, preset: "pay_off_card", name: "Pay off my card", amount_cents: 31_000, monthly_cents: 0 }));
    auth.authenticatedStudent.mockResolvedValue(s.value);
    expect((await put({ preset: "pay_off_card", name: "Pay off my card", amountCents: 31_000 })).status).toBe(200);
    expect(s.calls.upsert).toMatchObject({ preset: "pay_off_card", monthly_cents: 0 });
  });

  it("records whether the student picked the date", async () => {
    let s = student(saved());
    auth.authenticatedStudent.mockResolvedValue(s.value);
    await put({ ...BODY, targetDate: "2027-03-01" });
    expect(s.calls.upsert).toMatchObject({ target_date: "2027-03-01", target_date_chosen: true });
    s = student(saved());
    auth.authenticatedStudent.mockResolvedValue(s.value);
    await put(BODY);
    expect(s.calls.upsert).toMatchObject({ target_date: "2027-05-26", target_date_chosen: false });
  });

  it("keeps a goal with no date where it was when it is saved again unchanged, and its monthly amount", async () => {
    // Saved weeks ago with no date: 6 months from then, $200 a month.
    const earlier = { data: { preset: "emergency_fund", amount_cents: "124000", target_date: "2027-04-20", monthly_cents: "20000", target_date_chosen: false }, error: null };
    const s = student({ existing: earlier, ...saved() });
    auth.authenticatedStudent.mockResolvedValue(s.value);
    expect((await put(BODY)).status).toBe(200);
    expect(s.calls.upsert).toMatchObject({ target_date: "2027-04-20", target_date_chosen: false, monthly_cents: 20_000 });
  });

  it("keeps the stored monthly amount when the amount and date are unchanged, and works it out again when they change", async () => {
    // Saved weeks ago at $200 a month; today there are fewer months left.
    const earlier = { data: { preset: "emergency_fund", amount_cents: "124000", target_date: "2027-05-26", monthly_cents: "20000" }, error: null };
    let s = student({ existing: earlier, ...saved() });
    auth.authenticatedStudent.mockResolvedValue(s.value);
    expect((await put({ ...BODY, targetDate: "2027-05-26" })).status).toBe(200);
    expect(s.calls.upsert).toMatchObject({ monthly_cents: 20_000 });
    s = student({ existing: earlier, ...saved() });
    auth.authenticatedStudent.mockResolvedValue(s.value);
    expect((await put({ ...BODY, amountCents: 150_000, targetDate: "2027-05-26" })).status).toBe(200);
    expect(s.calls.upsert).toMatchObject({ monthly_cents: 25_000 });
  });

  it("names a preset goal itself, whatever the body says, and needs no name for one", async () => {
    for (const body of [{ ...BODY, preset: "trip", name: "Anything at all" }, { preset: "trip", amountCents: 60_000 }]) {
      const s = student(saved());
      auth.authenticatedStudent.mockResolvedValue(s.value);
      expect((await put(body)).status).toBe(200);
      expect(s.calls.upsert).toMatchObject({ preset: "trip", name: "Trip" });
    }
  });

  it("keeps what the student typed for Something else, without invisible characters, and refuses a name with nothing visible", async () => {
    let s = student(saved());
    auth.authenticatedStudent.mockResolvedValue(s.value);
    expect((await put({ preset: "other", name: " \u200bLaptop\u200d ", amountCents: 90_000 })).status).toBe(200);
    expect(s.calls.upsert).toMatchObject({ preset: "other", name: "Laptop" });
    for (const name of ["\u200b\u200c\u200d", "\u2060 \ufeff", "\u00a0\u3000", "\u3164", "\u2800", "\uffa0", "\u0301", undefined]) {
      s = student(saved());
      auth.authenticatedStudent.mockResolvedValue(s.value);
      expect((await put({ preset: "other", name, amountCents: 90_000 })).status, JSON.stringify(name)).toBe(400);
      expect(s.calls.upsert).toBeUndefined();
    }
  });

  it("never takes a student id from the body", async () => {
    const s = student(saved());
    auth.authenticatedStudent.mockResolvedValue(s.value);
    expect((await put({ ...BODY, studentId: "student-2" })).status).toBe(400);
    expect((await put({ ...BODY, student_id: "student-2" })).status).toBe(400);
    expect(s.calls.upsert).toBeUndefined();
  });

  it("refuses an amount of nothing, a negative one, cents that are not whole, and more than $1,000,000", async () => {
    const s = student(saved());
    auth.authenticatedStudent.mockResolvedValue(s.value);
    for (const amountCents of [0, -100, 10.5, 100_000_001, "1000"]) expect((await put({ ...BODY, amountCents })).status, String(amountCents)).toBe(400);
    expect(s.calls.upsert).toBeUndefined();
  });

  it("refuses a preset it does not know, Start investing included, and a name that is blank or too long", async () => {
    auth.authenticatedStudent.mockResolvedValue(student(saved()).value);
    expect((await put({ ...BODY, preset: "start_investing" })).status).toBe(400);
    expect((await put({ ...BODY, preset: "" })).status).toBe(400);
    expect((await put({ ...BODY, preset: "other", name: "   " })).status).toBe(400);
    expect((await put({ ...BODY, preset: "other", name: "x".repeat(41) })).status).toBe(400);
  });

  it("takes a date from today to 30 years out, and refuses one before or after", async () => {
    const s = student(saved());
    auth.authenticatedStudent.mockResolvedValue(s.value);
    expect((await put({ ...BODY, targetDate: "2026-11-25" })).status).toBe(400);
    expect((await put({ ...BODY, targetDate: "2056-11-27" })).status).toBe(400);
    expect((await put({ ...BODY, targetDate: "2026-02-30" })).status).toBe(400);
    expect((await put({ ...BODY, targetDate: "next year" })).status).toBe(400);
    expect(s.calls.upsert).toBeUndefined();
    expect((await put({ ...BODY, targetDate: "2026-11-26" })).status).toBe(200);
    expect((await put({ ...BODY, targetDate: "2056-11-26" })).status).toBe(200);
  });

  it("reads only a JSON body", async () => {
    const s = student(saved());
    auth.authenticatedStudent.mockResolvedValue(s.value);
    expect((await put(BODY, "text/plain")).status).toBe(400);
    expect(s.calls.upsert).toBeUndefined();
  });

  it("needs a session, and answers 503 when the save fails", async () => {
    auth.authenticatedStudent.mockResolvedValue(null);
    expect((await put(BODY)).status).toBe(401);
    vi.spyOn(console, "error").mockImplementation(() => {});
    auth.authenticatedStudent.mockResolvedValue(student({ saved: { data: null, error: { code: "23514", message: "check" } } }).value);
    expect((await put(BODY)).status).toBe(503);
  });
});

// Ben, Dec 9: "we should just not allow students to set a goal that is not
// possible with their income." Staging, Dec 8: Trip, $1,500 by Jun 1 saved
// over a month that left $180, and Home showed $0 a day.
describe("PUT /me/goal, a goal must fit after the bills", () => {
  // Safe to spend v2's month: what is left with the savings goal counted.
  const month = (leftMonthlyCents: number, savingsMonthlyCents = 0, incomeFound = true) =>
    money.loadSafeToSpend.mockResolvedValue({ ok: true, value: { plan: { incomeFound, leftMonthlyCents, savingsMonthlyCents } } });
  // $1,500 by May 26 is 6 months from Nov 26: $250 a month.
  const TRIP = { preset: "trip", amountCents: 150_000, targetDate: "2027-05-26" };
  const error = async (response: Response) => ((await response.json()) as { error: { code: string; message: string; details?: unknown } }).error;

  it("refuses a goal that needs more a month than fits, with the student's numbers, and saves nothing", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const s = student(saved());
    auth.authenticatedStudent.mockResolvedValue(s.value);
    month(18_000);
    const response = await put(TRIP);
    expect(response.status).toBe(409);
    expect(await error(response)).toEqual({
      code: "goal_does_not_fit",
      message: "This goal needs $250 a month. $180 fits after your bills.",
      details: { monthlyCents: 25_000, fitsCents: 18_000 },
    });
    expect(s.calls.upsert).toBeUndefined();
  });

  it("saves a goal that needs exactly what fits, and refuses one a cent over", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let s = student(saved());
    auth.authenticatedStudent.mockResolvedValue(s.value);
    month(25_000);
    expect((await put(TRIP)).status).toBe(200);
    expect(s.calls.upsert).toMatchObject({ monthly_cents: 25_000 });
    s = student(saved());
    auth.authenticatedStudent.mockResolvedValue(s.value);
    month(24_999);
    expect((await put(TRIP)).status).toBe(409);
    expect(s.calls.upsert).toBeUndefined();
  });

  it("counts the savings goal the student has now as room, since the plan replaces it", async () => {
    const s = student(saved());
    auth.authenticatedStudent.mockResolvedValue(s.value);
    month(5_000, 20_000);
    expect((await put(TRIP)).status).toBe(200);
  });

  it("says so plainly when the bills already use all the pay", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const s = student(saved());
    auth.authenticatedStudent.mockResolvedValue(s.value);
    month(-12_000);
    const response = await put(TRIP);
    expect(response.status).toBe(409);
    expect(await error(response)).toMatchObject({ message: "Your bills already use all your pay. Nothing is left to set aside.", details: { monthlyCents: 25_000, fitsCents: 0 } });
    expect(s.calls.upsert).toBeUndefined();
  });

  it("does not judge when there is nothing to judge against: no bank, safe to spend v2 off, or no pay found", async () => {
    for (const value of [null, { plan: undefined }, { plan: { incomeFound: false, leftMonthlyCents: -95_000, savingsMonthlyCents: 0 } }]) {
      const s = student(saved());
      auth.authenticatedStudent.mockResolvedValue(s.value);
      money.loadSafeToSpend.mockResolvedValue({ ok: true, value });
      expect((await put(TRIP)).status, JSON.stringify(value)).toBe(200);
      expect(s.calls.upsert).toMatchObject({ monthly_cents: 25_000 });
    }
  });

  it("never blocks Pay off my card, which sets nothing aside, and does not read the month for it", async () => {
    const s = student(saved({ ...ROW, preset: "pay_off_card", name: "Pay off my card", amount_cents: 31_000, monthly_cents: 0 }));
    auth.authenticatedStudent.mockResolvedValue(s.value);
    month(-12_000);
    expect((await put({ preset: "pay_off_card", amountCents: 31_000 })).status).toBe(200);
    expect(money.loadSafeToSpend).not.toHaveBeenCalled();
  });

  it("judges the monthly amount it is about to write: the kept one for a goal saved again unchanged", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // Saved weeks ago at $200 a month; planned from today it would be $250.
    const earlier = { data: { preset: "trip", amount_cents: "150000", target_date: "2027-05-26", target_date_chosen: true, monthly_cents: "20000" }, error: null };
    let s = student({ existing: earlier, ...saved() });
    auth.authenticatedStudent.mockResolvedValue(s.value);
    month(20_000);
    expect((await put(TRIP)).status).toBe(200);
    expect(s.calls.upsert).toMatchObject({ monthly_cents: 20_000 });
    // The same goal once the month leaves less: refused, and the saved goal is not touched.
    s = student({ existing: earlier, ...saved() });
    auth.authenticatedStudent.mockResolvedValue(s.value);
    month(-5_000, 20_000);
    const response = await put(TRIP);
    expect(response.status).toBe(409);
    expect(await error(response)).toMatchObject({ details: { monthlyCents: 20_000, fitsCents: 15_000 } });
    expect(s.calls.upsert).toBeUndefined();
    expect(s.calls.deleted).toBeUndefined();
  });

  it("answers 503 and saves nothing when the month cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const s = student(saved());
    auth.authenticatedStudent.mockResolvedValue(s.value);
    money.loadSafeToSpend.mockResolvedValue({ ok: false, error: { code: "57014", message: "timeout" } });
    expect((await put(TRIP)).status).toBe(503);
    expect(s.calls.upsert).toBeUndefined();
  });
});

describe("DELETE /me/goal", () => {
  it("removes only the student's own goal through remove_goal(), and says whether its set-aside went too", async () => {
    for (const [outcome, cleared] of [["cleared", true], ["kept", false], ["none", false]] as const) {
      const rpc = vi.fn(async () => ({ data: outcome, error: null }));
      auth.authenticatedStudent.mockResolvedValue({ studentId: "student-1", email: null, supabase: { rpc } });
      const response = await DELETE();
      expect(response.status, outcome).toBe(200);
      expect(rpc).toHaveBeenCalledWith("remove_goal");
      expect(await response.json()).toEqual({ setAsideCleared: cleared });
    }
  });

  it("needs a session, and answers 503 when the database fails", async () => {
    auth.authenticatedStudent.mockResolvedValue(null);
    expect((await DELETE()).status).toBe(401);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const rpc = vi.fn(async () => ({ data: null, error: { code: "42883", message: "no function" } }));
    auth.authenticatedStudent.mockResolvedValue({ studentId: "student-1", email: null, supabase: { rpc } });
    expect((await DELETE()).status).toBe(503);
  });
});
