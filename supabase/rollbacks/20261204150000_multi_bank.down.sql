-- Created with Claude Code (2026-12-04). Undo
-- 20261204150000_multi_bank.sql: back to one bank per student, and no
-- account choices (savings is again never counted, everyday accounts always).
--
-- A student with more than one bank keeps their oldest. Each other bank is
-- removed as Disconnect removes it: its encrypted token is queued in
-- plaid.account_cleanup, so the daily job removes the Item at Plaid, and its
-- transactions and balances are deleted. Every account choice is deleted.
-- Run it only together with the app before that PR. Run it before undoing
-- 20261204120000_bank_data_hardening.sql. It works whether or not the
-- contract step (20261205120000) was pasted. Safe to run again.

-- 1. One bank per student: the oldest stays, the others are queued and deleted.
do $$
begin
  if to_regclass('public.bank_items') is null then
    return;
  end if;
  execute $sql$
    insert into plaid.account_cleanup (student_id, item_id, token_ciphertext)
    select i.student_id, i.item_id, i.token_ciphertext
    from plaid.items i
    join public.bank_items b on b.item_id = i.item_id
    where exists (
      select 1 from public.bank_items o
      where o.student_id = b.student_id and (o.linked_at, o.id) < (b.linked_at, b.id)
    )
    on conflict (item_id) do nothing
  $sql$;
  execute $sql$
    delete from plaid.items i
    using public.bank_items b
    where b.item_id = i.item_id
      and exists (
        select 1 from public.bank_items o
        where o.student_id = b.student_id and (o.linked_at, o.id) < (b.linked_at, b.id)
      )
  $sql$;
end;
$$;

-- 2. The per-bank fields back on bank_links.
alter table public.bank_links add column if not exists institution_name text;
alter table public.bank_links add column if not exists status text not null default 'active';
alter table public.bank_links add column if not exists refreshed_at timestamptz;
alter table public.bank_links add column if not exists bank_update_at timestamptz;
do $$
begin
  if to_regclass('public.bank_items') is not null then
    execute $sql$
      update public.bank_links l
      set institution_name = b.institution_name, status = b.status, refreshed_at = b.refreshed_at, bank_update_at = b.bank_update_at
      from public.bank_items b
      where b.student_id = l.student_id
    $sql$;
  end if;
end;
$$;
update public.bank_links set institution_name = 'Your bank' where institution_name is null;
alter table public.bank_links alter column institution_name set not null;
alter table public.bank_links drop constraint if exists bank_links_institution_name_check;
alter table public.bank_links add constraint bank_links_institution_name_check
  check (char_length(institution_name) between 1 and 100);
alter table public.bank_links drop constraint if exists bank_links_status_check;
alter table public.bank_links add constraint bank_links_status_check
  check (status in ('active', 'reconnect_needed', 'relink_needed'));

-- 3. No account choices.
drop view if exists public.bank_accounts;
drop function if exists public.set_account_counted(text, boolean);
drop function if exists public.disconnect_bank(uuid, text[]);
drop table if exists public.account_choices;

-- 4. Balances per student again.
alter table public.bank_balances drop constraint if exists bank_balances_bank_fkey;
do $$
begin
  if exists (
    select 1 from pg_catalog.pg_constraint c
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.conrelid = 'public.bank_balances'::regclass and c.contype = 'p' and a.attname = 'bank_id'
  ) then
    alter table public.bank_balances drop constraint bank_balances_pkey;
    alter table public.bank_balances add constraint bank_balances_pkey primary key (student_id, position);
  end if;
end;
$$;
drop index if exists public.bank_balances_student_account;
drop index if exists public.bank_balances_student_id;
alter table public.bank_balances drop column if exists bank_id;
alter table public.bank_balances drop column if exists account_id;
alter table public.bank_balances drop column if exists subtype;

drop table if exists public.bank_items;
-- the expand step's mirror to bank_links (its trigger went with the table)
drop function if exists plaid.mirror_first_bank_to_link();

-- 5. plaid.items keyed by student again; transactions without item_id.
alter table plaid.transactions drop constraint if exists transactions_item_fkey;
drop index if exists plaid.transactions_item_id;
alter table plaid.transactions drop column if exists item_id;
do $$
begin
  if exists (
    select 1 from pg_catalog.pg_constraint c
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.conrelid = 'plaid.items'::regclass and c.contype = 'p' and a.attname = 'item_id'
  ) then
    alter table plaid.items drop constraint items_pkey;
    alter table plaid.items add constraint items_pkey primary key (student_id);
    alter table plaid.items add constraint items_item_id_key unique (item_id);
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'plaid.transactions'::regclass and conname = 'transactions_student_id_fkey') then
    alter table plaid.transactions add constraint transactions_student_id_fkey
      foreign key (student_id) references plaid.items (student_id) on delete cascade;
  end if;
end;
$$;
alter table plaid.items drop constraint if exists items_item_student_key;
drop index if exists plaid.items_student_institution;
drop index if exists plaid.items_student_id;
alter table plaid.items drop constraint if exists items_institution_id_check;
alter table plaid.items drop column if exists institution_id;

-- 6. The functions as they were (20261117110000, 20261025210000,
-- 20261118200000, 20261129110000, 20261204120000).
drop function if exists public.save_bank_link(text, text, text, text);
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
  if p_token_ciphertext is null or p_token_ciphertext !~ '^v1\.[A-Za-z0-9_-]{39,}$' then
    raise exception 'not a sealed token' using errcode = '22023';
  end if;
  insert into plaid.items (student_id, item_id, token_ciphertext)
  values (v_student, p_item_id, p_token_ciphertext);
  -- a bank_links row left without a token (never expected) is replaced
  delete from public.bank_links where student_id = v_student;
  insert into public.bank_links (student_id, institution_name)
  values (v_student, p_institution_name);
end;
$$;

drop function if exists public.bank_link_secret();
create function public.bank_link_secret()
returns table (item_id text, token_ciphertext text)
language sql
stable
security definer
set search_path = ''
as $$
  select i.item_id, i.token_ciphertext
  from plaid.items i
  where i.student_id = auth.uid();
$$;

drop function if exists public.save_bank_balances(uuid, jsonb, text);
create or replace function public.save_bank_balances(p_accounts jsonb)
returns boolean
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
  perform 1 from public.bank_links where student_id = v_student for update;
  if not found then
    return false;
  end if;
  delete from public.bank_balances where student_id = v_student;
  insert into public.bank_balances (student_id, position, name, mask, kind, balance_cents)
  select v_student, a.position, a.name, a.mask, a.kind, a.balance_cents
  from jsonb_to_recordset(coalesce(p_accounts, '[]'::jsonb))
    as a(position smallint, name text, mask text, kind text, balance_cents bigint);
  update public.bank_links
  set refreshed_at = now(), status = 'active'
  where student_id = v_student;
  return true;
end;
$$;

drop function if exists public.mark_bank_link_status(uuid, text);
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
  update public.bank_links set status = p_status where student_id = auth.uid();
end;
$$;

create or replace function public.disconnect_bank_link(p_done_item_ids text[])
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := auth.uid();
  v_items int;
  v_links int;
begin
  if v_student is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('disconnect_bank_link:' || v_student::text, 0));
  if exists (
    select 1 from plaid.items i
    where i.student_id = v_student
      and not coalesce(i.item_id = any (p_done_item_ids), false)
  ) and (select count(*) from plaid.account_cleanup q where q.student_id = v_student) >= 3 then
    raise exception 'too many bank removals waiting' using errcode = '54000';
  end if;
  insert into plaid.account_cleanup (student_id, item_id, token_ciphertext)
  select i.student_id, i.item_id, i.token_ciphertext
  from plaid.items i
  where i.student_id = v_student
    and not coalesce(i.item_id = any (p_done_item_ids), false)
  on conflict (item_id) do nothing;
  delete from plaid.items where student_id = v_student;
  get diagnostics v_items = row_count;
  delete from public.bank_links where student_id = v_student;
  get diagnostics v_links = row_count;
  return v_items + v_links > 0;
end;
$$;
-- delete_bank_link() as it was (20261025210000), before disconnect_items goes.
create or replace function public.delete_bank_link()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := auth.uid();
  v_items int;
  v_links int;
begin
  if v_student is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  delete from plaid.items where student_id = v_student;
  get diagnostics v_items = row_count;
  delete from public.bank_links where student_id = v_student;
  get diagnostics v_links = row_count;
  return v_items + v_links > 0;
end;
$$;
drop function if exists plaid.disconnect_items(uuid, text[], text[]);

-- Linking is the student's again (save_bank_link above), and the pilot's
-- claim and access as they were (20261125120000).
drop function if exists public.save_bank_link_as(uuid, text, text, text, text);
create or replace function public.claim_plaid_item_slot()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := (select auth.uid());
  v_budget pilot.plaid_item_budget%rowtype;
  v_pilot pilot.plaid_students%rowtype;
begin
  if v_student is null then
    return false;
  end if;
  select * into v_budget from pilot.plaid_item_budget where id = 1 for update;
  select * into v_pilot from pilot.plaid_students where student_id = v_student for update;
  if v_pilot.student_id is null or v_budget.id is null then
    return false;
  end if;
  if v_pilot.claimed >= v_pilot.allowance or v_budget.used >= v_budget.budget then
    return false;
  end if;
  update pilot.plaid_item_budget set used = used + 1 where id = 1;
  update pilot.plaid_students set claimed = claimed + 1 where student_id = v_student;
  return true;
end;
$$;
create or replace function public.plaid_pilot_access()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when s.student_id is null then 'none'
    when s.claimed < s.allowance and b.used < b.budget then 'open'
    else 'full'
  end
  from pilot.plaid_item_budget b
  left join pilot.plaid_students s on s.student_id = (select auth.uid())
  where b.id = 1;
$$;
drop function if exists public.claim_plaid_bank_slot(text);
drop table if exists pilot.plaid_pending_banks;

create or replace function public.apply_plaid_bank_notice(p_item_id text, p_notice text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_notice is null or p_notice not in ('updates','reconnect','relink') then raise exception 'invalid bank notice'; end if;
  update public.bank_links b set bank_update_at = clock_timestamp(),
    status = case when p_notice='relink' or b.status='relink_needed' then 'relink_needed'
      when p_notice='reconnect' then 'reconnect_needed' else b.status end
  where b.student_id = (select i.student_id from plaid.items i where i.item_id=p_item_id);
end;
$$;

drop function if exists public.clear_bank_update_notice(uuid, timestamptz);
create or replace function public.clear_bank_update_notice(p_seen_at timestamptz)
returns void language sql security definer set search_path = '' as $$
  update public.bank_links set bank_update_at=null
  where student_id=auth.uid() and bank_update_at=p_seen_at and status='active';
$$;

create or replace function public.apply_plaid_transactions_sync_as(
  p_student_id uuid,
  p_item_id text,
  p_start_cursor text,
  p_added jsonb,
  p_modified jsonb,
  p_removed jsonb,
  p_cursor text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := p_student_id;
  v_item text;
  v_cursor text;
  v_kept integer;
begin
  if v_student is null then
    raise exception 'no student' using errcode = '28000';
  end if;
  select i.item_id, i.transactions_cursor into v_item, v_cursor
  from plaid.items i where i.student_id = v_student for update;
  if not found or v_item is distinct from p_item_id then
    return false;
  end if;
  if nullif(v_cursor, '') is distinct from nullif(p_start_cursor, '') then
    return false;
  end if;

  insert into plaid.transactions as t
    (student_id, transaction_id, account_id, posted_on, amount_cents, pending, category, category_detailed, merchant_name,
     description, payment_app, counterparty_name, location_city, location_state)
  select distinct on (x.transaction_id)
    v_student, x.transaction_id, x.account_id, x.posted_on, x.amount_cents, coalesce(x.pending, false),
    x.category, x.category_detailed, nullif(plaid.mask_digit_runs(left(x.merchant_name, 100)), ''),
    nullif(plaid.mask_digit_runs(left(x.description, 200)), ''),
    case when x.payment_app in ('venmo', 'zelle', 'cash_app', 'paypal', 'apple_cash') then x.payment_app end,
    nullif(plaid.mask_digit_runs(left(x.counterparty_name, 100)), ''), nullif(left(x.location_city, 100), ''), nullif(left(x.location_state, 50), '')
  from (
    select r.*, 1 as source, e.ord
    from jsonb_array_elements(coalesce(p_added, '[]'::jsonb)) with ordinality as e(item, ord),
      jsonb_to_record(e.item) as r(transaction_id text, account_id text, posted_on date, amount_cents bigint,
        pending boolean, category text, category_detailed text, merchant_name text, description text, payment_app text,
        counterparty_name text, location_city text, location_state text)
    union all
    select r.*, 2 as source, e.ord
    from jsonb_array_elements(coalesce(p_modified, '[]'::jsonb)) with ordinality as e(item, ord),
      jsonb_to_record(e.item) as r(transaction_id text, account_id text, posted_on date, amount_cents bigint,
        pending boolean, category text, category_detailed text, merchant_name text, description text, payment_app text,
        counterparty_name text, location_city text, location_state text)
  ) x
  order by x.transaction_id, x.source desc, x.ord desc
  on conflict (student_id, transaction_id) do update set
    account_id = excluded.account_id,
    posted_on = excluded.posted_on,
    amount_cents = excluded.amount_cents,
    pending = excluded.pending,
    category = excluded.category,
    category_detailed = excluded.category_detailed,
    merchant_name = excluded.merchant_name,
    description = coalesce(excluded.description, t.description),
    payment_app = coalesce(excluded.payment_app, t.payment_app),
    counterparty_name = coalesce(excluded.counterparty_name, t.counterparty_name),
    location_city = coalesce(excluded.location_city, t.location_city),
    location_state = coalesce(excluded.location_state, t.location_state);

  delete from plaid.transactions t
  where t.student_id = v_student
    and t.transaction_id in (select jsonb_array_elements_text(coalesce(p_removed, '[]'::jsonb)));

  select count(*) into v_kept from plaid.transactions where student_id = v_student;
  if v_kept > 100000 then
    raise exception 'too many transactions kept' using errcode = '54000';
  end if;

  update plaid.items
  set transactions_cursor = p_cursor, transactions_synced_at = now()
  where student_id = v_student and item_id = p_item_id;
  return true;
end;
$$;

revoke execute on function public.save_bank_link(text, text, text) from public, anon;
revoke execute on function public.bank_link_secret() from public, anon;
revoke execute on function public.save_bank_balances(jsonb) from public, anon;
revoke execute on function public.mark_bank_link_status(text) from public, anon;
revoke execute on function public.disconnect_bank_link(text[]) from public, anon;
revoke execute on function public.clear_bank_update_notice(timestamptz) from public, anon;
grant execute on function public.save_bank_link(text, text, text) to authenticated;
grant execute on function public.bank_link_secret() to authenticated;
grant execute on function public.save_bank_balances(jsonb) to authenticated;
grant execute on function public.mark_bank_link_status(text) to authenticated;
grant execute on function public.disconnect_bank_link(text[]) to authenticated;
grant execute on function public.clear_bank_update_notice(timestamptz) to authenticated;
revoke execute on function public.apply_plaid_bank_notice(text, text) from public, anon, authenticated;
grant execute on function public.apply_plaid_bank_notice(text, text) to service_role;
revoke execute on function public.apply_plaid_transactions_sync_as(uuid, text, text, jsonb, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.apply_plaid_transactions_sync_as(uuid, text, text, jsonb, jsonb, jsonb, text) to service_role;
