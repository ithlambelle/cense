-- Created with Claude Code (2026-12-06). Money moved in from the student's own
-- account at a bank Cense cannot see ("ONLINE TRANSFER FROM ALLY BANK SAVINGS")
-- is not income. Safe to spend v2's detector already reads it that way
-- (namesInstitution in web/src/lib/budget/recurring.ts, #191), but This month's
-- Money in still used plaid.is_income without the rule, so the two screens
-- could disagree about the same deposit (Ben, Dec 6). This puts the same rule
-- in plaid.is_income, which income_by_month() and my_transactions() share.
-- Family money from a person stays income (D34): "ZELLE FROM CHASE MILLER" is
-- a person, "XFER FROM CHASE" and "FROM ALLY SAV 1234" are banks.
--
-- Keep plaid.names_institution aligned with namesInstitution, and
-- plaid.transfer_sender with SENDER and REFERENCE_SUFFIX, in recurring.ts.
-- Safe to run again. Undo: supabase/rollbacks/20261206130000_income_own_bank.down.sql.

-- The sender a bank line names: "ONLINE TRANSFER FROM ALLY BANK SAVINGS CONF#123"
-- is "ALLY BANK SAVINGS". Null when the line names none.
create or replace function plaid.transfer_sender(p_description text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(
    btrim(
      regexp_replace(
        substring(regexp_replace(coalesce(p_description, ''), '\s+', ' ', 'g') from '(?i)\mfrom\s+([a-z].*)$'),
        '\s+(?:(?:conf(?:irmation)?|ref(?:erence)?|trace)(?:\y|#)|(?:ppd\s+)?id\y).*$',
        '',
        'i'
      )
    ),
    ''
  );
$$;

-- A bank or other financial institution, never a person. Brands that are also
-- people's names count only when nothing but banking words is left.
create or replace function plaid.names_institution(p_sender text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    p_sender ~* '\m(bank|banking|savings|credit union|financial|finance|brokerage|invest\w*|capital one|sofi|wealthfront|betterment|chime|fidelity|robinhood|citi|citibank|wells fargo|pnc|us bank|navy federal|usaa|goldman sachs|marcus by goldman|charles schwab|jpmorgan|acorns|coinbase|m1 finance)\M'
    or btrim(
      regexp_replace(
        regexp_replace(
          regexp_replace(p_sender, '\s+(?:(?:conf(?:irmation)?|ref(?:erence)?|trace)(?:\y|#)|(?:ppd\s+)?id\y).*$', '', 'i'),
          '\m(sav(ings)?|chk|checking|acct|account|ach|online|transfer|xfer|ext|external|trnsfr|dda|via|by|the|of|from|to)\M',
          ' ',
          'gi'
        ),
        '[^a-z]+',
        ' ',
        'gi'
      )
    ) ~* '^(ally|chase|marcus|discover|citizens|td|schwab|santander|varo)$',
    false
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


revoke execute on function plaid.transfer_sender(text) from public, anon, authenticated;
revoke execute on function plaid.names_institution(text) from public, anon, authenticated;
revoke execute on function plaid.is_income(plaid.transactions) from public, anon, authenticated;
