-- Created with Claude Code (2026-12-23). Undoes 20261223120000_transaction_corrections.sql:
-- the four rules and totals as they were, then the saves and the table, with
-- the students' corrections in it. The app keeps working without them.

create or replace function plaid.is_spending(t plaid.transactions)
returns boolean
language sql
stable
set search_path = ''
as $$
  select t.category is distinct from 'TRANSFER_OUT'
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
    );
$$;

create or replace function plaid.is_income(t plaid.transactions)
returns boolean
language sql
stable
set search_path = ''
as $$
  select t.amount_cents < 0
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

create or replace function public.income_by_month(p_months integer default 3)
returns table (month date, income_cents bigint, transaction_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select date_trunc('month', t.posted_on)::date,
         (-sum(t.amount_cents))::bigint,
         count(*)::integer
  from plaid.transactions t
  where t.student_id = auth.uid()
    and not t.pending
    and plaid.is_income(t)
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
         coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0), 0)::bigint,
         coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::bigint,
         count(*)::integer
  from plaid.transactions t
  where t.student_id = auth.uid()
    and not t.pending
    and p_month is not null
    and t.posted_on >= date_trunc('month', p_month)::date
    and t.posted_on < (date_trunc('month', p_month) + interval '1 month')::date
    and plaid.is_spending(t)
  group by t.category, t.category_detailed
  order by 3 desc, 1, 2;
$$;

revoke execute on function public.income_by_month(integer) from public, anon;
grant execute on function public.income_by_month(integer) to authenticated;
revoke execute on function public.spending_by_detailed_category(date) from public, anon;
grant execute on function public.spending_by_detailed_category(date) to authenticated;

drop function if exists public.delete_transaction_correction_as(uuid, text);
drop function if exists public.save_transaction_correction_as(uuid, text, bigint, text[]);
drop trigger if exists corrected_amount_changed on plaid.transactions;
drop function if exists plaid.corrected_amount_changed();
drop table if exists public.transaction_corrections;
drop function if exists plaid.payback_gone();
drop function if exists plaid.is_bucket_move(text);
