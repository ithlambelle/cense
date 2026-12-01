import { dollarsToCents } from "../money";
// Exact input is a local convenience only: the API still stores the existing
// band, never this number, and the established eligibility rules stay intact.
export function incomeChoice(value: string): string | null {
  const cents = dollarsToCents(value, { minCents: 0, maxCents: 100_000_000 });
  if (cents === null) return null;
  return cents === 0 ? "none" : cents < 500_000 ? "under-5k" : cents <= 1_500_000 ? "5k-to-15k" : "over-15k";
}
