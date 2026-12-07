-- Created with Claude Code (2026-12-06). Money moved in from the student's own
-- account at a bank Cense cannot see is not income on This month
-- (20261206120000_income_own_bank.sql), the same rule safe to spend v2's
-- detector uses (namesInstitution, web/src/lib/budget/recurring.ts), so the two
-- screens agree. Family money from a person stays income (D34). One
-- transaction, rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(14);

insert into auth.users (id, email) values
  ('f3000000-0000-4000-8000-000000000001', 'own-bank-ana@example.com');
insert into plaid.items (student_id, item_id, token_ciphertext) values
  ('f3000000-0000-4000-8000-000000000001', 'item-own-bank-ana', 'v1.test');

create function pg_temp.txn(p_id text, p_cents int, p_detail text, p_description text, p_merchant text default null)
returns void language sql as $$
  insert into plaid.transactions (student_id, item_id, transaction_id, account_id, posted_on, amount_cents, pending,
    category, category_detailed, merchant_name, description)
  values ('f3000000-0000-4000-8000-000000000001', 'item-own-bank-ana', p_id, 'chk', date_trunc('month', current_date)::date,
          p_cents, false, split_part(p_detail, '_', 1) || case when p_detail like 'TRANSFER_IN%' then '_IN' else '' end,
          p_detail, p_merchant, p_description);
$$;

create function pg_temp.income(p_id text) returns boolean language sql as $$
  select plaid.is_income(t) from plaid.transactions t where t.transaction_id = p_id;
$$;

-- The student's own banks: never income.
select pg_temp.txn('ally', -50000, 'TRANSFER_IN_ACCOUNT_TRANSFER', 'ONLINE TRANSFER FROM ALLY BANK SAVINGS CONF#123');
select pg_temp.txn('chase-alone', -20000, 'TRANSFER_IN_ACCOUNT_TRANSFER', 'XFER FROM CHASE');
select pg_temp.txn('ally-sav', -15000, 'TRANSFER_IN_OTHER_TRANSFER_IN', 'FROM ALLY SAV 1234');
select pg_temp.txn('schwab', -30000, 'TRANSFER_IN_OTHER_TRANSFER_IN', 'XFER FROM SCHWAB');
select pg_temp.txn('wealthfront', -40000, 'TRANSFER_IN_OTHER_TRANSFER_IN', 'Transfer from Wealthfront Cash');
select pg_temp.txn('merchant-bank', -12000, 'TRANSFER_IN_OTHER_TRANSFER_IN', null, 'Capital One');
-- People whose names look like banks: still family money.
select pg_temp.txn('chase-miller', -25000, 'TRANSFER_IN_ACCOUNT_TRANSFER', 'ZELLE FROM CHASE MILLER');
select pg_temp.txn('david-schwab', -25000, 'TRANSFER_IN_OTHER_TRANSFER_IN', 'ZELLE FROM DAVID SCHWAB');
select pg_temp.txn('marcus', -25000, 'TRANSFER_IN_OTHER_TRANSFER_IN', 'ONLINE TRANSFER FROM MARCUS JOHNSON');
select pg_temp.txn('mom', -25000, 'TRANSFER_IN_OTHER_TRANSFER_IN', 'Zelle payment from MOM SMITH ref 88');
-- A deposit keeps counting: its merchant can be the student's own bank (a check at the branch).
select pg_temp.txn('check', -8000, 'TRANSFER_IN_DEPOSIT', 'MOBILE DEPOSIT', 'Chase');
-- Pay is pay.
select pg_temp.txn('pay', -60000, 'INCOME_WAGES', 'DIRECT DEP CAMPUS CAFE PAYROLL');

select is(pg_temp.income('ally'), false, 'a transfer from the student''s Ally savings is not income');
select is(pg_temp.income('chase-alone'), false, '"XFER FROM CHASE" names a bank, not a person');
select is(pg_temp.income('ally-sav'), false, '"FROM ALLY SAV 1234" names a bank');
select is(pg_temp.income('schwab'), false, '"XFER FROM SCHWAB" names a bank');
select is(pg_temp.income('wealthfront'), false, 'Wealthfront is a bank');
select is(pg_temp.income('merchant-bank'), false, 'a transfer whose merchant is a bank is not income');
select is(pg_temp.income('chase-miller'), true, 'Chase Miller is a person: family money stays income');
select is(pg_temp.income('david-schwab'), true, 'David Schwab is a person');
select is(pg_temp.income('marcus'), true, 'Marcus Johnson is a person');
select is(pg_temp.income('mom'), true, 'a parent''s Zelle stays income, reference number and all');
select is(pg_temp.income('check'), true, 'a deposit at the student''s own bank still counts');
select is(pg_temp.income('pay'), true, 'pay is income');
select is(plaid.transfer_sender('ONLINE TRANSFER FROM ALLY BANK SAVINGS CONF#123'), 'ALLY BANK SAVINGS', 'the sender drops the confirmation number');
select is(plaid.transfer_sender(null), null, 'no description, no sender');

select * from finish();
rollback;
