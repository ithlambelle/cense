-- Created with Claude Code (2026-12-04). More than one bank per student, and
-- the student chooses which accounts count in safe to spend (Ben, Dec 4).
--
-- Why: a student's checking and credit card are often at different banks,
-- and one Plaid Item is one sign-in at one bank, so a second bank is a second
-- Item. Until now Cense kept exactly one Item per student (plaid.items was
-- keyed by student). For the pilot, each student links every bank they use.
-- Plaid's Trial plan allows 10 production Items ever, so the pilot's
-- accounting (20261125120000_plaid_pilot.sql) stays per Item: every new bank
-- takes one slot of the student's allowance and of the budget. And a balance
-- that is not money to spend (a savings account) should not raise safe to
-- spend, so each account gets a "Count this account in safe to spend" choice.
--
-- What this does:
-- 1. plaid.items: one row per Item, keyed by item_id, with Plaid's
--    institution_id. The same institution twice for one student is refused
--    (unique), as Plaid's duplicate Item guidance asks; the app checks first,
--    because a duplicate exchange still costs a Trial slot.
-- 2. plaid.transactions gets item_id, so disconnecting one bank deletes that
--    bank's transactions and keeps the other's. Rows already saved get their
--    student's only Item.
-- 3. public.bank_items: one row per linked bank, as the student sees it (the
--    bank's name, status, when it was linked and last read, the update
--    notice). Those per-bank fields move here from bank_links. bank_links
--    stays one row per student and keeps what is the student's, not a
--    bank's: the set-aside, when they answered, and linked_at (when their
--    first bank was linked, the generation the first reading checks). The
--    bill answers and budget amounts still hang off bank_links, so they go
--    only when the last bank is disconnected.
-- 4. public.bank_balances: one set of rows per bank, with Plaid's account_id
--    and subtype. Existing rows are given their student's only bank; they
--    get account_id and subtype at the next refresh.
-- 5. public.account_choices (student, account_id, counted, updated_at): the
--    student's "Count this account in safe to spend" choice, keyed by Plaid's
--    account_id so it survives refreshes and a sign-in again. Students read
--    their own rows; set_account_counted() writes them, only for an account
--    of theirs that is not a card.
-- 6. public.bank_accounts: a view (as the caller, so row level security
--    applies) of the balances with `counted`: the student's choice, or by
--    default checking, money market, cash management, prepaid and PayPal
--    counted, savings and anything else not. Cards are null: always
--    subtracted, never a choice. A row saved before this migration (no
--    subtype yet) keeps the old rule: cash counted, other not.
-- 7. Every function that acted on "the" Item now names one: save_bank_link
--    (now returns the new bank's id, and the institution), bank_link_secret
--    (every bank), save_bank_balances, mark_bank_link_status and
--    clear_bank_update_notice (one bank, the caller's own), the server-only
--    apply_plaid_transactions_sync_as (that Item, for that student, under a
--    per-student lock so two banks' syncs count the 100,000-row cap one at a
--    time) and apply_plaid_bank_notice (the Item's own bank).
--    disconnect_bank(bank, done ids) disconnects one bank; the existing
--    disconnect_bank_link(done ids) disconnects all of them. Either deletes
--    bank_links (and with it the answers) once no bank is left.
--    save_bank_link refuses an 11th bank (54000), so a student calling it
--    directly cannot fill the tables.
--
-- Security: every function keeps `set search_path = ''`; nothing is granted
-- to anon or public; nothing in the plaid schema is granted to students.
-- Students read bank_items without its item_id (column grants).
--
-- Existing rows (production, Dec 4: one student, one Item, one balance row):
-- the Item keeps its token and transactions; its bank's name, status and
-- times move to a bank_items row; the balance row is kept and attached to
-- it; nothing is deleted. Plaid's institution_id is filled in at the next
-- refresh.
--
-- Order: paste after 20261204120000_bank_data_hardening.sql (PR #184),
-- cense-preview first, then production, right before this PR's app deploys.
-- The app before this PR reads columns this moves, so its bank screens fail
-- until the deploy finishes. Safe to run again.
-- Undo: supabase/rollbacks/20261204150000_multi_bank.down.sql.

-- 1. plaid.items: one row per Item -------------------------------------------

alter table plaid.items add column if not exists institution_id text;
alter table plaid.items drop constraint if exists items_institution_id_check;
alter table plaid.items add constraint items_institution_id_check
  check (char_length(institution_id) between 1 and 100);

do $$
begin
  -- plaid.transactions' old foreign key leans on the student_id primary key
  alter table plaid.transactions drop constraint if exists transactions_student_id_fkey;
  if exists (
    select 1 from pg_catalog.pg_constraint c
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.conrelid = 'plaid.items'::regclass and c.contype = 'p' and a.attname = 'student_id'
  ) then
    alter table plaid.items drop constraint items_pkey;
    alter table plaid.items add constraint items_pkey primary key (item_id);
    alter table plaid.items drop constraint if exists items_item_id_key;
  end if;
  -- for the foreign keys that tie a row to an Item and its student together
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'plaid.items'::regclass and conname = 'items_item_student_key') then
    alter table plaid.items add constraint items_item_student_key unique (item_id, student_id);
  end if;
end;
$$;

create index if not exists items_student_id on plaid.items (student_id);
-- the same bank twice for one student (Plaid's duplicate Items)
create unique index if not exists items_student_institution on plaid.items (student_id, institution_id)
  where institution_id is not null;

-- 2. plaid.transactions: which Item each row came from -----------------------

alter table plaid.transactions add column if not exists item_id text;
-- before this migration a student had at most one Item, so it is theirs
update plaid.transactions t set item_id = i.item_id
from plaid.items i
where t.item_id is null and i.student_id = t.student_id;
alter table plaid.transactions alter column item_id set not null;

do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'plaid.transactions'::regclass and conname = 'transactions_item_fkey') then
    alter table plaid.transactions add constraint transactions_item_fkey
      foreign key (item_id, student_id) references plaid.items (item_id, student_id) on delete cascade;
  end if;
end;
$$;
create index if not exists transactions_item_id on plaid.transactions (item_id);

-- 3. public.bank_items: one row per linked bank ------------------------------

create table if not exists public.bank_items (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.bank_links (student_id) on delete cascade,
  -- never shown to students (column grants below)
  item_id text not null unique references plaid.items (item_id) on delete cascade,
  institution_name text not null check (char_length(institution_name) between 1 and 100),
  -- reconnect_needed: Plaid answered ITEM_LOGIN_REQUIRED; Link in update mode
  -- fixes it. relink_needed: the Item is gone at Plaid or its token cannot be
  -- opened; only disconnecting and linking again fixes it.
  status text not null default 'active' check (status in ('active', 'reconnect_needed', 'relink_needed')),
  linked_at timestamptz not null default now(),
  -- when balances were last read from Plaid
  refreshed_at timestamptz,
  -- a verified Plaid notice not yet read (20261129110000_plaid_bank_notices.sql)
  bank_update_at timestamptz,
  constraint bank_items_id_student_key unique (id, student_id)
);
create index if not exists bank_items_student_id on public.bank_items (student_id);

-- The one bank each student had, from bank_links. Run only while bank_links
-- still has the moved columns (the first run), so running again is safe.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'bank_links' and column_name = 'institution_name') then
    execute $sql$
      insert into public.bank_items (student_id, item_id, institution_name, status, linked_at, refreshed_at, bank_update_at)
      select l.student_id, i.item_id, l.institution_name, l.status, l.linked_at, l.refreshed_at, l.bank_update_at
      from public.bank_links l
      join plaid.items i on i.student_id = l.student_id
      on conflict (item_id) do nothing
    $sql$;
  end if;
end;
$$;

-- 4. public.bank_balances: rows per bank, with account_id and subtype --------

alter table public.bank_balances add column if not exists bank_id uuid;
alter table public.bank_balances add column if not exists account_id text;
alter table public.bank_balances add column if not exists subtype text;
alter table public.bank_balances drop constraint if exists bank_balances_account_id_check;
alter table public.bank_balances add constraint bank_balances_account_id_check
  check (char_length(account_id) between 1 and 200);
alter table public.bank_balances drop constraint if exists bank_balances_subtype_check;
alter table public.bank_balances add constraint bank_balances_subtype_check
  check (char_length(subtype) between 1 and 50);

-- before this migration a student had at most one bank, so the rows are its
update public.bank_balances bb set bank_id = b.id
from public.bank_items b
where bb.bank_id is null and b.student_id = bb.student_id;
-- a row with no bank (a link left without a token, never expected) is read
-- again on the next link
delete from public.bank_balances where bank_id is null;
alter table public.bank_balances alter column bank_id set not null;

do $$
begin
  if exists (
    select 1 from pg_catalog.pg_constraint c
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.conrelid = 'public.bank_balances'::regclass and c.contype = 'p' and a.attname = 'student_id'
  ) then
    alter table public.bank_balances drop constraint bank_balances_pkey;
    alter table public.bank_balances add constraint bank_balances_pkey primary key (bank_id, position);
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.bank_balances'::regclass and conname = 'bank_balances_bank_fkey') then
    alter table public.bank_balances add constraint bank_balances_bank_fkey
      foreign key (bank_id, student_id) references public.bank_items (id, student_id) on delete cascade;
  end if;
end;
$$;
create index if not exists bank_balances_student_id on public.bank_balances (student_id);
create unique index if not exists bank_balances_student_account on public.bank_balances (student_id, account_id)
  where account_id is not null;

-- 5. public.account_choices: count this account in safe to spend ------------

create table if not exists public.account_choices (
  student_id uuid not null references public.bank_links (student_id) on delete cascade,
  account_id text not null check (char_length(account_id) between 1 and 200),
  counted boolean not null,
  updated_at timestamptz not null default now(),
  primary key (student_id, account_id)
);

-- 6. public.bank_accounts: the balances with what counts ---------------------

create or replace view public.bank_accounts with (security_invoker = true) as
select
  b.student_id,
  b.bank_id,
  b.position,
  b.account_id,
  b.name,
  b.mask,
  b.kind,
  b.subtype,
  b.balance_cents,
  case
    when b.kind = 'card' then null
    when c.counted is not null then c.counted
    when b.subtype is null then b.kind = 'cash'
    else b.subtype in ('checking', 'money market', 'cash management', 'prepaid', 'paypal')
  end as counted
from public.bank_balances b
left join public.account_choices c on c.student_id = b.student_id and c.account_id = b.account_id;

-- The moved columns leave bank_links last, after the backfill above.
alter table public.bank_links drop column if exists institution_name;
alter table public.bank_links drop column if exists status;
alter table public.bank_links drop column if exists refreshed_at;
alter table public.bank_links drop column if exists bank_update_at;

-- Supabase's default privileges give anon and authenticated every privilege
-- on new tables and views in public. Take them back so the grants below are
-- the only ones.
revoke all on table public.bank_items, public.account_choices, public.bank_accounts from public, anon, authenticated;
grant select (id, student_id, institution_name, status, linked_at, refreshed_at, bank_update_at) on public.bank_items to authenticated;
grant select on public.account_choices to authenticated;
grant select on public.bank_accounts to authenticated;

alter table public.bank_items enable row level security;
alter table public.account_choices enable row level security;

drop policy if exists "Students can read their own banks" on public.bank_items;
create policy "Students can read their own banks"
  on public.bank_items for select to authenticated
  using ((select auth.uid()) = student_id);
drop policy if exists "Students can read their own account choices" on public.account_choices;
create policy "Students can read their own account choices"
  on public.account_choices for select to authenticated
  using ((select auth.uid()) = student_id);

-- 7. Functions ---------------------------------------------------------------

-- Link a bank for the caller: the Item, the token ciphertext, the bank's
-- name and Plaid's institution id (null when Plaid gave none). Answers the
-- new bank's id. The first bank starts a fresh bank_links row (as before: a
-- row left without a token is replaced); a later one keeps the student's
-- answers. unique_violation (23505) when the Item or the institution is
-- already the caller's; the app then removes the new Item at Plaid. 22023 for
-- a value not shaped like a sealed token (20261117110000), 54000 past 10
-- banks. Calls for the same student run one at a time, and never alongside a
-- disconnect.
drop function if exists public.save_bank_link(text, text, text);
create or replace function public.save_bank_link(p_item_id text, p_token_ciphertext text, p_institution_name text, p_institution_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := auth.uid();
  v_bank uuid;
begin
  if v_student is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  if p_token_ciphertext is null or p_token_ciphertext !~ '^v1\.[A-Za-z0-9_-]{39,}$' then
    raise exception 'not a sealed token' using errcode = '22023';
  end if;
  -- the same lock as disconnecting, so a bank added while the last one is
  -- disconnected waits for it instead of losing its bank_links row
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('disconnect_bank_link:' || v_student::text, 0));
  if (select count(*) from plaid.items where student_id = v_student) >= 10 then
    raise exception 'too many banks' using errcode = '54000';
  end if;
  if not exists (select 1 from plaid.items where student_id = v_student) then
    delete from public.bank_links where student_id = v_student;
    insert into public.bank_links (student_id) values (v_student);
  end if;
  insert into plaid.items (student_id, item_id, token_ciphertext, institution_id)
  values (v_student, p_item_id, p_token_ciphertext, nullif(p_institution_id, ''));
  insert into public.bank_items (student_id, item_id, institution_name)
  values (v_student, p_item_id, p_institution_name)
  returning id into v_bank;
  return v_bank;
end;
$$;

-- Every bank of the caller's with its Item and token ciphertext, for the app
-- to decrypt, oldest first. The return type changes, so it is made again.
drop function if exists public.bank_link_secret();
create function public.bank_link_secret()
returns table (bank_id uuid, item_id text, token_ciphertext text, institution_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, i.item_id, i.token_ciphertext, i.institution_id
  from plaid.items i
  join public.bank_items b on b.item_id = i.item_id and b.student_id = i.student_id
  where i.student_id = auth.uid()
  order by b.linked_at, b.id;
$$;

-- The balances just read from Plaid replace that bank's old ones, and the
-- bank is active again. Plaid's institution id is kept when the Item has none
-- yet (an Item linked before this migration) and it is not another of the
-- caller's banks. False when the bank is not the caller's (or was
-- disconnected while Plaid answered).
drop function if exists public.save_bank_balances(jsonb);
create or replace function public.save_bank_balances(p_bank_id uuid, p_accounts jsonb, p_institution_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := auth.uid();
  v_item text;
begin
  if v_student is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  -- held until the end, so a disconnect cannot land halfway through
  select b.item_id into v_item from public.bank_items b
  where b.id = p_bank_id and b.student_id = v_student for update;
  if not found then
    return false;
  end if;
  delete from public.bank_balances where bank_id = p_bank_id;
  insert into public.bank_balances (student_id, bank_id, position, account_id, name, mask, kind, subtype, balance_cents)
  select v_student, p_bank_id, a.position, nullif(a.account_id, ''), a.name, a.mask, a.kind, nullif(a.subtype, ''), a.balance_cents
  from jsonb_to_recordset(coalesce(p_accounts, '[]'::jsonb))
    as a(position smallint, account_id text, name text, mask text, kind text, subtype text, balance_cents bigint);
  update public.bank_items
  set refreshed_at = now(), status = 'active'
  where id = p_bank_id;
  if nullif(p_institution_id, '') is not null then
    update plaid.items i set institution_id = p_institution_id
    where i.item_id = v_item and i.institution_id is null
      and not exists (select 1 from plaid.items o where o.student_id = v_student and o.institution_id = p_institution_id);
  end if;
  return true;
end;
$$;

-- One of the caller's banks needs a new sign-in (reconnect_needed) or is gone
-- (relink_needed). Only a good read sets it active again.
drop function if exists public.mark_bank_link_status(text);
create or replace function public.mark_bank_link_status(p_bank_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status is null or p_status not in ('reconnect_needed', 'relink_needed') then
    raise exception 'unknown bank link status' using errcode = '22023';
  end if;
  update public.bank_items set status = p_status
  where id = p_bank_id and student_id = auth.uid();
end;
$$;

-- The caller's choice for one account: counted in safe to spend or not. Only
-- for an account of theirs as last read that is not a card (cards are always
-- subtracted). False when there is no such account.
create or replace function public.set_account_counted(p_account_id text, p_counted boolean)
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
  if p_counted is null or not exists (
    select 1 from public.bank_balances b
    where b.student_id = v_student and b.account_id = p_account_id and b.kind <> 'card'
  ) then
    return false;
  end if;
  insert into public.account_choices (student_id, account_id, counted)
  values (v_student, p_account_id, p_counted)
  on conflict (student_id, account_id) do update set counted = excluded.counted, updated_at = now();
  return true;
end;
$$;

-- Deletes the given Items of the caller's (every one when p_item_ids is
-- null), queueing each one not in p_done_item_ids for the daily cleanup job,
-- as 20261118200000_disconnect_never_blocked.sql describes; the caller holds
-- the student's lock. Deletes bank_links (and the answers with it) once no
-- bank is left. True when anything was deleted; 54000 with nothing changed
-- when an Item would be queued and 3 or more already wait.
create or replace function plaid.disconnect_items(p_student uuid, p_item_ids text[], p_done_item_ids text[])
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_items int;
  v_links int := 0;
begin
  if exists (
    select 1 from plaid.items i
    where i.student_id = p_student
      and (p_item_ids is null or i.item_id = any (p_item_ids))
      and not coalesce(i.item_id = any (p_done_item_ids), false)
  ) and (select count(*) from plaid.account_cleanup q where q.student_id = p_student) >= 3 then
    raise exception 'too many bank removals waiting' using errcode = '54000';
  end if;
  insert into plaid.account_cleanup (student_id, item_id, token_ciphertext)
  select i.student_id, i.item_id, i.token_ciphertext
  from plaid.items i
  where i.student_id = p_student
    and (p_item_ids is null or i.item_id = any (p_item_ids))
    and not coalesce(i.item_id = any (p_done_item_ids), false)
  on conflict (item_id) do nothing;
  -- the choices for those banks' accounts
  delete from public.account_choices c
  using public.bank_balances bb
  join public.bank_items b on b.id = bb.bank_id
  where c.student_id = p_student and bb.student_id = p_student and c.account_id = bb.account_id
    and (p_item_ids is null or b.item_id = any (p_item_ids));
  -- takes the transactions, the bank_items rows and their balances
  delete from plaid.items i
  where i.student_id = p_student and (p_item_ids is null or i.item_id = any (p_item_ids));
  get diagnostics v_items = row_count;
  if not exists (select 1 from plaid.items where student_id = p_student) then
    delete from public.bank_links where student_id = p_student;
    get diagnostics v_links = row_count;
  end if;
  return v_items + v_links > 0;
end;
$$;
revoke all on function plaid.disconnect_items(uuid, text[], text[]) from public, anon, authenticated, service_role;

-- Disconnect every bank (Figma E3), as before: one call per student at a time.
create or replace function public.disconnect_bank_link(p_done_item_ids text[])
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
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('disconnect_bank_link:' || v_student::text, 0));
  return plaid.disconnect_items(v_student, null, p_done_item_ids);
end;
$$;

-- Disconnect one of the caller's banks. False, changing nothing, when it is
-- not theirs. The last bank takes the answers with it, as disconnecting all.
create or replace function public.disconnect_bank(p_bank_id uuid, p_done_item_ids text[])
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := auth.uid();
  v_item text;
begin
  if v_student is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('disconnect_bank_link:' || v_student::text, 0));
  select b.item_id into v_item from public.bank_items b where b.id = p_bank_id and b.student_id = v_student;
  if not found then
    return false;
  end if;
  return plaid.disconnect_items(v_student, array[v_item], p_done_item_ids);
end;
$$;

-- A verified Plaid notice lands on the Item's own bank (service role only).
create or replace function public.apply_plaid_bank_notice(p_item_id text, p_notice text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_notice is null or p_notice not in ('updates', 'reconnect', 'relink') then raise exception 'invalid bank notice'; end if;
  update public.bank_items b set bank_update_at = clock_timestamp(),
    status = case when p_notice = 'relink' or b.status = 'relink_needed' then 'relink_needed'
      when p_notice = 'reconnect' then 'reconnect_needed' else b.status end
  where b.item_id = p_item_id;
end;
$$;

-- A refresh that read one bank clears the notice it saw on that bank, unless
-- a newer one arrived or the bank is not active.
drop function if exists public.clear_bank_update_notice(timestamptz);
create or replace function public.clear_bank_update_notice(p_bank_id uuid, p_seen_at timestamptz)
returns void language sql security definer set search_path = '' as $$
  update public.bank_items set bank_update_at = null
  where id = p_bank_id and student_id = auth.uid() and bank_update_at = p_seen_at and status = 'active';
$$;

-- One finished Transactions Sync (every page) for one of the student's Items,
-- as 20261204120000_bank_data_hardening.sql, for the student the server
-- names: rows are saved with their Item, removed ids deleted only from that
-- Item, and its cursor moved. False, saving nothing, when the Item is not the
-- student's (disconnected or relinked while Plaid answered) or its saved
-- cursor is no longer p_start_cursor. A row already saved under another Item
-- is never moved. Syncs for the same student run one at a time, so the
-- 100,000-row cap counts every bank once.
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
  v_cursor text;
  v_kept integer;
begin
  if v_student is null then
    raise exception 'no student' using errcode = '28000';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('plaid_transactions_sync:' || v_student::text, 0));
  -- held until the end, so a disconnect cannot land halfway through
  select i.transactions_cursor into v_cursor
  from plaid.items i where i.student_id = v_student and i.item_id = p_item_id for update;
  if not found then
    return false;
  end if;
  if nullif(v_cursor, '') is distinct from nullif(p_start_cursor, '') then
    return false;
  end if;

  insert into plaid.transactions as t
    (student_id, item_id, transaction_id, account_id, posted_on, amount_cents, pending, category, category_detailed, merchant_name,
     description, payment_app, counterparty_name, location_city, location_state)
  select distinct on (x.transaction_id)
    v_student, p_item_id, x.transaction_id, x.account_id, x.posted_on, x.amount_cents, coalesce(x.pending, false),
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
    -- an older app that sends no description never wipes one already saved
    description = coalesce(excluded.description, t.description),
    payment_app = coalesce(excluded.payment_app, t.payment_app),
    -- the same for the other party and the place, until the app sends them
    counterparty_name = coalesce(excluded.counterparty_name, t.counterparty_name),
    location_city = coalesce(excluded.location_city, t.location_city),
    location_state = coalesce(excluded.location_state, t.location_state)
  where t.item_id = excluded.item_id;

  delete from plaid.transactions t
  where t.student_id = v_student and t.item_id = p_item_id
    and t.transaction_id in (select jsonb_array_elements_text(coalesce(p_removed, '[]'::jsonb)));

  -- counted after the removals, so ids sent again (already kept) never count twice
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

-- Who can run what: signed-in students only, never anon; the server-only
-- functions keep the service role only.
revoke execute on function public.save_bank_link(text, text, text, text) from public, anon;
revoke execute on function public.bank_link_secret() from public, anon;
revoke execute on function public.save_bank_balances(uuid, jsonb, text) from public, anon;
revoke execute on function public.mark_bank_link_status(uuid, text) from public, anon;
revoke execute on function public.set_account_counted(text, boolean) from public, anon;
revoke execute on function public.disconnect_bank_link(text[]) from public, anon;
revoke execute on function public.disconnect_bank(uuid, text[]) from public, anon;
revoke execute on function public.clear_bank_update_notice(uuid, timestamptz) from public, anon;
grant execute on function public.save_bank_link(text, text, text, text) to authenticated;
grant execute on function public.bank_link_secret() to authenticated;
grant execute on function public.save_bank_balances(uuid, jsonb, text) to authenticated;
grant execute on function public.mark_bank_link_status(uuid, text) to authenticated;
grant execute on function public.set_account_counted(text, boolean) to authenticated;
grant execute on function public.disconnect_bank_link(text[]) to authenticated;
grant execute on function public.disconnect_bank(uuid, text[]) to authenticated;
grant execute on function public.clear_bank_update_notice(uuid, timestamptz) to authenticated;
revoke execute on function public.apply_plaid_bank_notice(text, text) from public, anon, authenticated;
grant execute on function public.apply_plaid_bank_notice(text, text) to service_role;
revoke execute on function public.apply_plaid_transactions_sync_as(uuid, text, text, jsonb, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.apply_plaid_transactions_sync_as(uuid, text, text, jsonb, jsonb, jsonb, text) to service_role;
