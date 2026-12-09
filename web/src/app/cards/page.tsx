import type { Metadata } from "next";

import { CardListView, type YourMatch } from "@/components/cards/card-list-view";
import { authenticatedStudent } from "@/lib/api/auth";
import { listCards } from "@/lib/cards/catalog";
import { loadTrackedCards } from "@/lib/cards/tracked";
import { cardDisplayName } from "@/lib/copy/results";
import { openedFromAccount } from "@/lib/routes";
import { loadQuizResult } from "@/lib/student-data";

export const metadata: Metadata = { title: "Cards | CENSE" };

// Open to everyone: no account is needed to browse. A signed-in student who
// has finished the quiz sees their match on top.
export default async function CardsPage({ searchParams }: PageProps<"/cards">) {
  const fromAccount = openedFromAccount((await searchParams).from);
  const student = await authenticatedStudent();
  // "Your cards": every card a signed-in student tracks, read alongside the
  // match (it never throws). A visitor has none and nothing extra is read.
  const tracked = student ? loadTrackedCards(student) : null;
  let yourMatch: YourMatch | null = null;
  if (student) {
    try {
      const result = await loadQuizResult(student);
      if (result.kind === "match") {
        const [top] = result.options;
        yourMatch = { name: cardDisplayName(top.card), tier: top.fit.tier };
      }
      // A student who has every card that fits gets no "Not yet" row.
      if (result.kind === "no_card" && !result.ownsEveryFit) yourMatch = { name: null, tier: "not_yet" };
    } catch {
      // The list still works without the match row; the quiz button stays.
      console.warn(JSON.stringify({ event: "cards_match_read_failed" }));
    }
  }
  return (
    <CardListView cards={listCards()} signedIn={student !== null} yourMatch={yourMatch} tracked={await tracked} fromAccount={student !== null && fromAccount} />
  );
}
