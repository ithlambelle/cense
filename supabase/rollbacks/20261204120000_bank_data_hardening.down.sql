-- Created with Claude Code (2026-12-04). Undo
-- 20261204120000_bank_data_hardening.sql: the server-only function and the
-- mask are dropped, and signed-in students may call
-- apply_plaid_transactions_sync() (as after 20261203120000; undo the contract
-- step, 20261205110000, first if it was pasted). Masked rows stay masked: the
-- digits were never kept. Run it only together with an app that calls
-- apply_plaid_transactions_sync() (the app before this change, or this app,
-- which falls back to it). Safe to run again.

grant execute on function public.apply_plaid_transactions_sync(text, text, jsonb, jsonb, jsonb, text) to authenticated;
drop function if exists public.apply_plaid_transactions_sync_as(uuid, text, text, jsonb, jsonb, jsonb, text);
drop function if exists plaid.mask_digit_runs(text);
