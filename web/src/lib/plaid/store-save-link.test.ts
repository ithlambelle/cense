// Created with Claude Code (2026-12-04). Saving a new bank link: only the
// server's service role saves it (save_bank_link_as, 20261204150000).
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: vi.fn() }));

import type { PlaidConfig } from "./config";
import { saveBankLink } from "./store";

const CONFIG = { clientId: "c", secret: "s", baseUrl: "https://sandbox.plaid.com", environment: "sandbox" as const, tokenKey: Buffer.alloc(32, 7) } as unknown as PlaidConfig;
const LINK = { itemId: "item-1", accessToken: "access-sandbox-1", institutionName: "First Platypus Bank", institutionId: "ins_1" };
const BANK = "11111111-1111-4111-8111-111111111111";
const studentWith = (rpc: ReturnType<typeof vi.fn>) => ({ supabase: { rpc }, studentId: "student-1", email: null }) as never;

describe("saveBankLink", () => {
  it("saves through the service role for the student in the session, with the token sealed", async () => {
    const server = { rpc: vi.fn().mockResolvedValue({ data: BANK, error: null }) };
    const own = vi.fn();
    const saved = await saveBankLink(studentWith(own), CONFIG, LINK, server);
    expect(saved).toEqual({ ok: true, value: { kind: "saved", bankId: BANK } });
    const [name, args] = server.rpc.mock.calls[0];
    expect(name).toBe("save_bank_link_as");
    expect(args).toMatchObject({ p_student_id: "student-1", p_item_id: "item-1", p_institution_name: "First Platypus Bank", p_institution_id: "ins_1" });
    expect(args.p_token_ciphertext).toMatch(/^v1\./);
    expect(JSON.stringify(args)).not.toContain("access-sandbox-1");
    expect(own).not.toHaveBeenCalled();
  });

  it("says conflict for the same bank and too_many past 10", async () => {
    const server = { rpc: vi.fn().mockResolvedValueOnce({ data: null, error: { code: "23505", message: "dup" } }).mockResolvedValueOnce({ data: null, error: { code: "54000", message: "cap" } }) };
    expect(await saveBankLink(studentWith(vi.fn()), CONFIG, LINK, server)).toEqual({ ok: true, value: { kind: "conflict" } });
    expect(await saveBankLink(studentWith(vi.fn()), CONFIG, LINK, server)).toEqual({ ok: true, value: { kind: "too_many" } });
  });

  it("without the service key, or before the migration, tries the student's own save, which the database refuses once the migration is in", async () => {
    const own = vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST202", message: "missing" } });
    expect((await saveBankLink(studentWith(own), CONFIG, LINK, null)).ok).toBe(false);
    expect(own).toHaveBeenCalledWith("save_bank_link", expect.not.objectContaining({ p_student_id: expect.anything() }));
    const server = { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST202", message: "missing" } }) };
    const older = vi.fn().mockResolvedValue({ data: BANK, error: null });
    expect(await saveBankLink(studentWith(older), CONFIG, LINK, server)).toEqual({ ok: true, value: { kind: "saved", bankId: BANK } });
  });
});
