// Animated scenes that show a checked answer's idea (where the money goes),
// so a student who skims the text still gets it. Keyed by answer id; most
// answers have none. Each SVG stops on its takeaway frame under reduced motion.
export type LessonArt = { src: string; alt: string };

const ART: Record<string, string> = {
  "automatic-saving":
    "Every payday one coin goes into Penny's savings jar on its own and the rest go to her wallet, so the jar fills up a little more each payday.",
  "avoid-interest":
    "Interest gremlins hover around an unpaid bill. Penny pays the full balance before the due date, the gremlins vanish and the interest is 0%.",
  "credit-limit-utilization":
    "Each card swipe fills a slot of the credit limit. Under the 30% line the meter is green; past it turns red until Penny pays it back down.",
  "emergency-fund":
    "Penny fills an emergency jar. A cracked phone is paid for straight from the jar, and money is still left over.",
  "fixed-vs-variable":
    "Rent is the same stack of coins every month. Groceries are a different height each month.",
  "needs-vs-wants":
    "Rent and groceries go in the Needs bin, headphones and games in the Wants bin. Penny's money fills needs first.",
  "secured-card":
    "Penny locks a deposit in a box and gets a card backed by it. On-time payments raise her credit score, and the deposit comes back.",
  "student-budget":
    "Penny's money pours into three buckets: 50% to needs, 30% to wants and 20% to savings.",
};

export function lessonArt(answerId: string): LessonArt | undefined {
  const alt = ART[answerId];
  return alt ? { src: `/mascot/penny-lessons/${answerId}.svg`, alt } : undefined;
}

export const LESSON_ART_IDS = Object.keys(ART);
