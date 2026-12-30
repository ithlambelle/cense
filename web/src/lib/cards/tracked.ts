// Created with Claude Code (2026-12-09). The Cards tab lists every card a
// student tracks ("Your cards"), and this reads them for it. Students expected
// all their cards in one place, the one they added themselves included
// (Hailey, Abhi), and found them only on Home.
import "server-only";

import type { Student } from "@/lib/api/auth";
import { byLatestChange, type TrackedCards } from "@/lib/home/state";
import { loadApplications, loadWaitingOnLetter } from "@/lib/student-data";

// Every tracked card in Home's order, read with the student's own session
// (RLS limits it to their rows). Denied cards past the first open their plan,
// or their denial options while they wait on the letter, as on Home: that is
// read only when one is listed, and a failed read opens the plan. Never
// throws: the Cards tab is open to everyone and still lists the cards to
// browse when this read fails, so a failure leaves the section out.
export async function loadTrackedCards(student: Student): Promise<TrackedCards> {
  try {
    const cards = byLatestChange(await loadApplications(student));
    const listedDenied = cards.slice(1).some((application) => application.status === "rejected");
    const waitingOnLetter = listedDenied ? ((await loadWaitingOnLetter(student)) ?? []) : [];
    return { cards, waitingOnLetter };
  } catch {
    console.warn(JSON.stringify({ event: "cards_tracked_read_failed" }));
    return { cards: [], waitingOnLetter: [] };
  }
}
