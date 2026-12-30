-- Created with Claude Code (2026-12-23). What a student says is not really
-- spending (20261223120000_transaction_corrections.sql): who can read, save
-- and undo it, that a payback never counts on either side, that partial and
-- shared paybacks add up, and that moves between savings buckets are neither
-- spending nor income. All data is made up.
-- Run with `npx supabase test db` on the local stack (CI does this in the e2e
-- job). One transaction, rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(55);

insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-000000000001', 'fix-ana@example.com'),
  ('f0000000-0000-4000-8000-000000000002', 'fix-ben@example.com');
insert into plaid.items (student_id, item_id, token_ciphertext) values
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'v1.test'),
  ('f0000000-0000-4000-8000-000000000002', 'item-fix-ben', 'v1.test');

create function pg_temp.last_month(p_day int default 10) returns date language sql as $$
  select (date_trunc('month', current_date) - interval '1 month')::date + (p_day - 1);
$$;

insert into plaid.transactions (student_id, item_id, transaction_id, account_id, posted_on, amount_cents, pending, category, category_detailed, merchant_name, description) values
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'pay', 'chk', pg_temp.last_month(3), -80000, false, 'INCOME', 'INCOME_WAGES', 'Campus Cafe', 'CAMPUS CAFE PAYROLL'),
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'dinner', 'chk', pg_temp.last_month(10), 12000, false, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_RESTAURANT', 'Lucia', 'LUCIA'),
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'coffee', 'chk', pg_temp.last_month(11), 500, false, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_COFFEE', 'Tatte', 'TATTE'),
  -- two friends pay back by Zelle, which counts as income until she says so
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'maya', 'chk', pg_temp.last_month(12), -5000, false, 'TRANSFER_IN', 'TRANSFER_IN_TRANSFER_IN_FROM_APPS', null, 'ZELLE PAYMENT FROM MAYA PATEL'),
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'sam', 'chk', pg_temp.last_month(13), -9000, false, 'TRANSFER_IN', 'TRANSFER_IN_TRANSFER_IN_FROM_APPS', null, 'ZELLE PAYMENT FROM SAM LEE'),
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'pending', 'chk', pg_temp.last_month(14), 700, true, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_COFFEE', 'Tatte', 'TATTE'),
  -- moves between savings buckets, however Plaid labels them, and interest
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'b1', 'sav', pg_temp.last_month(15), 4000, false, 'TRANSFER_OUT', 'TRANSFER_OUT_WITHDRAWAL', null, 'Travel Withdrawal CASH_CATEGORY'),
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'b2', 'sav', pg_temp.last_month(15), 3000, false, 'GOVERNMENT_AND_NON_PROFIT', 'GOVERNMENT_AND_NON_PROFIT_DONATIONS', null, 'Giving Withdrawal CASH_CATEGORY'),
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'b3', 'sav', pg_temp.last_month(15), -7000, false, 'TRANSFER_IN', 'TRANSFER_IN_DEPOSIT', null, 'Emergency Deposit CASH_CATEGORY'),
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'interest', 'sav', pg_temp.last_month(28), -300, false, 'INCOME', 'INCOME_INTEREST_EARNED', null, 'Interest paid in CASH_CATEGORY'),
  ('f0000000-0000-4000-8000-000000000002', 'item-fix-ben', 'ben-1', 'chk', pg_temp.last_month(6), 7700, false, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES', 'Star Market', 'STAR MARKET');

create function pg_temp.fix(p_id text, p_cents bigint default null, p_by text[] default null, p_student uuid default 'f0000000-0000-4000-8000-000000000001') returns boolean language sql as $$
  select public.save_transaction_correction_as(p_student, p_id, p_cents, p_by);
$$;
create function pg_temp.undo(p_id text) returns boolean language sql as $$
  select public.delete_transaction_correction_as('f0000000-0000-4000-8000-000000000001', p_id);
$$;
create function pg_temp.income() returns bigint language sql as $$
  select coalesce(sum(income_cents), 0)::bigint from public.income_by_month(2) where month = pg_temp.last_month(1);
$$;
create function pg_temp.spending(p_detailed text) returns bigint language sql as $$
  select coalesce(sum(out_cents), 0)::bigint from public.spending_by_detailed_category(pg_temp.last_month(1)) where category_detailed = p_detailed;
$$;

-- Who can call and read.
select ok(not has_function_privilege('anon', 'public.save_transaction_correction_as(uuid,text,bigint,text[])', 'execute'), 'visitors cannot save');
select ok(not has_function_privilege('authenticated', 'public.save_transaction_correction_as(uuid,text,bigint,text[])', 'execute'), 'students cannot save directly');
select ok(has_function_privilege('service_role', 'public.save_transaction_correction_as(uuid,text,bigint,text[])', 'execute'), 'the server can save');
select ok(not has_function_privilege('anon', 'public.delete_transaction_correction_as(uuid,text)', 'execute'), 'visitors cannot undo');
select ok(not has_function_privilege('authenticated', 'public.delete_transaction_correction_as(uuid,text)', 'execute'), 'students cannot undo directly');
select ok(not has_function_privilege('authenticated', 'plaid.is_bucket_move(text)', 'execute'), 'the bucket rule is internal');
select ok(not has_table_privilege('anon', 'public.transaction_corrections', 'select'), 'visitors cannot read corrections');
select ok(not has_table_privilege('authenticated', 'public.transaction_corrections', 'insert, update, delete'), 'students cannot write corrections');

-- Bucket moves.
select ok(plaid.is_bucket_move('Travel Withdrawal CASH_CATEGORY'), 'a withdrawal from a bucket');
select ok(plaid.is_bucket_move('Emergency Fund deposit cash_category '), 'a deposit to a bucket, any case');
select ok(not plaid.is_bucket_move('Interest paid in CASH_CATEGORY'), 'interest is not a move');
select ok(not plaid.is_bucket_move('ATM WITHDRAWAL'), 'cash taken out is not a move');
select ok(not plaid.is_bucket_move(null), 'no description is not a move');

set local role authenticated;
set local request.jwt.claims = '{"sub": "f0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is((select count(*)::int from public.my_transactions(pg_temp.last_month(1)) where description ~ '(Withdrawal|Deposit) CASH_CATEGORY' and (in_spending or in_income)), 0, 'no bucket move is spending or income');
select is((select in_income from public.my_transactions(pg_temp.last_month(1)) where description = 'Interest paid in CASH_CATEGORY'), true, 'interest is still income');
reset role;

-- Before anything is corrected.
set local request.jwt.claims = '{"sub": "f0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is(pg_temp.income(), 94300::bigint, 'income counts both Zelle deposits at first');
select is(pg_temp.spending('FOOD_AND_DRINK_RESTAURANT'), 12000::bigint, 'the dinner counts in full at first');

-- One friend pays back part.
select is(pg_temp.fix('dinner', null, array['maya']), true, 'a payback saves');
select is(pg_temp.spending('FOOD_AND_DRINK_RESTAURANT'), 7000::bigint, 'the dinner counts less the payback');
select is(pg_temp.income(), 89300::bigint, 'and the payback is not income');

-- Saying it again replaces it: both friends, $140 for a $120 dinner.
select is(pg_temp.fix('dinner', null, array['sam', 'maya', 'sam']), true, 'saving again replaces it');
select is(pg_temp.spending('FOOD_AND_DRINK_RESTAURANT'), 0::bigint, 'paid back in full, the dinner does not count');
select is(pg_temp.income(), 82300::bigint, 'only what was more than the dinner stays income');
select is((select left_out_cents from public.transaction_corrections where transaction_id = 'dinner'), 12000::bigint, 'never more left out than the payment');
select is((select sum(left_out_cents)::bigint from public.transaction_corrections where for_transaction_id = 'dinner'), 12000::bigint, 'the deposits add up to what was left out');

-- A deposit pays back one payment only.
select throws_ok($$select pg_temp.fix('coffee', null, array['maya'])$$, '22023', null, 'a deposit already used is refused');
select is((select count(*)::int from public.transaction_corrections where transaction_id = 'coffee'), 0, 'and nothing is saved');

-- Undo frees both sides.
select is(pg_temp.undo('maya'), false, 'a deposit is not undone by itself');
select is(pg_temp.undo('dinner'), true, 'undo');
select is((select count(*)::int from public.transaction_corrections where student_id = 'f0000000-0000-4000-8000-000000000001'), 0, 'undo frees the deposits too');
select is(pg_temp.income() + pg_temp.spending('FOOD_AND_DRINK_RESTAURANT'), 106300::bigint, 'every total is back as it was');
select is(pg_temp.undo('dinner'), false, 'nothing left to undo');

-- An amount typed, and what is refused.
select is(pg_temp.fix('dinner', 2500), true, 'an amount saves');
select is(pg_temp.spending('FOOD_AND_DRINK_RESTAURANT'), 9500::bigint, 'and comes off the payment');
select throws_ok($$select pg_temp.fix('dinner', 12001)$$, '22023', null, 'more than the payment is refused');
select is(pg_temp.fix('dinner', 3000, array['maya']), true, 'an amount with deposits is the most they leave out');
select is((select left_out_cents from public.transaction_corrections where transaction_id = 'maya'), 3000::bigint, 'on both sides');
select pg_temp.fix('dinner', 2500);
select throws_ok($$select pg_temp.fix('dinner')$$, '22023', null, 'neither is refused');
select is(pg_temp.fix('ben-1', 100), false, 'another student''s payment is not found');
select is(pg_temp.fix('pending', 100), false, 'a pending payment is not found');
select is(pg_temp.fix('maya', 100), false, 'money in is not a payment');

-- Reading: only their own.
select pg_temp.fix('ben-1', 100, null, 'f0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select array_agg(transaction_id) from public.transaction_corrections), array['dinner'], 'a student reads only their own');
reset role;

-- The bank takes a deposit back, or changes it: the dinner counts again.
select pg_temp.fix('dinner', null, array['maya', 'sam']);
delete from plaid.transactions where transaction_id = 'sam';
select is((select left_out_cents from public.transaction_corrections where transaction_id = 'dinner'), 5000::bigint, 'a deposit removed: the dinner counts again for that much');
update plaid.transactions set amount_cents = -5500 where transaction_id = 'maya';
select is((select left_out_cents from public.transaction_corrections where transaction_id = 'dinner'), 5000::bigint, 'a deposit that grew still pays back what it did');
update plaid.transactions set amount_cents = -2000 where transaction_id = 'maya';
select is((select count(*)::int from public.transaction_corrections where student_id = 'f0000000-0000-4000-8000-000000000001'), 0, 'a deposit that shrank ends the answer');
select is(pg_temp.spending('FOOD_AND_DRINK_RESTAURANT'), 12000::bigint, 'and the dinner counts in full');
select pg_temp.fix('dinner', null, array['maya']);
delete from plaid.transactions where transaction_id = 'maya';
select is((select count(*)::int from public.transaction_corrections where transaction_id = 'dinner'), 0, 'the only deposit removed: nothing is left out');
select pg_temp.fix('coffee', 500);
update plaid.transactions set amount_cents = 400 where transaction_id = 'coffee';
select is((select count(*)::int from public.transaction_corrections where transaction_id = 'coffee'), 0, 'a payment now smaller than what was left out ends the answer');
update plaid.transactions set amount_cents = 500 where transaction_id = 'coffee';
select is(pg_temp.fix('coffee', 500), true, 'and can be answered again');
update plaid.transactions set amount_cents = -500 where transaction_id = 'coffee';
select is((select count(*)::int from public.transaction_corrections where transaction_id = 'coffee'), 0, 'a payment that turned into money in keeps no answer');
insert into plaid.transactions (student_id, item_id, transaction_id, account_id, posted_on, amount_cents, pending, category, category_detailed, description) values
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'maya', 'chk', pg_temp.last_month(12), -5000, false, 'TRANSFER_IN', 'TRANSFER_IN_TRANSFER_IN_FROM_APPS', 'ZELLE PAYMENT FROM MAYA PATEL');
select pg_temp.fix('dinner', null, array['maya']);
delete from plaid.transactions where transaction_id in ('dinner', 'maya');
select is((select count(*)::int from public.transaction_corrections where student_id = 'f0000000-0000-4000-8000-000000000001'), 0, 'both sides removed at once leave nothing');
insert into plaid.transactions (student_id, item_id, transaction_id, account_id, posted_on, amount_cents, pending, category, category_detailed, merchant_name) values
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'dinner', 'chk', pg_temp.last_month(10), 12000, false, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_RESTAURANT', 'Lucia');
insert into plaid.transactions (student_id, item_id, transaction_id, account_id, posted_on, amount_cents, pending, category, category_detailed, description) values
  ('f0000000-0000-4000-8000-000000000001', 'item-fix-ana', 'maya', 'chk', pg_temp.last_month(12), -5000, false, 'TRANSFER_IN', 'TRANSFER_IN_TRANSFER_IN_FROM_APPS', 'ZELLE PAYMENT FROM MAYA PATEL');

-- Students cannot call the triggers' functions.
select ok(not has_function_privilege('authenticated', 'plaid.payback_gone()', 'execute'), 'payback_gone is internal');
select ok(not has_function_privilege('authenticated', 'plaid.corrected_amount_changed()', 'execute'), 'corrected_amount_changed is internal');

-- The bank takes a payment back: its correction goes, and frees its deposits.
select pg_temp.fix('dinner', null, array['maya']);
delete from plaid.transactions where transaction_id = 'dinner';
select is((select count(*)::int from public.transaction_corrections where student_id = 'f0000000-0000-4000-8000-000000000001'), 0, 'a payment removed by the bank takes its correction and frees its deposits');
select is((select count(*)::int from public.transaction_corrections), 1, 'and nobody else''s');

select * from finish();
rollback;
