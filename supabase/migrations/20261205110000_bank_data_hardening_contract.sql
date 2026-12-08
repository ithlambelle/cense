-- Created with Claude Code (2026-12-05). The contract step of
-- 20261204120000_bank_data_hardening.sql: paste it only once the app that
-- saves transactions from the server (PR #184) is live on production.
--
-- 1. Signed-in students lose execute on the old
--    apply_plaid_transactions_sync(). It stays defined, unused, so the
--    rollback can grant it back. From here only the server saves
--    transactions (apply_plaid_transactions_sync_as, service role only).
-- 2. Any row the old path saved between the expand step and now is masked,
--    and cut to fit, as the expand step did for every row before it.
--
-- Why a separate step: the app before #184 saves transactions with the
-- student's session through the old function. Taking it away before the new
-- app is serving would stop every student's transactions from saving until
-- the deploy finished. Safe to run again.
-- Undo: supabase/rollbacks/20261205110000_bank_data_hardening_contract.down.sql.

revoke execute on function public.apply_plaid_transactions_sync(text, text, jsonb, jsonb, jsonb, text) from public, anon, authenticated;

update plaid.transactions
set merchant_name = left(plaid.mask_digit_runs(merchant_name), 100),
    description = left(plaid.mask_digit_runs(description), 200),
    counterparty_name = left(plaid.mask_digit_runs(counterparty_name), 100)
where merchant_name is distinct from plaid.mask_digit_runs(merchant_name)
   or description is distinct from plaid.mask_digit_runs(description)
   or counterparty_name is distinct from plaid.mask_digit_runs(counterparty_name);
