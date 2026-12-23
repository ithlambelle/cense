-- Created with Claude Code (2026-12-23). Correcting what counts as spending
-- (US-14): two reasons this month's spending can be too high, and the fix for
-- each.
--
-- 1. Money moved between the savings buckets inside one account. Some banks
--    send each move as its own transaction ("Travel Withdrawal CASH_CATEGORY",
--    "Travel Deposit CASH_CATEGORY"), which Plaid labels a withdrawal, a
--    donation or a deposit. plaid.is_bucket_move(description) knows that line,
--    and plaid.is_spending and plaid.is_income now leave it out. The same rule
--    in the app: web/src/lib/budget/bucket-move.ts (keep them the same).
-- 2. Money that came back, which no bank says: a friend pays their share of a
--    dinner by Venmo, or the student only moved their own money. Only the
--    student knows, so they say so: transaction_corrections holds, for one
--    transaction, how many cents of it do not count. A payment someone paid
--    back also has a row for each deposit that paid it (for_transaction_id),
--    so that deposit is never counted as income as well.
--
-- Who reads and writes: a student reads only their own rows (row level
-- security) and never writes them. Only the server does, through
-- save_transaction_correction_as and delete_transaction_correction_as
-- (service role only), called with the student of the verified session, as
-- paycheck_answers is. A row goes with its transaction: disconnecting the
-- bank deletes both.
--
-- income_by_month() and spending_by_detailed_category() take the corrections
-- off. With no corrections and no bucket moves every total is as before.
-- The app works without this migration: a missing table reads as no
-- corrections, and the screen does not offer one.
-- Safe to run again. Undo: supabase/rollbacks/20261223120000_transaction_corrections.down.sql.

create or replace function plaid.is_bucket_move(p_description text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_description ~* '\m(withdrawal|deposit)\s+cash_category\s*$', false);
$$;

revoke execute on function plaid.is_bucket_move(text) from public, anon, authenticated;

-- plaid.is_spending as 20261116000000 has it, less bucket moves.
create or replace function plaid.is_spending(t plaid.transactions)
returns boolean
language sql
stable
set search_path = ''
as $$
  select not plaid.is_bucket_move(t.description)
    and (t.category is distinct from 'TRANSFER_OUT'
    or (
      coalesce(t.category_detailed, '') not in (
        'TRANSFER_OUT_SAVINGS',
        'TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS'
      )
      and not exists (
        select 1
        from plaid.transactions i
        where i.student_id = t.student_id
          and i.account_id <> t.account_id
          and not i.pending
          and i.category = 'TRANSFER_IN'
          and i.amount_cents = -t.amount_cents
          and i.posted_on between t.posted_on - 3 and t.posted_on + 3
      )
      and (
        -- cash taken out
        t.category_detailed = 'TRANSFER_OUT_WITHDRAWAL'
        -- any payment app payment, named or not (D43)
        or plaid.payment_app_of(t) is not null
        or t.category_detailed like 'TRANSFER\_OUT\_%FROM\_APPS'
        -- the bank says who got it, and it is not one of their own accounts
        or (
          t.description ~* '\mto\s+[a-z]'
          and not plaid.names_own_account(t.description)
        )
        -- a merchant name on anything but a general account transfer (the rule before)
        or (
          coalesce(t.category_detailed, '') <> 'TRANSFER_OUT_ACCOUNT_TRANSFER'
          and nullif(btrim(t.merchant_name), '') is not null
        )
      )
    ));
$$;

-- plaid.is_income as 20261206130000 has it, less bucket moves.
create or replace function plaid.is_income(t plaid.transactions)
returns boolean
language sql
stable
set search_path = ''
as $$
  select t.amount_cents < 0
    and not plaid.is_bucket_move(t.description)
    and (
      t.category = 'INCOME'
      or (
        t.category = 'TRANSFER_IN'
        and coalesce(t.category_detailed, '') not in (
          'TRANSFER_IN_SAVINGS',
          'TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS',
          'TRANSFER_IN_CASH_ADVANCES_AND_LOANS'
        )
        and not exists (
          select 1
          from plaid.transactions o
          where o.student_id = t.student_id
            and o.account_id <> t.account_id
            and not o.pending
            and o.category = 'TRANSFER_OUT'
            and o.amount_cents = -t.amount_cents
            and o.posted_on between t.posted_on - 3 and t.posted_on + 3
        )
        and not plaid.is_cash_out(concat_ws(' ', t.merchant_name, t.description))
        -- the student's own money from an unlinked bank, by the sender the bank
        -- line names, or Plaid's merchant name unless it is a deposit (a check at
        -- the branch can carry the student's own bank as merchant): never income
        and not plaid.names_institution(plaid.transfer_sender(t.description))
        and not (
          coalesce(t.category_detailed, '') <> 'TRANSFER_IN_DEPOSIT'
          and plaid.names_institution(t.merchant_name)
        )
        and (
          -- a deposit, with or without a name (D37)
          t.category_detailed = 'TRANSFER_IN_DEPOSIT'
          -- the bank says who sent it, and it is not one of their own accounts
          or (
            t.description ~* '\mfrom\s+[a-z]'
            and not plaid.names_own_account(t.description)
          )
          -- no usable description: the rule before, by merchant name
          or (
            coalesce(t.category_detailed, '') not in ('TRANSFER_IN_ACCOUNT_TRANSFER', 'TRANSFER_IN_TRANSFER_IN_FROM_APPS')
            and nullif(btrim(t.merchant_name), '') is not null
            and btrim(t.merchant_name) !~* '^(venmo|cash ?app|pay ?pal)$'
            and btrim(t.merchant_name) !~* '\m(venmo|cash ?app|pay ?pal)\M.*\mtransfer\M'
          )
          or (
            t.category_detailed = 'TRANSFER_IN_ACCOUNT_TRANSFER'
            and t.merchant_name ~* '\mzelle\M'
          )
        )
      )
    );
$$;

revoke execute on function plaid.is_spending(plaid.transactions) from public, anon, authenticated;
revoke execute on function plaid.is_income(plaid.transactions) from public, anon, authenticated;

create table if not exists public.transaction_corrections (
  student_id uuid not null,
  transaction_id text not null,
  -- How much of it does not count, in whole cents, whichever way it went.
  left_out_cents bigint not null check (left_out_cents > 0),
  -- On a deposit: the payment it paid back. Null on the payment itself.
  for_transaction_id text,
  created_at timestamptz not null default now(),
  primary key (student_id, transaction_id),
  foreign key (student_id, transaction_id) references plaid.transactions (student_id, transaction_id) on delete cascade,
  -- Undoing the payment undoes its deposits.
  foreign key (student_id, for_transaction_id) references public.transaction_corrections (student_id, transaction_id) on delete cascade,
  check (for_transaction_id is distinct from transaction_id)
);
create index if not exists transaction_corrections_for on public.transaction_corrections (student_id, for_transaction_id);

revoke all on table public.transaction_corrections from public, anon, authenticated;
grant select on table public.transaction_corrections to authenticated;
alter table public.transaction_corrections enable row level security;
drop policy if exists "Students can read their own transaction corrections" on public.transaction_corrections;
create policy "Students can read their own transaction corrections"
  on public.transaction_corrections for select to authenticated
  using ((select auth.uid()) = student_id);

-- A deposit that goes stops paying its payment back: the payment counts again
-- for that much. It goes when the bank removes it or when its bank is
-- disconnected. (Undoing the payment removes the payment's row first, so
-- there is nothing left to change.)
create or replace function plaid.payback_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.transaction_corrections c
  where c.student_id = old.student_id and c.transaction_id = old.for_transaction_id and c.left_out_cents <= old.left_out_cents;
  update public.transaction_corrections c set left_out_cents = c.left_out_cents - old.left_out_cents
  where c.student_id = old.student_id and c.transaction_id = old.for_transaction_id;
  return null;
end;
$$;
revoke execute on function plaid.payback_gone() from public, anon, authenticated;
drop trigger if exists payback_gone on public.transaction_corrections;
create trigger payback_gone after delete on public.transaction_corrections
  for each row when (old.for_transaction_id is not null) execute function plaid.payback_gone();

-- The bank changed an amount the student answered about. A payment or deposit
-- now smaller than what was left out of it, or one that now goes the other
-- way, no longer fits the answer, so the answer goes and it counts in full.
create or replace function plaid.corrected_amount_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.transaction_corrections c
  where c.student_id = new.student_id and c.transaction_id = new.transaction_id
    and (sign(new.amount_cents) <> sign(old.amount_cents)
      or abs(new.amount_cents) < c.left_out_cents);
  return null;
end;
$$;
revoke execute on function plaid.corrected_amount_changed() from public, anon, authenticated;
drop trigger if exists corrected_amount_changed on plaid.transactions;
create trigger corrected_amount_changed after update on plaid.transactions
  for each row when (old.amount_cents is distinct from new.amount_cents) execute function plaid.corrected_amount_changed();

-- The two totals as 20261116000000 has them, less what students left out.
create or replace function public.income_by_month(p_months integer default 3)
returns table (month date, income_cents bigint, transaction_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select date_trunc('month', t.posted_on)::date,
         (-sum(t.amount_cents + least(coalesce(c.left_out_cents, 0), -t.amount_cents)))::bigint,
         count(*)::integer
  from plaid.transactions t
  left join public.transaction_corrections c
    on c.student_id = t.student_id and c.transaction_id = t.transaction_id
  where t.student_id = auth.uid()
    and not t.pending
    and plaid.is_income(t)
    and coalesce(c.left_out_cents, 0) < -t.amount_cents
    and t.posted_on >= (date_trunc('month', current_date)
                        - make_interval(months => greatest(1, least(coalesce(p_months, 3), 3)) - 1))::date
  group by 1
  order by 1;
$$;

create or replace function public.spending_by_detailed_category(p_month date)
returns table (
  category text,
  category_detailed text,
  out_cents bigint,
  in_cents bigint,
  transaction_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.category,
         t.category_detailed,
         coalesce(sum(t.amount_cents - least(coalesce(c.left_out_cents, 0), t.amount_cents)) filter (where t.amount_cents > 0), 0)::bigint,
         coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::bigint,
         count(*)::integer
  from plaid.transactions t
  left join public.transaction_corrections c
    on c.student_id = t.student_id and c.transaction_id = t.transaction_id
  where t.student_id = auth.uid()
    and not t.pending
    and p_month is not null
    and t.posted_on >= date_trunc('month', p_month)::date
    and t.posted_on < (date_trunc('month', p_month) + interval '1 month')::date
    and plaid.is_spending(t)
    -- all of it left out: not in the total, or its count
    and not (t.amount_cents > 0 and coalesce(c.left_out_cents, 0) >= t.amount_cents)
  group by t.category, t.category_detailed
  order by 3 desc, 1, 2;
$$;

revoke execute on function public.income_by_month(integer) from public, anon;
grant execute on function public.income_by_month(integer) to authenticated;
revoke execute on function public.spending_by_detailed_category(date) from public, anon;
grant execute on function public.spending_by_detailed_category(date) to authenticated;

-- Saves what a student said about one payment, replacing what was there:
-- the deposits that paid it back (p_paid_back_by: what is left out is what
-- they add up to), an amount (p_left_out_cents), or both, when the amount is
-- the most the deposits may leave out (a payment already partly refunded).
-- False when the payment is not one of the student's posted payments. Refused
-- (22023): neither, an amount outside 1 cent to the payment, more than
-- 10 deposits, or a deposit that is not the student's posted money in or
-- already pays back another payment. Takes the student's bank lock first, so it never races a
-- disconnect.
create or replace function public.save_transaction_correction_as(
  p_student_id uuid,
  p_transaction_id text,
  p_left_out_cents bigint default null,
  p_paid_back_by text[] default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amount bigint;
  v_left bigint;
  v_deposit record;
  v_found integer := 0;
begin
  if p_student_id is null or p_transaction_id is null
    or (p_left_out_cents is null and coalesce(cardinality(p_paid_back_by), 0) = 0)
    or cardinality(p_paid_back_by) > 10 then
    raise exception 'an amount or 1 to 10 deposits is required' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('disconnect_bank_link:' || p_student_id::text, 0));
  select amount_cents into v_amount from plaid.transactions
  where student_id = p_student_id and transaction_id = p_transaction_id and not pending and amount_cents > 0;
  if v_amount is null then
    return false;
  end if;
  if p_left_out_cents is not null and (p_left_out_cents < 1 or p_left_out_cents > v_amount) then
    raise exception 'the amount must be part of the payment' using errcode = '22023';
  end if;

  delete from public.transaction_corrections where student_id = p_student_id and transaction_id = p_transaction_id;
  insert into public.transaction_corrections (student_id, transaction_id, left_out_cents)
  values (p_student_id, p_transaction_id, coalesce(p_left_out_cents, v_amount));
  if coalesce(cardinality(p_paid_back_by), 0) = 0 then
    return true;
  end if;

  v_left := coalesce(p_left_out_cents, v_amount);
  for v_deposit in
    select t.transaction_id, -t.amount_cents as cents from plaid.transactions t
    where t.student_id = p_student_id and t.transaction_id = any (p_paid_back_by) and not t.pending and t.amount_cents < 0
      and not exists (
        select 1 from public.transaction_corrections c
        where c.student_id = t.student_id and c.transaction_id = t.transaction_id)
    order by t.posted_on, t.transaction_id
  loop
    v_found := v_found + 1;
    if v_left > 0 then
      insert into public.transaction_corrections (student_id, transaction_id, left_out_cents, for_transaction_id)
      values (p_student_id, v_deposit.transaction_id, least(v_deposit.cents, v_left), p_transaction_id);
      v_left := v_left - least(v_deposit.cents, v_left);
    end if;
  end loop;
  if v_found <> (select count(distinct id) from unnest(p_paid_back_by) as id) then
    raise exception 'unknown deposit' using errcode = '22023';
  end if;
  update public.transaction_corrections set left_out_cents = coalesce(p_left_out_cents, v_amount) - v_left
  where student_id = p_student_id and transaction_id = p_transaction_id;
  return true;
end;
$$;

revoke execute on function public.save_transaction_correction_as(uuid, text, bigint, text[]) from public, anon, authenticated;
grant execute on function public.save_transaction_correction_as(uuid, text, bigint, text[]) to service_role;

-- Undo: the payment counts in full again, and so do the deposits that paid
-- it back. True when there was something to undo.
create or replace function public.delete_transaction_correction_as(p_student_id uuid, p_transaction_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  if p_student_id is null or p_transaction_id is null then
    raise exception 'a payment is required' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('disconnect_bank_link:' || p_student_id::text, 0));
  delete from public.transaction_corrections
  where student_id = p_student_id and transaction_id = p_transaction_id and for_transaction_id is null;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke execute on function public.delete_transaction_correction_as(uuid, text) from public, anon, authenticated;
grant execute on function public.delete_transaction_correction_as(uuid, text) to service_role;
