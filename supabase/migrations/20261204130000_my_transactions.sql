-- Created with Claude Code (2026-12-04). A student's own posted transactions
-- for one month, so a number on Your money, This month opens the payments
-- behind it ("how does it know my income is $1,221?", Ben, Nov 15). Tapping
-- Income or a spending line shows these rows; they are never shown anywhere
-- without that tap (D44).
--
-- my_transactions(p_month): the caller's posted transactions in one calendar
-- month, newest first, with two flags that say which of This month's numbers
-- each one is part of:
-- - in_income: plaid.is_income(row), the rule income_by_month() counts;
-- - in_spending: plaid.is_spending(row), the rule
--   spending_by_detailed_category() counts. The app maps each row's detailed
--   category to Cense's line with web/src/lib/budget/categories.ts, exactly as
--   it maps the totals, so a line's rows add up to the line.
-- Both rules live in one place (20261116000000_plaid_transaction_descriptions.sql),
-- so the list and the totals cannot disagree;
-- supabase/tests/database/my_transactions.test.sql checks that the flagged
-- rows add up exactly to both totals functions.
--
-- Only what the student's own bank already shows them: date, amount, Plaid's
-- merchant name, the bank's own description (#116, D44) and categories. Never
-- another student's rows (auth.uid() only), never pending ones, never more
-- than one month. Students cannot call it signed out (anon refused).
--
-- Replaces 20261115120000_my_transactions.sql from the first version of
-- #115, which copied the rules and was never applied.
--
-- Applied by hand in the Supabase SQL editor after
-- 20261116000000_plaid_transaction_descriptions.sql: cense-preview first,
-- then production. Safe to run again.

create or replace function public.my_transactions(p_month date)
returns table (
  transaction_id text,
  posted_on date,
  merchant_name text,
  description text,
  -- Plaid's sign: positive is money out, negative is money in, in cents
  amount_cents bigint,
  category text,
  category_detailed text,
  in_income boolean,
  in_spending boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.transaction_id,
         t.posted_on,
         t.merchant_name,
         t.description,
         t.amount_cents,
         t.category,
         t.category_detailed,
         plaid.is_income(t),
         plaid.is_spending(t)
  from plaid.transactions t
  where t.student_id = auth.uid()
    and not t.pending
    and p_month is not null
    and t.posted_on >= date_trunc('month', p_month)::date
    and t.posted_on < (date_trunc('month', p_month) + interval '1 month')::date
  order by t.posted_on desc, t.transaction_id;
$$;

revoke execute on function public.my_transactions(date) from public, anon;
grant execute on function public.my_transactions(date) to authenticated;
