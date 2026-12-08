-- Created with Claude Code (2026-12-05). The contract step of
-- 20261204150000_multi_bank.sql: paste it only once the app with several
-- banks per student (PR #190) is live on production.
--
-- It removes what the expand step kept for the app before #190:
-- 1. bank_links' per-bank columns (institution_name, status, refreshed_at,
--    bank_update_at), which now live on bank_items, and the trigger that
--    copied each student's first bank into them.
-- 2. The old app's functions: save_bank_link with three arguments (a link
--    saved with the student's own session; the app now saves links from the
--    server with save_bank_link_as), save_bank_balances(jsonb),
--    mark_bank_link_status(text) and clear_bank_update_notice(timestamptz).
-- 3. Signed-in students' execute on apply_plaid_transactions_sync(), as the
--    contract step of #184 (20261205110000) does, in case that one was not
--    pasted yet. Safe to run again.
--
-- Why a separate step: the app before #190 reads those columns and calls
-- those functions. Removing them before the new app is serving would break
-- every bank screen until the deploy finished (Mabelle's review, Dec 4).
-- Undo: supabase/rollbacks/20261205120000_multi_bank_contract.down.sql.

drop trigger if exists bank_items_mirror_to_link on public.bank_items;
drop function if exists plaid.mirror_first_bank_to_link();

drop function if exists public.save_bank_link(text, text, text);
drop function if exists public.save_bank_balances(jsonb);
drop function if exists public.mark_bank_link_status(text);
drop function if exists public.clear_bank_update_notice(timestamptz);

revoke execute on function public.apply_plaid_transactions_sync(text, text, jsonb, jsonb, jsonb, text) from public, anon, authenticated;

alter table public.bank_links drop column if exists institution_name;
alter table public.bank_links drop column if exists status;
alter table public.bank_links drop column if exists refreshed_at;
alter table public.bank_links drop column if exists bank_update_at;
