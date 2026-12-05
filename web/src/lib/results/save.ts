import { createHash } from "node:crypto";

import type { Student } from "../api/auth";
import { quizAnswersSchema } from "../api/schemas";
import type { Card } from "../cards/catalog";
import { cardRewards } from "../cards/rewards";
import { RULES_VERSION, type FitResult } from "../rules/fit-tier";
import { computeResult, rankedFit, type RewardsLookup } from "./compute";

// Saves the result the student is shown, so it can be explained later: the
// answers, the full evaluateFit result and the ordered card IDs selected for display,
// and the versions of the rules and the card data it ran on. The server works the result out and calls the
// save_recommendation database function with the student's own session, so a
// row can only ever belong to the signed-in student. The client never sends a
// match of its own.

export type RecommendationRecord = {
  p_card_id: string | null;
  p_fit_tier: "likely_fit" | "stretch" | "not_yet";
  p_reason: string | null;
  p_rules_version: string;
  p_card_data_version: string;
  p_answer_snapshot: Record<string, unknown>;
  p_result_snapshot: Extract<FitResult, { status: "complete" }> & { displayedCardIds: string[] };
};

// The same key order every time, so two snapshots compare equal however the
// database stored them (jsonb does not keep key order).
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

// A short fingerprint of the card data. It changes whenever any card fact or
// any card's rewards change, so each saved result records exactly which data
// it ran on. Rewards are in it since fit rules v1.3: estimated year-one value
// breaks ties in the card order, so a changed rate can change the result.
export function cardDataVersion(cards: Card[], rewardsFor: RewardsLookup = cardRewards): string {
  const data = { cards, rewards: cards.map((card) => rewardsFor(card.id)) };
  return `cards-${createHash("sha256").update(stableStringify(data)).digest("hex").slice(0, 12)}`;
}

// What to save for these answers, or null when the quiz is not finished.
// "No suitable card" saves no card, with the tier not_yet (every card was not
// yet), and the income gate's reason when there is one. `cards` is what was
// ranked (the catalog without the student's own cards, cardsToOffer);
// card_data_version always fingerprints the whole `catalog`, so it names the
// catalog version (api/data-contract.md). The result snapshot holds which
// cards were ranked.
export function recommendationRecord(
  savedAnswers: unknown,
  cards: Card[],
  rewardsFor: RewardsLookup = cardRewards,
  catalog: Card[] = cards,
): RecommendationRecord | null {
  const parsed = quizAnswersSchema.safeParse(savedAnswers ?? {});
  if (!parsed.success) return null;
  const { result } = rankedFit(parsed.data, cards, rewardsFor);
  if (result.status === "incomplete") return null;

  const view = computeResult(parsed.data, cards, rewardsFor);
  const displayedCardIds = view.kind === "match" ? view.options.map((option) => option.card.id) : [];

  const fit = result.recommendedCardId === null
    ? undefined
    : result.cards.find((entry) => entry.cardId === result.recommendedCardId);

  return {
    p_card_id: fit ? fit.cardId : null,
    p_fit_tier: fit ? fit.tier : "not_yet",
    p_reason: fit ? (fit.reasons[0] ?? null) : (result.noCardReason?.reason ?? null),
    p_rules_version: RULES_VERSION,
    p_card_data_version: cardDataVersion(catalog, rewardsFor),
    p_answer_snapshot: parsed.data,
    p_result_snapshot: { ...result, displayedCardIds },
  };
}

type LatestSaved = {
  answer_snapshot: unknown;
  result_snapshot?: unknown;
  rules_version: string | null;
  card_data_version: string | null;
} | null;

// True when the latest saved row already holds this exact result, so a
// reload of the result screen does not add a duplicate row.
export function alreadySaved(latest: LatestSaved, record: RecommendationRecord): boolean {
  return (
    latest !== null &&
    latest.rules_version === record.p_rules_version &&
    latest.card_data_version === record.p_card_data_version &&
    stableStringify(latest.answer_snapshot) === stableStringify(record.p_answer_snapshot) &&
    // The same answers rank differently once the student has a card they
    // were offered, so that result is saved too.
    stableStringify(latest.result_snapshot) === stableStringify(record.p_result_snapshot)
  );
}

export type SaveOutcome = "saved" | "unchanged" | "skipped" | "failed";

// Never throws: a failed save is logged and the result screen still shows.
export async function saveRecommendation(student: Student, savedAnswers: unknown, cards: Card[], catalog: Card[] = cards): Promise<SaveOutcome> {
  try {
    return await save(student, savedAnswers, cards, catalog);
  } catch {
    console.warn(JSON.stringify({ event: "recommendation_save_failed", step: "unexpected" }));
    return "failed";
  }
}

async function save(student: Student, savedAnswers: unknown, cards: Card[], catalog: Card[]): Promise<SaveOutcome> {
  const record = recommendationRecord(savedAnswers, cards, cardRewards, catalog);
  if (!record) return "skipped";

  const latest = await student.supabase
    .from("recommendations")
    .select("answer_snapshot, result_snapshot, rules_version, card_data_version")
    .eq("student_id", student.studentId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latest.error) {
    console.warn(JSON.stringify({ event: "recommendation_save_failed", step: "read_latest", code: latest.error.code }));
    return "failed";
  }
  if (alreadySaved(latest.data, record)) return "unchanged";

  const { error } = await student.supabase.rpc("save_recommendation", record);
  if (error) {
    console.warn(JSON.stringify({ event: "recommendation_save_failed", step: "insert", code: error.code }));
    return "failed";
  }
  return "saved";
}
