import type { CardRewards } from "../cards/rewards";
import { estimateYearOne, type SpendingProfile } from "./value";

export type CardExplanation = { ongoingRewardsCents: number | null };
// Display only. Never feed this into ranking or saved recommendation records.
// Reuse the existing spend/cap/conditional-rate assumptions but remove all
// first-year boosts and bonuses, without mutating the catalog.
export function ongoingExplanation(rewards: CardRewards | null, profile: SpendingProfile | null): CardExplanation {
  const regular = rewards ? { ...rewards, bonus: null, rates: rewards.rates.map(rate => ({ ...rate, yearOneAmount: null })) } : null;
  return { ongoingRewardsCents: estimateYearOne(regular, profile)?.rewardsCents ?? null };
}
