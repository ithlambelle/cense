// Created with Claude Code (2026-12-23). Which deposits a student is offered
// when they say someone paid them back for a payment.
type Dated = { key: string; postedOn: string; amountCents: number };

const DAY_MS = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

// Friends pay a little ahead (tickets) or up to a month after.
const BEFORE_DAYS = 7;
const AFTER_DAYS = 31;
// Only a deposit this soon is ticked for the student.
const LIKELY_DAYS = 14;

// The deposits near a payment: the same amount first, then the nearest day.
export function paybacksFor<T extends Dated>(payment: Dated, moneyIn: readonly T[]): T[] {
  const same = (row: T) => (row.amountCents === payment.amountCents ? 0 : 1);
  return moneyIn
    .filter((row) => {
      const after = days(payment.postedOn, row.postedOn);
      return after >= -BEFORE_DAYS && after <= AFTER_DAYS;
    })
    .sort((a, b) => same(a) - same(b) || Math.abs(days(payment.postedOn, a.postedOn)) - Math.abs(days(payment.postedOn, b.postedOn)));
}

// The one deposit to tick already: the only one for the exact amount, on or
// soon after the day, that may be a friend's. Anything less sure is left for the student to tick.
export function likelyPayback<T extends Dated & { likely: boolean }>(payment: Dated, moneyIn: readonly T[]): T | null {
  const exact = paybacksFor(payment, moneyIn).filter((row) => row.amountCents === payment.amountCents);
  if (exact.length !== 1) return null;
  const after = days(payment.postedOn, exact[0].postedOn);
  return exact[0].likely && after >= 0 && after <= LIKELY_DAYS ? exact[0] : null;
}
