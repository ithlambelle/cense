-- Created with Claude Code (2026-12-07). Safe to spend v2.1: bills every 3, 6
-- or 12 months (Ben approved, Dec 7: car insurance, a yearly subscription, a
-- registration), found in up to 2 years of the student's transactions and set
-- aside a little every day until each is due.
--
-- Why a table: Cense keeps up to 2 years of transactions (Plaid
-- days_requested 730) but safe to spend reads 124 days on every Home load,
-- and reading 2 years there would make a slow page slower (Ben, Dec 7: "the
-- site is too slow already"). So the server reads the 2 years after a bank
-- sync, at most once a day (web/src/lib/plaid/long-bills.ts), finds the bills
-- (web/src/lib/safe-to-spend/long-bills.ts) and saves them here: one small row
-- per student, a handful of bills. Safe to spend reads only this row.
--
-- Who reads and writes:
-- - A student reads only their own row (row level security), and never
--   writes it: the bills come from the bank, not from the student.
-- - Only the server writes it, through save_long_cycle_bills(student, bills),
--   service role only, called with the id of the student in the verified
--   session, as apply_plaid_transactions_sync_as is.
-- - It goes with the bank data: deleted with bank_links (the last bank
--   disconnected, or the account deleted), and cleared when any one bank is
--   disconnected, since its transactions are gone (the next refresh finds
--   the bills again from the banks left).
--
-- Each bill (bills, a JSON array of at most 20): key, name (the merchant, up
-- to 100 characters), amountCents, cadence (quarterly, semiannual, annual),
-- nextDue, lastSeen, since (the first day it is set aside this cycle) and
-- categoryDetailed (Plaid's, or null). No transaction ids, no account ids,
-- no bank lines. checked_at: when the server last looked, so it looks at most
-- once a day.
--
-- Also (audit, Dec 8, at the end of this file): my_recent_transactions_page,
-- the student's own recent transactions read by keyset past 5,000 rows.
--
-- The app works without this migration: a missing table reads as no bills,
-- a missing function skips the save, silently, and the transactions are read
-- with my_recent_transactions as before.
-- Safe to run again. Undo: supabase/rollbacks/20261207120000_long_cycle_bills.down.sql.

create table if not exists public.long_cycle_bills (
  student_id uuid primary key references public.bank_links (student_id) on delete cascade,
  bills jsonb not null default '[]'::jsonb,
  checked_at timestamptz not null default now(),
  constraint long_cycle_bills_shape check (
    jsonb_typeof(bills) = 'array'
    and jsonb_array_length(bills) <= 20
    and octet_length(bills::text) <= 20000
  )
);

-- Supabase's default privileges give anon and authenticated every privilege
-- on new tables in public. Take them back so the grant below is the only one.
revoke all on table public.long_cycle_bills from public, anon, authenticated;
grant select on table public.long_cycle_bills to authenticated;

alter table public.long_cycle_bills enable row level security;
drop policy if exists "Students can read their own long cycle bills" on public.long_cycle_bills;
create policy "Students can read their own long cycle bills"
  on public.long_cycle_bills for select to authenticated
  using ((select auth.uid()) = student_id);

-- Saves the bills the server found for one student, replacing what was there,
-- and stamps checked_at. False when the student has no linked bank (nothing
-- is saved). Each bill must be an object with a name, a whole positive
-- amount, a cadence and three dates; anything else is refused (22023), so a
-- bad save never reaches Home. Takes the student's bank lock first, so it
-- never races a disconnect.
create or replace function public.save_long_cycle_bills(p_student_id uuid, p_bills jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_student_id is null or p_bills is null or jsonb_typeof(p_bills) <> 'array' or jsonb_array_length(p_bills) > 20 then
    raise exception 'bills must be an array of at most 20' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_bills) as b(bill)
    where jsonb_typeof(b.bill) <> 'object'
      or jsonb_typeof(b.bill -> 'key') is distinct from 'string'
      or jsonb_typeof(b.bill -> 'name') is distinct from 'string'
      or char_length(b.bill ->> 'name') not between 1 and 100
      or jsonb_typeof(b.bill -> 'amountCents') is distinct from 'number'
      or (b.bill ->> 'amountCents') !~ '^[1-9][0-9]{0,9}$'
      or (b.bill ->> 'cadence') is null
      or (b.bill ->> 'cadence') not in ('quarterly', 'semiannual', 'annual')
      or coalesce(b.bill ->> 'nextDue', '') !~ '^\d{4}-\d{2}-\d{2}$'
      or coalesce(b.bill ->> 'lastSeen', '') !~ '^\d{4}-\d{2}-\d{2}$'
      or coalesce(b.bill ->> 'since', '') !~ '^\d{4}-\d{2}-\d{2}$'
      or jsonb_typeof(coalesce(b.bill -> 'categoryDetailed', 'null'::jsonb)) not in ('string', 'null')
  ) then
    raise exception 'each bill needs a name, an amount, a cadence and its dates' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('disconnect_bank_link:' || p_student_id::text, 0));
  if not exists (select 1 from public.bank_links where student_id = p_student_id) then
    return false;
  end if;
  insert into public.long_cycle_bills (student_id, bills, checked_at)
  values (p_student_id, p_bills, now())
  on conflict (student_id) do update set bills = excluded.bills, checked_at = excluded.checked_at;
  return true;
end;
$$;

revoke execute on function public.save_long_cycle_bills(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_long_cycle_bills(uuid, jsonb) to service_role;

-- One bank disconnected: its transactions are gone, so bills found in them
-- must go too. The row is cleared; the next refresh finds the bills again
-- from the banks left. (The last bank takes bank_links, and the cascade above
-- takes the row.)
create or replace function public.forget_long_cycle_bills()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.long_cycle_bills where student_id = old.student_id;
  return old;
end;
$$;

revoke execute on function public.forget_long_cycle_bills() from public, anon, authenticated;

drop trigger if exists bank_items_forget_long_cycle_bills on public.bank_items;
create trigger bank_items_forget_long_cycle_bills
  after delete on public.bank_items
  for each row execute function public.forget_long_cycle_bills();

-- The student's own recent transactions a page at a time, by keyset (audit,
-- Dec 8): my_recent_transactions (20261121120000) stops at 5,000 rows, and
-- read with offsets a sync landing between two pages repeats or skips rows,
-- while the read reports success. The 2 years read for bills every few
-- months (web/src/lib/plaid/pages.ts) passed 5,000 rows for a heavy student
-- and found bills from a cut list. Same rows and columns as
-- my_recent_transactions, newest first with ties by transaction id, at most
-- 1,000 a call (the Data API's max_rows), starting after the last row of the
-- page before (p_before_posted_on, p_after_transaction_id; both null for the
-- first page). The app reads up to 30 pages (30,000 rows) and treats a full
-- 30th page as a partial read: bills every few months are then not saved.
-- Until this migration is applied the app reads my_recent_transactions as
-- before, and treats its 5,000th row as a partial read the same way.
create or replace function public.my_recent_transactions_page(
  p_days integer,
  p_before_posted_on date default null,
  p_after_transaction_id text default null
)
returns table (
  transaction_id text,
  account_id text,
  posted_on date,
  -- Plaid's sign: positive is money out, negative is money in, in cents
  amount_cents bigint,
  pending boolean,
  category text,
  category_detailed text,
  merchant_name text,
  description text
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.transaction_id, t.account_id, t.posted_on, t.amount_cents, t.pending,
         t.category, t.category_detailed, t.merchant_name, t.description
  from plaid.transactions t
  where t.student_id = auth.uid()
    and p_days is not null
    and t.posted_on >= current_date - least(greatest(p_days, 1), 730)
    and (p_before_posted_on is null
      or t.posted_on < p_before_posted_on
      or (t.posted_on = p_before_posted_on and t.transaction_id > coalesce(p_after_transaction_id, '')))
  order by t.posted_on desc, t.transaction_id
  limit 1000;
$$;

revoke execute on function public.my_recent_transactions_page(integer, date, text) from public, anon;
grant execute on function public.my_recent_transactions_page(integer, date, text) to authenticated;
