// Created with Claude Code (2026-12-09). The next step email's part of the
// daily job: off by default, card reminders first, a small cap, and a
// failure that never throws. Who is due is the database's rule
// (claim_next_step_emails), tested in
// supabase/tests/database/next_step_emails.test.sql.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { ServerEvent } from "@/lib/analytics-server";
import type { ServiceClient } from "@/lib/supabase/service";

import { NEXT_STEP_EMAIL_LIMIT } from "./next-step-email";
import { nextStepEmailRoom, runNextStepEmails } from "./next-step-job";

const config = { resendApiKey: "re_test_fake", fromEmail: "Cense <r@example.test>", appUrl: "https://app.test", unsubscribeSecret: "test-secret" }; // gitleaks:allow
const row = (n: number, step = "your_goals") => ({
  email_id: `00000000-0000-4000-8000-00000000000${n}`, student_id: `00000000-0000-4000-8000-0000000000b${n}`, step, email: `s${n}@example.test`,
});

type Answer = { data: unknown; error: { code?: string } | null };

// The service client: each rpc name answers from its own queue, else ok. No
// student has turned Analytics off (the one profiles read).
function database(answers: Record<string, Answer[]> = {}) {
  const calls: { name: string; args?: unknown }[] = [];
  const supabase = {
    rpc: async (name: string, args?: unknown) => {
      calls.push({ name, args });
      return answers[name]?.shift() ?? { data: name === "mark_next_step_email_sent" ? true : name === "release_next_step_email" ? false : null, error: null };
    },
    from: () => ({
      select: () => ({
        in: async (_column: string, ids: string[]) => ({ data: ids.map((id) => ({ student_id: id, analytics_opted_out_at: null })), error: null }),
      }),
    }),
  } as unknown as ServiceClient;
  return { supabase, calls };
}

const resend = (...responses: Response[]) => vi.fn(async () => responses.shift() ?? Response.json({ id: "x" }));
const noSleep = async () => {};

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("nextStepEmailRoom", () => {
  // card reminders claimed this run -> next step emails the run may claim
  it.each([
    [0, 10],
    [1, 10],
    [39, 10],
    [40, 10],
    [41, 9],
    [45, 5],
    [49, 1],
    [50, 0],
    [60, 0],
    [-3, 10],
  ])("after %i card reminders there is room for %i", (reminders, room) => {
    expect(nextStepEmailRoom(reminders)).toBe(room);
    expect(nextStepEmailRoom(reminders)).toBeLessThanOrEqual(NEXT_STEP_EMAIL_LIMIT);
  });
});

describe("runNextStepEmails", () => {
  it("switched off: asks the database nothing and sends nothing", async () => {
    const { supabase, calls } = database({ claim_next_step_emails: [{ data: [row(1)], error: null }] });
    const fetchMock = resend();
    const capture = vi.fn();
    expect(await runNextStepEmails(supabase, config, { enabled: false, remindersClaimed: 0, fetch: fetchMock, sleep: noSleep, capture })).toEqual({
      on: false, claimed: 0, sent: 0, failed: 0, unconfirmed: 0, deferred: 0, abandoned: 0, claimFailed: false,
    });
    expect(calls).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
  });

  it("is off unless NEXT_STEP_EMAILS is exactly on", async () => {
    for (const value of [undefined, "", "off", "true", "1", "ON "]) {
      if (value === undefined) vi.stubEnv("NEXT_STEP_EMAILS", "");
      else vi.stubEnv("NEXT_STEP_EMAILS", value);
      const { supabase, calls } = database();
      const result = await runNextStepEmails(supabase, config, { remindersClaimed: 0, fetch: resend(), sleep: noSleep, capture: vi.fn() });
      expect(result.on, String(value)).toBe(false);
      expect(calls).toEqual([]);
    }
    vi.stubEnv("NEXT_STEP_EMAILS", "on");
    const { supabase, calls } = database();
    expect((await runNextStepEmails(supabase, config, { remindersClaimed: 0, fetch: resend(), sleep: noSleep, capture: vi.fn() })).on).toBe(true);
    expect(calls.map((call) => call.name)).toEqual(["claim_next_step_emails"]);
  });

  it("asks for the cap and only the steps that are on, sends each, marks it and counts it as reminder_sent", async () => {
    const { supabase, calls } = database({ claim_next_step_emails: [{ data: [row(1, "link_bank"), row(2, "your_goals")], error: null }] });
    const fetchMock = resend();
    const captured: ServerEvent[][] = [];
    const result = await runNextStepEmails(supabase, config, {
      enabled: true, remindersClaimed: 0, fetch: fetchMock, sleep: noSleep, capture: async (events) => void captured.push(events),
    });
    expect(result).toEqual({ on: true, claimed: 2, sent: 2, failed: 0, unconfirmed: 0, deferred: 0, abandoned: 0, claimFailed: false });
    expect(calls[0]).toEqual({
      name: "claim_next_step_emails",
      args: { p_limit: 10, p_steps: ["link_bank", "check_budget", "turn_on_autopay", "start_emergency_fund", "find_a_card", "your_goals"] },
    });
    expect(calls.slice(1)).toEqual([
      { name: "mark_next_step_email_sent", args: { p_id: row(1).email_id } },
      { name: "mark_next_step_email_sent", args: { p_id: row(2).email_id } },
    ]);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe(`next-step-${row(1).email_id}`);
    const sent = JSON.parse(init.body as string);
    expect(sent).toMatchObject({ from: config.fromEmail, to: ["s1@example.test"], subject: "Your next step: Link your bank" });
    expect(sent.text).toContain("Open Cense: https://app.test/home?reminder=next_step");
    expect(sent.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(sent.headers["List-Unsubscribe"]).toMatch(/^<https:\/\/app\.test\/api\/v1\/reminders\/unsubscribe\?token=.+>$/);

    expect(captured).toEqual([[
      { event: "reminder_sent", studentId: row(1).student_id, properties: { kind: "next_step" }, uuid: row(1).email_id },
      { event: "reminder_sent", studentId: row(2).student_id, properties: { kind: "next_step" }, uuid: row(2).email_id },
    ]]);
    // counts and codes only in the logs
    const logs = JSON.stringify([vi.mocked(console.log).mock.calls, vi.mocked(console.error).mock.calls]);
    for (const secret of ["s1@example.test", row(1).student_id, config.resendApiKey]) expect(logs).not.toContain(secret);
  });

  it("card reminders count against the run: 45 claimed leaves room for 5, and 50 for none", async () => {
    const some = database();
    await runNextStepEmails(some.supabase, config, { enabled: true, remindersClaimed: 45, fetch: resend(), sleep: noSleep, capture: vi.fn() });
    expect(some.calls[0].args).toMatchObject({ p_limit: 5 });

    const full = database({ claim_next_step_emails: [{ data: [row(1)], error: null }] });
    const fetchMock = resend();
    const result = await runNextStepEmails(full.supabase, config, { enabled: true, remindersClaimed: 50, fetch: fetchMock, sleep: noSleep, capture: vi.fn() });
    expect(result).toMatchObject({ on: true, claimed: 0, sent: 0 });
    // none claimed, so none uses one of its three attempts
    expect(full.calls).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("claims none when the run's time is already spent", async () => {
    const { supabase, calls } = database({ claim_next_step_emails: [{ data: [row(1)], error: null }] });
    const fetchMock = resend();
    const result = await runNextStepEmails(supabase, config, { enabled: true, remindersClaimed: 3, startedAt: 0, now: () => 46_000, fetch: fetchMock, sleep: noSleep, capture: vi.fn() });
    expect(result).toMatchObject({ claimed: 0, sent: 0, deferred: 0 });
    expect(calls).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("releases what it claimed but ran out of time to send", async () => {
    let clock = 0;
    const { supabase, calls } = database({ claim_next_step_emails: [{ data: [row(1), row(2)], error: null }] });
    const fetchMock = vi.fn(async () => {
      clock = 46_000;
      return Response.json({ id: "x" });
    });
    const result = await runNextStepEmails(supabase, config, { enabled: true, remindersClaimed: 0, startedAt: 0, now: () => clock, fetch: fetchMock, sleep: noSleep, capture: vi.fn() });
    expect(result).toMatchObject({ claimed: 2, sent: 1, deferred: 1, failed: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(calls.at(-1)).toEqual({ name: "release_next_step_email", args: { p_id: row(2).email_id } });
  });

  it("a failed send is released, counted and never thrown; the last attempt is abandoned", async () => {
    const { supabase, calls } = database({
      claim_next_step_emails: [{ data: [row(1), row(2), row(3)], error: null }],
      release_next_step_email: [{ data: false, error: null }, { data: true, error: null }],
    });
    const fetchMock = resend(new Response("{}", { status: 500 }), new Response("{}", { status: 429 }));
    const captured: ServerEvent[][] = [];
    const result = await runNextStepEmails(supabase, config, {
      enabled: true, remindersClaimed: 0, fetch: fetchMock, sleep: noSleep, capture: async (events) => void captured.push(events),
    });
    expect(result).toEqual({ on: true, claimed: 3, sent: 1, failed: 2, unconfirmed: 0, deferred: 0, abandoned: 1, claimFailed: false });
    expect(calls.map((call) => call.name)).toEqual(["claim_next_step_emails", "release_next_step_email", "release_next_step_email", "mark_next_step_email_sent"]);
    // only the one that went out is counted
    expect(captured[0].map((event) => event.uuid)).toEqual([row(3).email_id]);
  });

  it("sends nothing for a step this build does not know", async () => {
    const { supabase, calls } = database({ claim_next_step_emails: [{ data: [row(1, "a_new_step")], error: null }] });
    const fetchMock = resend();
    const result = await runNextStepEmails(supabase, config, { enabled: true, remindersClaimed: 0, fetch: fetchMock, sleep: noSleep, capture: vi.fn() });
    expect(result).toMatchObject({ claimed: 1, sent: 0, failed: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(calls.map((call) => call.name)).toEqual(["claim_next_step_emails", "release_next_step_email"]);
  });

  it("reports a claim that fails (the migration not applied) without throwing", async () => {
    const failed = database({ claim_next_step_emails: [{ data: null, error: { code: "PGRST202" } }] });
    const fetchMock = resend();
    expect(await runNextStepEmails(failed.supabase, config, { enabled: true, remindersClaimed: 0, fetch: fetchMock, sleep: noSleep, capture: vi.fn() })).toMatchObject({
      on: true, claimed: 0, sent: 0, claimFailed: true,
    });
    expect(fetchMock).not.toHaveBeenCalled();

    const thrown = { rpc: async () => { throw new Error("network"); }, from: () => ({}) } as unknown as ServiceClient;
    expect(await runNextStepEmails(thrown, config, { enabled: true, remindersClaimed: 0, fetch: fetchMock, sleep: noSleep, capture: vi.fn() })).toMatchObject({ claimFailed: true });
  });

  it("an email sent but not marked is unconfirmed, tried twice, and not counted", async () => {
    const { supabase, calls } = database({
      claim_next_step_emails: [{ data: [row(1)], error: null }],
      mark_next_step_email_sent: [{ data: null, error: { code: "57014" } }, { data: null, error: { code: "57014" } }],
    });
    const capture = vi.fn();
    const result = await runNextStepEmails(supabase, config, { enabled: true, remindersClaimed: 0, fetch: resend(), sleep: noSleep, capture });
    expect(result).toMatchObject({ claimed: 1, sent: 0, unconfirmed: 1 });
    expect(calls.filter((call) => call.name === "mark_next_step_email_sent")).toHaveLength(2);
    expect(capture).toHaveBeenCalledWith([]);
  });

  it("waits Resend's interval before each email, also after the card reminder before the first", async () => {
    const sleeps: number[] = [];
    const sleep = async (ms: number) => void sleeps.push(ms);
    const first = database({ claim_next_step_emails: [{ data: [row(1), row(2)], error: null }] });
    await runNextStepEmails(first.supabase, config, { enabled: true, remindersClaimed: 0, fetch: resend(), sleep, capture: vi.fn() });
    expect(sleeps).toEqual([550]);
    sleeps.length = 0;
    const after = database({ claim_next_step_emails: [{ data: [row(1), row(2)], error: null }] });
    await runNextStepEmails(after.supabase, config, { enabled: true, remindersClaimed: 4, fetch: resend(), sleep, capture: vi.fn() });
    expect(sleeps).toEqual([550, 550]);
  });
});
