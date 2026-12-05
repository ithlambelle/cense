-- Created with Claude Code (2026-12-05). Undo
-- 20261205110000_bank_data_hardening_contract.sql: signed-in students may
-- call apply_plaid_transactions_sync() again, as after the expand step.
-- Needed only to go back to an app that saves transactions with the
-- student's session (before #184). Masked rows stay masked. Safe to run again.

grant execute on function public.apply_plaid_transactions_sync(text, text, jsonb, jsonb, jsonb, text) to authenticated;
