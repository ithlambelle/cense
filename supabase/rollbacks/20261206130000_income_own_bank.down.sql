-- Created with Claude Code (2026-12-06). Undoes 20261206130000_income_own_bank.sql:
-- plaid.is_income as 20261116000000_plaid_transaction_descriptions.sql left it,
-- then the two helpers dropped.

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


revoke execute on function plaid.is_income(plaid.transactions) from public, anon, authenticated;
drop function if exists plaid.names_institution(text);
drop function if exists plaid.transfer_sender(text);
