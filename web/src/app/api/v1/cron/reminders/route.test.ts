import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const service = vi.hoisted(() => ({ createServiceClient: vi.fn() }));
vi.mock("@/lib/supabase/service", () => service);

const cleanup = vi.hoisted(() => ({ runAccountCleanupWithHeartbeat: vi.fn() }));
vi.mock("@/lib/plaid/account-cleanup", () => cleanup);
const CLEANUP = { claimed: 0, removed: 0, failed: 0, gaveUp: 0, unavailable: false, deferred: false };

import { verifyUnsubscribeToken } from "@/lib/reminders/unsubscribe-token";

import { GET } from "./route";

// Obvious fakes, never real keys.
const ENV = {
  CRON_SECRET: "test-cron-secret", // gitleaks:allow
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key", // gitleaks:allow
  RESEND_API_KEY: "re_test_fake", // gitleaks:allow
  REMINDER_FROM_EMAIL: "Cense <reminders@send.example.test>",
  REMINDER_UNSUBSCRIBE_SECRET: "test-unsubscribe-secret", // gitleaks:allow
  APP_BASE_URL: "https://app.test/",
};
const STUDENT = "00000000-0000-4000-8000-0000000000aa";
type Result = { data: unknown; error: { code?: string; message: string } | null };

const claimed = (over: Record<string, unknown> = {}) => ({
  reminder_id: "00000000-0000-4000-8000-0000000000a1", student_id: STUDENT, kind: "statement_closing",
  occurrence: "2026-11-12", email: "student@example.test", card_id: "capital-one-savor-students", card_name: null,
  credit_limit_cents: 50_000, autopay_status: "off", payment_due_day: 9, time_zone: "America/New_York", ...over,
});

// The job's one table read (claimed cards' spend limits, and the analytics
// consent read): no rows.
const from = () => ({ select: () => ({ in: async () => ({ data: [], error: null }) }) });

// The service client: each rpc name answers from its own queue (or ok/null).
function database(answers: Record<string, Result[]> = {}) {
  const calls: { name: string; args?: unknown }[] = [];
  service.createServiceClient.mockReturnValue({
    rpc: async (name: string, args?: unknown) => {
      calls.push({ name, args });
      return answers[name]?.shift() ?? { data: name === "mark_reminder_sent" ? true : null, error: null };
    },
    from,
  });
  return calls;
}

// Resend answers from `responses` (or 200). Heartbeat and analytics calls are
// kept apart in `others`, so the Resend assertions see only emails.
const others: { url: string; body: string }[] = [];
function resend(...responses: Response[]) {
  const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).includes("/emails")) {
      return responses.shift() ?? Response.json({ id: "email-id" });
    }
    others.push({ url: String(url), body: String(init?.body ?? "") });
    return new Response("OK");
  });
  vi.stubGlobal("fetch", fetchMock);
  return { emails: () => fetchMock.mock.calls.filter(([url]) => String(url).includes("/emails")) };
}

const cron = (authorization: string | null = `Bearer ${ENV.CRON_SECRET}`) =>
  GET(new Request("https://app.test/api/v1/cron/reminders", { headers: authorization ? { authorization } : {} }));

beforeEach(() => {
  cleanup.runAccountCleanupWithHeartbeat.mockReset();
  cleanup.runAccountCleanupWithHeartbeat.mockResolvedValue(CLEANUP);
  others.length = 0;
  for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  service.createServiceClient.mockReset();
});

describe("GET /cron/reminders", () => {
  it("refuses a missing or wrong secret, and everything when no secret is set", async () => {
    const calls = database();
    expect((await cron(null)).status).toBe(401);
    expect((await cron("Bearer wrong")).status).toBe(401);
    expect((await cron(ENV.CRON_SECRET)).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await cron("Bearer ")).status).toBe(401);
    expect((await cron(`Bearer ${ENV.CRON_SECRET}`)).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("names a missing email setting in the log and sends nothing, but still raises the follow-ups", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const calls = database();
    const response = await cron();
    expect(response.status).toBe(500);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).toContain("RESEND_API_KEY");
    expect(calls.map((call) => call.name)).toEqual(["purge_old_quota_rows", "raise_reminder_follow_ups"]);
    expect(cleanup.runAccountCleanupWithHeartbeat).toHaveBeenCalledWith(service.createServiceClient.mock.results[0].value, expect.objectContaining({ startedAt: expect.any(Number) }));
    expect(service.createServiceClient).toHaveBeenCalledTimes(1);
  });

  it("stops before the database without the service role", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const calls = database();
    expect((await cron()).status).toBe(500);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(calls).toEqual([]);
    expect(cleanup.runAccountCleanupWithHeartbeat).not.toHaveBeenCalled();
  });

  it("counts the follow-ups' time against the sending budget", async () => {
    // Slow follow-ups use up the budget: the email is deferred, not started
    // with seconds left in Vercel's limit.
    let clock = 0;
    const now = vi.spyOn(Date, "now").mockImplementation(() => clock);
    const calls: string[] = [];
    service.createServiceClient.mockReturnValue({
      rpc: async (name: string) => {
        calls.push(name);
        if (name === "raise_reminder_follow_ups") clock = 46_000;
        if (name === "claim_due_reminders") return { data: [claimed()], error: null };
        return { data: null, error: null };
      },
      from,
    });
    const fetchMock = resend();
    const body = await (await cron()).json();
    now.mockRestore();
    expect(body).toMatchObject({ claimed: 1, sent: 0, deferred: 1 });
    expect(fetchMock.emails()).toHaveLength(0);
    expect(calls).toContain("release_reminder_claim");
  });

  it("refreshes, claims, sends through Resend and marks sent, answering with counts only", async () => {
    const calls = database({ claim_due_reminders: [{ data: [claimed()], error: null }] });
    const fetchMock = resend();

    const response = await cron();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ claimed: 1, sent: 1, failed: 0, unconfirmed: 0, deferred: 0, abandoned: 0, refreshed: true, followUps: { raised: 0, skipped: 0, failed: false }, plaidCleanup: CLEANUP });
    expect(calls.map((call) => call.name)).toEqual([
      "purge_old_quota_rows",
      "raise_reminder_follow_ups",
      "refresh_all_reminders",
      "claim_due_reminders",
      "mark_reminder_sent",
    ]);
    expect(calls[4].args).toEqual({ p_reminder_id: claimed().reminder_id });
    expect(service.createServiceClient).toHaveBeenCalledWith(ENV.SUPABASE_SERVICE_ROLE_KEY);

    const [url, init] = fetchMock.emails()[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${ENV.RESEND_API_KEY}`);
    expect(headers["Idempotency-Key"]).toBe(`reminder-${claimed().reminder_id}`);
    const sent = JSON.parse(init.body as string);
    expect(sent).toMatchObject({ from: ENV.REMINDER_FROM_EMAIL, to: ["student@example.test"], subject: "Your statement closes Thu. Quick move?" });
    expect(sent.text).toContain("$150 or less");
    expect(sent.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    const unsubscribe = /^<(https:\/\/app\.test\/api\/v1\/reminders\/unsubscribe\?token=(.+))>$/.exec(sent.headers["List-Unsubscribe"]);
    expect(unsubscribe).not.toBeNull();
    expect(sent.html).toContain(unsubscribe![1]);
    expect(verifyUnsubscribeToken(unsubscribe![2], ENV.REMINDER_UNSUBSCRIBE_SECRET)).toBe(STUDENT);

    // nothing about the student in the answer or the logs
    const logs = JSON.stringify([vi.mocked(console.log).mock.calls, vi.mocked(console.error).mock.calls]);
    for (const secret of ["student@example.test", "Savor", ENV.RESEND_API_KEY, ENV.SUPABASE_SERVICE_ROLE_KEY, STUDENT]) {
      expect(logs).not.toContain(secret);
      expect(JSON.stringify(body)).not.toContain(secret);
    }
  });

  it("releases the claim when Resend refuses, and logs only the status and error name", async () => {
    const calls = database({ claim_due_reminders: [{ data: [claimed()], error: null }] });
    resend(Response.json({ statusCode: 422, name: "validation_error", message: "Invalid `to` field: student@example.test" }, { status: 422 }));

    const body = await (await cron()).json();
    expect(body).toMatchObject({ claimed: 1, sent: 0, failed: 1 });
    expect(calls.map((call) => call.name)).toEqual([
      "purge_old_quota_rows",
      "raise_reminder_follow_ups",
      "refresh_all_reminders",
      "claim_due_reminders",
      "release_reminder_claim",
    ]);
    const logs = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logs).toContain("validation_error");
    expect(logs).not.toContain("student@example.test");
  });

  it("releases the claim when Resend cannot be reached", async () => {
    const calls = database({ claim_due_reminders: [{ data: [claimed()], error: null }] });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    expect(await (await cron()).json()).toMatchObject({ failed: 1, sent: 0 });
    expect(calls.at(-1)?.name).toBe("release_reminder_claim");
  });

  it("sends exactly what the claim returns: one per student is the database's call", async () => {
    // claim_due_reminders already kept one per student; the route sends each row once
    const rows = [claimed(), claimed({ reminder_id: "00000000-0000-4000-8000-0000000000a2", student_id: "00000000-0000-4000-8000-0000000000bb", kind: "payment_due", occurrence: "2026-12-09" })];
    const calls = database({ claim_due_reminders: [{ data: rows, error: null }] });
    const fetchMock = resend();
    expect(await (await cron()).json()).toMatchObject({ claimed: 2, sent: 2 });
    expect(fetchMock.emails()).toHaveLength(2);
    expect(calls.find((call) => call.name === "claim_due_reminders")?.args).toEqual({ p_limit: 50 });
    expect(calls.filter((call) => call.name === "mark_reminder_sent").map((call) => call.args)).toEqual(rows.map((row) => ({ p_reminder_id: row.reminder_id })));
  });

  it("sends nothing when nothing is due", async () => {
    database({ claim_due_reminders: [{ data: [], error: null }] });
    const fetchMock = resend();
    expect(await (await cron()).json()).toEqual({ claimed: 0, sent: 0, failed: 0, unconfirmed: 0, deferred: 0, abandoned: 0, refreshed: true, followUps: { raised: 0, skipped: 0, failed: false }, plaidCleanup: CLEANUP });
    expect(fetchMock.emails()).toHaveLength(0);
  });

  it("answers 503 when the claim fails, and keeps going when only the refresh fails", async () => {
    database({ claim_due_reminders: [{ data: null, error: { code: "PGRST000", message: "down" } }] });
    expect((await cron()).status).toBe(503);
    database({ refresh_all_reminders: [{ data: null, error: { code: "57014", message: "timeout" } }], claim_due_reminders: [{ data: [claimed()], error: null }] });
    resend();
    expect(await (await cron()).json()).toMatchObject({ sent: 1 });
  });

  it("counts a sent email it could not mark as unconfirmed, without releasing it", async () => {
    const failure = { data: null, error: { code: "PGRST000", message: "down" } };
    const calls = database({ claim_due_reminders: [{ data: [claimed()], error: null }], mark_reminder_sent: [failure, failure] });
    resend();
    expect(await (await cron()).json()).toMatchObject({ sent: 0, unconfirmed: 1 });
    expect(calls.map((call) => call.name)).not.toContain("release_reminder_claim");
  });

  it("counts a reminder whose last attempt failed as abandoned", async () => {
    database({ claim_due_reminders: [{ data: [claimed()], error: null }], release_reminder_claim: [{ data: true, error: null }] });
    resend(Response.json({ statusCode: 500, name: "application_error", message: "x" }, { status: 500 }));
    expect(await (await cron()).json()).toMatchObject({ failed: 1, abandoned: 1 });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).toContain("reminder_abandoned");
  });

  it("sends to a stand-in Resend on this machine only (journey tests), never anywhere else", async () => {
    database({ claim_due_reminders: [{ data: [claimed()], error: null }] });
    const fetchMock = resend();
    vi.stubEnv("RESEND_BASE_URL", "http://127.0.0.1:3598");
    await cron();
    expect(String(fetchMock.emails()[0][0])).toBe("http://127.0.0.1:3598/emails");

    database({ claim_due_reminders: [{ data: [claimed()], error: null }] });
    const elsewhere = resend();
    vi.stubEnv("RESEND_BASE_URL", "https://evil.example");
    await cron();
    expect(String(elsewhere.emails()[0][0])).toBe("https://api.resend.com/emails");
  });

  it("raises the in-app follow-ups before sending, and a skipped one is not a failed run", async () => {
    vi.stubEnv("REMINDER_HEARTBEAT_URL", "https://hc-ping.com/test-check");
    const calls = database({ raise_reminder_follow_ups: [{ data: [{ raised: 2, skipped: 1 }], error: null }] });
    resend();
    const response = await cron();
    expect(response.status).toBe(200);
    expect((await response.json()).followUps).toEqual({ raised: 2, skipped: 1, failed: false });
    expect(calls[1]).toEqual({ name: "raise_reminder_follow_ups", args: undefined });
    expect(JSON.parse(others[1].body).followUps).toEqual({ raised: 2, skipped: 1, failed: false });
    expect(others[1].url).not.toContain("/fail");
  });

  it("still sends the emails when the follow-ups cannot run, and the heartbeat says fail", async () => {
    const calls = database({
      raise_reminder_follow_ups: [{ data: null, error: { code: "42883", message: "function does not exist" } }],
      claim_due_reminders: [{ data: [claimed()], error: null }],
    });
    vi.stubEnv("REMINDER_HEARTBEAT_URL", "https://hc-ping.com/test-check");
    resend();
    const body = await (await cron()).json();
    expect(body).toMatchObject({ sent: 1, followUps: { raised: 0, skipped: 0, failed: true } });
    expect(calls.map((call) => call.name)).toContain("mark_reminder_sent");
    expect(others[1].url).toContain("/fail");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).toContain("reminder_follow_ups_failed");
  });

  // Security audit of a8fe7d4: quota rows of deleted students must go even
  // when nobody claims, so the cron purges them every run. The same call
  // deletes sign-in attempt records older than a day
  // (20261119090000_purge_auth_attempts.sql).
  it("purges limit counts older than two days and sign-in records older than a day on every run", async () => {
    const calls = database({ purge_old_quota_rows: [{ data: 4, error: null }] });
    resend();
    expect((await cron()).status).toBe(200);
    expect(calls[0]).toEqual({ name: "purge_old_quota_rows", args: undefined });
    expect(vi.mocked(console.error)).not.toHaveBeenCalled();
  });

  it("logs a failed quota purge with its code only, and still sends reminders", async () => {
    const calls = database({
      purge_old_quota_rows: [{ data: null, error: { code: "PGRST202", message: "function not found" } }],
      claim_due_reminders: [{ data: [claimed()], error: null }],
    });
    resend();
    const response = await cron();
    expect(await response.json()).toMatchObject({ claimed: 1, sent: 1, failed: 0 });
    expect(calls.map((call) => call.name)).toContain("mark_reminder_sent");
    expect(vi.mocked(console.error)).toHaveBeenCalledWith(JSON.stringify({ event: "quota_purge_failed", code: "PGRST202" }));
  });

  it("keeps the reminder heartbeat green when only cleanup failed", async () => {
    vi.stubEnv("REMINDER_HEARTBEAT_URL", "https://hc-ping.com/test-check");
    cleanup.runAccountCleanupWithHeartbeat.mockResolvedValue({ ...CLEANUP, claimed: 1, failed: 1 });
    database({ claim_due_reminders: [{ data: [claimed()], error: null }] });
    resend();
    expect(await (await cron()).json()).toMatchObject({ sent: 1, plaidCleanup: { failed: 1 } });
    expect(others.at(-1)?.url).toBe("https://hc-ping.com/test-check");
    expect(JSON.parse(others.at(-1)!.body)).not.toHaveProperty("plaidCleanup");
  });

  describe("heartbeat", () => {
    const HEARTBEAT = "https://hc-ping.com/test-check";

    beforeEach(() => vi.stubEnv("REMINDER_HEARTBEAT_URL", HEARTBEAT));

    it("pings start, then success with the counts, when every email went", async () => {
      database({ claim_due_reminders: [{ data: [claimed()], error: null }] });
      resend();
      await cron();
      expect(others.map((call) => call.url)).toEqual([`${HEARTBEAT}/start`, HEARTBEAT]);
      expect(JSON.parse(others[1].body)).toEqual({ claimed: 1, sent: 1, failed: 0, unconfirmed: 0, deferred: 0, abandoned: 0, refreshed: true, followUps: { raised: 0, skipped: 0, failed: false } });
    });

    it("pings fail when the refresh did not reach every student, and still sends", async () => {
      // The refresh keeps answering where to carry on until its time is up.
      let clock = 0;
      const now = vi.spyOn(Date, "now").mockImplementation(() => clock);
      service.createServiceClient.mockReturnValue({
        rpc: async (name: string) => {
          if (name === "refresh_all_reminders") {
            clock += 3_000;
            return { data: "00000000-0000-4000-8000-0000000000c1", error: null };
          }
          if (name === "claim_due_reminders") return { data: [claimed()], error: null };
          return { data: name === "mark_reminder_sent" ? true : null, error: null };
        },
      });
      resend();
      const body = await (await cron()).json();
      now.mockRestore();
      expect(body).toMatchObject({ sent: 1, refreshed: false });
      expect(others.map((call) => call.url)).toEqual([`${HEARTBEAT}/start`, `${HEARTBEAT}/fail`]);
      expect(JSON.stringify(vi.mocked(console.error).mock.calls)).toContain("reminder_refresh_incomplete");
    });

    it("pings fail when a send failed, and the body has counts only", async () => {
      database({ claim_due_reminders: [{ data: [claimed()], error: null }] });
      resend(Response.json({ statusCode: 422, name: "validation_error", message: "Invalid `to` field: student@example.test" }, { status: 422 }));
      expect((await cron()).status).toBe(200);
      expect(others.map((call) => call.url)).toEqual([`${HEARTBEAT}/start`, `${HEARTBEAT}/fail`]);
      expect(others[1].body).not.toContain("student@example.test");
      expect(others[1].body).not.toContain(STUDENT);
    });

    it("pings fail when the job cannot run: a missing setting or the database", async () => {
      vi.stubEnv("RESEND_API_KEY", "");
      resend();
      expect((await cron()).status).toBe(500);
      expect(others.map((call) => call.url)).toEqual([`${HEARTBEAT}/start`, `${HEARTBEAT}/fail`]);
      expect(JSON.parse(others[1].body)).toEqual({ error: "not_configured", missing: ["RESEND_API_KEY"], followUps: { raised: 0, skipped: 0, failed: true } });

      others.length = 0;
      vi.stubEnv("RESEND_API_KEY", ENV.RESEND_API_KEY);
      database({ claim_due_reminders: [{ data: null, error: { code: "PGRST202", message: "missing" } }] });
      expect((await cron()).status).toBe(503);
      expect(others.map((call) => call.url)).toEqual([`${HEARTBEAT}/start`, `${HEARTBEAT}/fail`]);
    });

    it("never pings for a caller without the secret, and pings nothing when no check is set", async () => {
      resend();
      expect((await cron("Bearer wrong")).status).toBe(401);
      expect(others).toEqual([]);

      vi.stubEnv("REMINDER_HEARTBEAT_URL", "");
      database({ claim_due_reminders: [{ data: [], error: null }] });
      await cron();
      expect(others).toEqual([]);
    });

    it("pings fail for a run that only gave up on a reminder (out of time on its third try)", async () => {
      database({ claim_due_reminders: [{ data: [claimed()], error: null }], release_reminder_claim: [{ data: true, error: null }] });
      resend();
      // the clock is past the sending budget before the first email
      const now = vi.spyOn(Date, "now");
      now.mockReturnValueOnce(0).mockReturnValue(46_000);
      const body = await (await cron()).json();
      now.mockRestore();
      expect(body).toMatchObject({ failed: 0, deferred: 1, abandoned: 1 });
      expect(others.map((call) => call.url)).toEqual([`${HEARTBEAT}/start`, `${HEARTBEAT}/fail`]);
    });

    it("runs the job while the start ping is still on its way, and finishes with start then end", async () => {
      const calls = database({ claim_due_reminders: [{ data: [], error: null }] });
      let answerStart: () => void = () => {};
      const order: string[] = [];
      vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request) => {
        order.push(String(url));
        if (String(url).endsWith("/start")) await new Promise<void>((resolve) => (answerStart = resolve));
        return new Response("OK");
      }));
      const response = cron();
      // the job reached the database before the start ping answered
      await vi.waitFor(() => expect(calls.map((call) => call.name)).toContain("claim_due_reminders"));
      expect(order).toEqual([`${HEARTBEAT}/start`]);
      answerStart();
      expect((await response).status).toBe(200);
      expect(order).toEqual([`${HEARTBEAT}/start`, HEARTBEAT]);
    });

    it("still answers when the check cannot be reached", async () => {
      database({ claim_due_reminders: [{ data: [], error: null }] });
      vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
      expect((await cron()).status).toBe(200);
      expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("hc-ping.com");
    });
  });

  // The next step email (lib/reminders/next-step-job.ts), last in the run.
  describe("next step emails", () => {
    const nextStep = (n: number) => ({
      email_id: `00000000-0000-4000-8000-0000000000e${n}`, student_id: STUDENT, step: "your_goals", email: `next${n}@example.test`,
    });
    const names = (calls: { name: string }[]) => calls.map((call) => call.name);

    it("switched off (the default): the run asks for none, sends none and answers as it always did", async () => {
      const calls = database({ claim_due_reminders: [{ data: [], error: null }], claim_next_step_emails: [{ data: [nextStep(1)], error: null }] });
      const fetchMock = resend();
      const body = await (await cron()).json();
      expect(names(calls)).toEqual(["purge_old_quota_rows", "raise_reminder_follow_ups", "refresh_all_reminders", "claim_due_reminders"]);
      expect(fetchMock.emails()).toHaveLength(0);
      expect(body).not.toHaveProperty("nextSteps");
    });

    it("switched on: card reminders are claimed and sent first, then the next step emails", async () => {
      vi.stubEnv("NEXT_STEP_EMAILS", "on");
      const calls = database({
        claim_due_reminders: [{ data: [claimed()], error: null }],
        claim_next_step_emails: [{ data: [nextStep(1)], error: null }],
        mark_next_step_email_sent: [{ data: true, error: null }],
      });
      const fetchMock = resend();
      const response = await cron();
      expect(response.status).toBe(200);
      expect(names(calls)).toEqual([
        "purge_old_quota_rows",
        "raise_reminder_follow_ups",
        "refresh_all_reminders",
        "claim_due_reminders",
        "mark_reminder_sent",
        "claim_next_step_emails",
        "mark_next_step_email_sent",
      ]);
      expect(calls[5].args).toEqual({ p_limit: 10, p_steps: ["link_bank", "check_budget", "turn_on_autopay", "start_emergency_fund", "find_a_card", "your_goals"] });
      const subjects = fetchMock.emails().map(([, init]) => JSON.parse((init as RequestInit).body as string).subject);
      expect(subjects).toEqual(["Your statement closes Thu. Quick move?", "Your next step: Your goals"]);
      const body = await response.json();
      expect(body).toMatchObject({ claimed: 1, sent: 1, nextSteps: { on: true, claimed: 1, sent: 1, failed: 0 } });
      // counts only: no address or student id
      expect(JSON.stringify(body)).not.toContain("example.test");
    });

    it("a full run of card reminders leaves no room: none is claimed", async () => {
      vi.stubEnv("NEXT_STEP_EMAILS", "on");
      const fifty = Array.from({ length: 50 }, (_, i) => claimed({ reminder_id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}` }));
      const calls = database({ claim_due_reminders: [{ data: fifty, error: null }], claim_next_step_emails: [{ data: [nextStep(1)], error: null }] });
      // the clock stands still, so the 50 are all sent inside the budget
      const now = vi.spyOn(Date, "now").mockReturnValue(0);
      vi.useFakeTimers();
      const fetchMock = resend();
      const pending = cron();
      await vi.runAllTimersAsync();
      const body = await (await pending).json();
      vi.useRealTimers();
      now.mockRestore();
      expect(body).toMatchObject({ claimed: 50, sent: 50, nextSteps: { on: true, claimed: 0, sent: 0 } });
      expect(names(calls)).not.toContain("claim_next_step_emails");
      expect(fetchMock.emails()).toHaveLength(50);
    });

    it("a failed next step email makes the heartbeat say fail and never undoes the reminders", async () => {
      vi.stubEnv("NEXT_STEP_EMAILS", "on");
      vi.stubEnv("REMINDER_HEARTBEAT_URL", "https://hc-ping.com/00000000-0000-4000-8000-000000000001");
      const calls = database({ claim_due_reminders: [{ data: [claimed()], error: null }], claim_next_step_emails: [{ data: [nextStep(1)], error: null }] });
      resend(Response.json({ id: "ok" }), new Response("{}", { status: 500 }));
      const response = await cron();
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ sent: 1, failed: 0, nextSteps: { sent: 0, failed: 1 } });
      expect(names(calls)).toContain("mark_reminder_sent");
      expect(names(calls).at(-1)).toBe("release_next_step_email");
      expect(others.map((call) => call.url).at(-1)).toBe("https://hc-ping.com/00000000-0000-4000-8000-000000000001/fail");
    });

    it("a claim that fails (the migration not applied) still answers 200 with the reminders sent", async () => {
      vi.stubEnv("NEXT_STEP_EMAILS", "on");
      database({
        claim_due_reminders: [{ data: [claimed()], error: null }],
        claim_next_step_emails: [{ data: null, error: { code: "PGRST202", message: "missing" } }],
      });
      const fetchMock = resend();
      const response = await cron();
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ sent: 1, nextSteps: { on: true, claimed: 0, claimFailed: true } });
      expect(fetchMock.emails()).toHaveLength(1);
    });
  });
});
