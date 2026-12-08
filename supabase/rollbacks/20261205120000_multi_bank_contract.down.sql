-- Created with Claude Code (2026-12-05). Undo
-- 20261205120000_multi_bank_contract.sql: back to the expand step, so the app
-- before #190 can serve again. bank_links gets its per-bank columns back,
-- filled from each student's first bank, and the old app's functions and the
-- mirror trigger return, exactly as 20261204150000_multi_bank.sql made them.
-- Students' execute on apply_plaid_transactions_sync() is #184's to give back
-- (20261205110000_bank_data_hardening_contract.down.sql). Safe to run again.

alter table public.bank_links add column if not exists institution_name text;
alter table public.bank_links add column if not exists status text not null default 'active';
alter table public.bank_links add column if not exists refreshed_at timestamptz;
alter table public.bank_links add column if not exists bank_update_at timestamptz;
alter table public.bank_links drop constraint if exists bank_links_institution_name_check;
alter table public.bank_links add constraint bank_links_institution_name_check
  check (char_length(institution_name) between 1 and 100);
alter table public.bank_links drop constraint if exists bank_links_status_check;
alter table public.bank_links add constraint bank_links_status_check
  check (status in ('active', 'reconnect_needed', 'relink_needed'));
update public.bank_links l
set institution_name = b.institution_name, status = b.status, refreshed_at = b.refreshed_at, bank_update_at = b.bank_update_at
from (
  select distinct on (student_id) student_id, institution_name, status, refreshed_at, bank_update_at
  from public.bank_items order by student_id, linked_at, id
) b
where b.student_id = l.student_id;

-- 10. The app before this PR, until the contract step ----------------------
-- (20261205120000_multi_bank_contract.sql drops everything in this section.)

-- bank_links' old columns follow the student's first bank, which is the only
-- bank the old app knows, so its screens read what the new tables hold.
create or replace function plaid.mirror_first_bank_to_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'bank_links' and column_name = 'institution_name') then
    execute 'update public.bank_links l
      set institution_name = $1, status = $2, refreshed_at = $3, bank_update_at = $4
      where l.student_id = $5
        and $6 = (select b.id from public.bank_items b where b.student_id = $5 order by b.linked_at, b.id limit 1)'
    using new.institution_name, new.status, new.refreshed_at, new.bank_update_at, new.student_id, new.id;
  end if;
  return null;
end;
$$;
revoke all on function plaid.mirror_first_bank_to_link() from public, anon, authenticated, service_role;
drop trigger if exists bank_items_mirror_to_link on public.bank_items;
create trigger bank_items_mirror_to_link
  after insert or update on public.bank_items
  for each row execute function plaid.mirror_first_bank_to_link();

-- The old link: one bank per student, as before. Refused (23505) when the
-- student already has a bank, as the old primary key did; the rest is the
-- new save, for the signed-in student, Link naming no bank.
create or replace function public.save_bank_link(p_item_id text, p_token_ciphertext text, p_institution_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := auth.uid();
begin
  if v_student is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('disconnect_bank_link:' || v_student::text, 0));
  if exists (select 1 from plaid.items where student_id = v_student) then
    raise exception 'bank already linked' using errcode = '23505';
  end if;
  perform public.save_bank_link_as(v_student, p_item_id, p_token_ciphertext, p_institution_name, null);
end;
$$;

-- The old balance save: the student's first bank (the old app's only one).
create or replace function public.save_bank_balances(p_accounts jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bank uuid;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  select b.id into v_bank from public.bank_items b
  where b.student_id = auth.uid() order by b.linked_at, b.id limit 1;
  if v_bank is null then
    return false;
  end if;
  return public.save_bank_balances(v_bank, p_accounts, null);
end;
$$;

-- The old status mark: every bank of the caller's (the old app has one).
create or replace function public.mark_bank_link_status(p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status is null or p_status not in ('reconnect_needed', 'relink_needed') then
    raise exception 'unknown bank link status' using errcode = '22023';
  end if;
  update public.bank_items set status = p_status where student_id = auth.uid();
end;
$$;

-- The old notice clear: the notice the old app saw, on whichever bank has it.
create or replace function public.clear_bank_update_notice(p_seen_at timestamptz)
returns void language sql security definer set search_path = '' as $$
  update public.bank_items set bank_update_at = null
  where student_id = auth.uid() and bank_update_at = p_seen_at and status = 'active';
$$;

revoke execute on function public.save_bank_link(text, text, text) from public, anon;
revoke execute on function public.save_bank_balances(jsonb) from public, anon;
revoke execute on function public.mark_bank_link_status(text) from public, anon;
revoke execute on function public.clear_bank_update_notice(timestamptz) from public, anon;
grant execute on function public.save_bank_link(text, text, text) to authenticated;
grant execute on function public.save_bank_balances(jsonb) to authenticated;
grant execute on function public.mark_bank_link_status(text) to authenticated;
grant execute on function public.clear_bank_update_notice(timestamptz) to authenticated;
