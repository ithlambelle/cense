import { studentQuizEnabled } from "@/lib/penny/preview";
import type { Metadata } from "next";

import { CardListView, type YourMatch } from "@/components/cards/card-list-view";
import { authenticatedStudent } from "@/lib/api/auth";
import { listCards } from "@/lib/cards/catalog";
import { cardDisplayName } from "@/lib/copy/results";
import { openedFromAccount } from "@/lib/routes";
import { validAnswers } from "@/lib/api/quiz-answers";
import { bankHighlights } from "@/lib/cards/bank-highlights";
import { loadApplications } from "@/lib/student-data";
import { loadQuizResult } from "@/lib/student-data";

export const metadata: Metadata = { title: "Cards | CENSE" };

// Open to everyone: no account is needed to browse. A signed-in student who
// has finished the quiz sees their match on top.
export default async function CardsPage({ searchParams }: PageProps<"/cards">) {
  const fromAccount = openedFromAccount((await searchParams).from);
  const student = await authenticatedStudent();
  let yourMatch: YourMatch | null = null;
  let highlights: Record<string, string> = {};
  if (student) {
    try {
      const result = await loadQuizResult(student);
      if (studentQuizEnabled()) {
        const [draft, applications] = await Promise.all([
          student.supabase.from("quiz_drafts").select("answers").eq("student_id", student.studentId).maybeSingle(),
          loadApplications(student),
        ]);
        if (!draft.error) highlights = bankHighlights(validAnswers(draft.data?.answers ?? {}).kept, listCards(), applications);
      }
      if (result.kind === "match") {
        const [top] = result.options;
        yourMatch = { cardId: top.card.id, name: cardDisplayName(top.card), tier: top.fit.tier };
      }
      // A student who has every card that fits gets no "Not yet" row.
      if (result.kind === "no_card" && !result.ownsEveryFit) yourMatch = { name: null, tier: "not_yet" };
    } catch {
      // The list still works without the match row; the quiz button stays.
      console.warn(JSON.stringify({ event: "cards_match_read_failed" }));
    }
  }
  return (
    <CardListView highlights={highlights} compactBanks={studentQuizEnabled()} cards={listCards()} signedIn={student !== null} yourMatch={yourMatch} fromAccount={student !== null && fromAccount} />
  );
}
