// Created with Claude Code (2026-12-23). Money moved between the savings
// buckets inside one account. Some banks send each move as its own
// transaction ("Travel Withdrawal CASH_CATEGORY"), which Plaid labels a
// withdrawal, a donation or a deposit. It is never spending, income or a
// bill. The same rule as plaid.is_bucket_move
// (supabase/migrations/20261223120000_transaction_corrections.sql); keep them the same.
const BUCKET_MOVE = /\b(?:withdrawal|deposit)\s+cash_category\s*$/i;

export function isBucketMove(description: string | null | undefined): boolean {
  return BUCKET_MOVE.test(description ?? "");
}
