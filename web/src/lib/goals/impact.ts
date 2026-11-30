import type { SafeToSpend } from "../api/safe-to-spend";
import { MAX_MONTHLY_CENTS, SPREAD_DAYS } from "../safe-to-spend/compute";

// Read-only projection over the server's already-counted 30-day reserves.
// Reuse those totals: do not count dated bills again or mix last-month
// income into today's cash. No clock reads, writes, or transaction inference.
export type GoalImpact = {
  beforeDailyCents: number;
  afterDailyCents: number;
  beforeSetAsideCents: number;
  afterSetAsideCents: number;
  uncoveredCents: number;
  refreshedAt: string;
  days: number;
};
type Snapshot = Pick<SafeToSpend, "status" | "answered" | "refreshedAt" | "cashCents" | "cardCents" | "billsCents" | "setAsideCents" | "days">;
export function goalImpact(snapshot: Snapshot, proposedCents: number): GoalImpact | null {
  if (snapshot.status !== "active" || !snapshot.answered || !snapshot.refreshedAt) return null;
  if (!Number.isFinite(Date.parse(snapshot.refreshedAt)) || snapshot.days !== SPREAD_DAYS) return null;
  if (![snapshot.cashCents, snapshot.cardCents, snapshot.billsCents, snapshot.setAsideCents, proposedCents].every(Number.isSafeInteger)) return null;
  if ([snapshot.cardCents, snapshot.billsCents, snapshot.setAsideCents, proposedCents].some(n => n < 0) || proposedCents > MAX_MONTHLY_CENTS) return null;
  const beforeGoal = snapshot.cashCents - snapshot.cardCents - snapshot.billsCents;
  const after = beforeGoal - proposedCents;
  return {
    beforeDailyCents: Math.max(0, Math.floor((beforeGoal - snapshot.setAsideCents) / snapshot.days)),
    afterDailyCents: Math.max(0, Math.floor(after / snapshot.days)),
    beforeSetAsideCents: snapshot.setAsideCents,
    afterSetAsideCents: proposedCents,
    uncoveredCents: Math.max(0, -after),
    refreshedAt: snapshot.refreshedAt,
    days: snapshot.days,
  };
}
