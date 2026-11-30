-- Revert app code before removing the notice field.
drop function if exists public.apply_plaid_bank_notice(text,text);
drop function if exists public.clear_bank_update_notice(timestamptz);
alter table public.bank_links drop column if exists bank_update_at;
