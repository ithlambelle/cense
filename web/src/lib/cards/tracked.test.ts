// Created with Claude Code (2026-12-09). What the Cards tab reads for "Your
// cards": Home's order, the letter read only when needed, and never a throw.
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ApplicationRow } from "@/lib/api/application";

import { loadTrackedCards } from "./tracked";

// "server-only" refuses to load outside a server build; this test is the server.
vi.mock("server-only", () => ({}));

function row(id: number, status: ApplicationRow["status"], updatedAt: string): ApplicationRow {
  return {
    id: `00000000-0000-4000-8000-00000000000${id}`,
    card_id: null,
    card_name: `Card ${id}`,
    status,
    credit_limit_cents: null,
    applied_at: null,
    updated_at: updatedAt,
  };
}

// A stand-in for the student's Supabase client: the list of cards (select,
// eq, order) and the waiting-on-letter read (select, eq, eq, eq).
function student({ rows, waiting = [], fail = null }: { rows: ApplicationRow[]; waiting?: string[]; fail?: "cards" | "letter" | null }) {
  const letterRead = vi.fn(async () => (fail === "letter" ? { data: null, error: { message: "down" } } : { data: waiting.map((id) => ({ id })), error: null }));
  const supabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => (fail === "cards" ? { data: null, error: { message: "down" } } : { data: rows, error: null }),
          eq: () => ({ eq: letterRead }),
        }),
      }),
    }),
  };
  const value = { supabase, studentId: "00000000-0000-4000-8000-0000000000ff", email: null } as unknown as Parameters<typeof loadTrackedCards>[0];
  return { value, letterRead };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("loadTrackedCards", () => {
  it("returns no cards for a student who tracks none, without the letter read", async () => {
    const { value, letterRead } = student({ rows: [] });
    expect(await loadTrackedCards(value)).toEqual({ cards: [], waitingOnLetter: [] });
    expect(letterRead).not.toHaveBeenCalled();
  });

  it("puts the most recently changed card first, as Home does", async () => {
    const { value, letterRead } = student({
      rows: [row(1, "approved", "2026-10-01T00:00:00Z"), row(2, "applied", "2026-11-20T00:00:00Z"), row(3, "rejected", "2026-12-01T00:00:00Z")],
    });
    const { cards, waitingOnLetter } = await loadTrackedCards(value);
    expect(cards.map((card) => [card.cardName, card.status])).toEqual([
      ["Card 3", "rejected"],
      ["Card 2", "applied"],
      ["Card 1", "approved"],
    ]);
    // The only denied card leads, and it opens Home: nothing more to read.
    expect(waitingOnLetter).toEqual([]);
    expect(letterRead).not.toHaveBeenCalled();
  });

  it("reads which denied cards wait on the letter only when one is listed after the first", async () => {
    const waitingId = row(1, "rejected", "").id;
    const { value, letterRead } = student({
      rows: [row(1, "rejected", "2026-10-01T00:00:00Z"), row(2, "approved", "2026-11-20T00:00:00Z")],
      waiting: [waitingId],
    });
    expect((await loadTrackedCards(value)).waitingOnLetter).toEqual([waitingId]);
    expect(letterRead).toHaveBeenCalledOnce();
  });

  it("still lists the cards when the letter read fails, so a denied card opens its plan", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { value } = student({ rows: [row(1, "rejected", "2026-10-01T00:00:00Z"), row(2, "approved", "2026-11-20T00:00:00Z")], fail: "letter" });
    const { cards, waitingOnLetter } = await loadTrackedCards(value);
    expect(cards).toHaveLength(2);
    expect(waitingOnLetter).toEqual([]);
  });

  it("never throws: a failed read leaves the section out and says so in the log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { value } = student({ rows: [], fail: "cards" });
    expect(await loadTrackedCards(value)).toEqual({ cards: [], waitingOnLetter: [] });
    expect(warn).toHaveBeenCalledWith(JSON.stringify({ event: "cards_tracked_read_failed" }));
  });
});
