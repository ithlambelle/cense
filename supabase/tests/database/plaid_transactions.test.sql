-- Created with Claude Code (2026-11-07, Item binding added 2026-11-13). The
-- rules for Plaid transactions in the database (US-14,
-- 20261106210000_plaid_transactions.sql and
-- 20261113000000_plaid_transactions_item_binding.sql): who can touch
-- plaid.transactions and its functions, that rows of any age are kept, what counts as
-- spending, the cap of 100,000 rows per student (20261203120000), that a sync only lands on the
-- Item and cursor it was read from, and what deletes the rows.
-- Run with `npx supabase test db` on the local stack (CI does this in the e2e
-- job). One transaction, rolled back at the end.
--
-- A student is acted as with `set local role authenticated` and their id in
-- request.jwt.claims, as the Data API does. "Today" is current_date, which is
-- fixed for the whole transaction.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(68);

-- ana and ben have a linked bank, cap fills up to the limit, nobank has none,
-- and relink disconnects and links a new bank while a sync is in flight.
insert into auth.users (id, email) values
  ('d0000000-0000-4000-8000-000000000001', 'txn-ana@example.com'),
  ('d0000000-0000-4000-8000-000000000002', 'txn-ben@example.com'),
  ('d0000000-0000-4000-8000-000000000003', 'txn-cap@example.com'),
  ('d0000000-0000-4000-8000-000000000004', 'txn-nobank@example.com'),
  ('d0000000-0000-4000-8000-000000000005', 'txn-relink@example.com');
insert into plaid.items (student_id, item_id, token_ciphertext) values
  ('d0000000-0000-4000-8000-000000000001', 'item-ana', 'v1.test'),
  ('d0000000-0000-4000-8000-000000000002', 'item-ben', 'v1.test'),
  ('d0000000-0000-4000-8000-000000000003', 'item-cap', 'v1.test'),
  ('d0000000-0000-4000-8000-000000000005', 'item-old', 'v1.test');
insert into public.bank_links (student_id) values
  ('d0000000-0000-4000-8000-000000000001'),
  ('d0000000-0000-4000-8000-000000000002'),
  ('d0000000-0000-4000-8000-000000000003'),
  ('d0000000-0000-4000-8000-000000000005');

-- One row as the app sends it, posted p_days_ago days before today.
-- Only the server saves a sync (20261204120000_bank_data_hardening.sql): it
-- runs apply_plaid_transactions_sync_as() with the service role for the
-- student in the session. pg_temp.save does the same for the student whose
-- claims are set, then goes back to acting as that student.
create function pg_temp.save(p_item text, p_start text, p_added jsonb, p_modified jsonb, p_removed jsonb, p_cursor text)
returns boolean language plpgsql as $$
declare v_saved boolean;
begin
  set local role service_role;
  v_saved := public.apply_plaid_transactions_sync_as(auth.uid(), p_item, p_start, p_added, p_modified, p_removed, p_cursor);
  set local role authenticated;
  return v_saved;
end
$$;

create function pg_temp.txn(p_id text, p_days_ago int, p_cents bigint, p_category text default 'FOOD_AND_DRINK', p_pending boolean default false)
returns jsonb
language sql
as $$
  select jsonb_build_object('transaction_id', p_id, 'account_id', 'acc-1', 'posted_on', current_date - p_days_ago,
    'amount_cents', p_cents, 'pending', p_pending, 'category', p_category, 'category_detailed', null,
    'merchant_name', 'Chipotle');
$$;

-- What students and anon can reach: nothing in the plaid schema.
select ok(not has_schema_privilege('authenticated', 'plaid', 'usage'), 'students cannot use the plaid schema');
select ok(not has_schema_privilege('anon', 'plaid', 'usage'), 'anon cannot use the plaid schema');
select ok(not has_table_privilege('authenticated', 'plaid.transactions', 'select, insert, update, delete'),
  'students have no privilege on plaid.transactions');
select ok(not has_table_privilege('anon', 'plaid.transactions', 'select, insert, update, delete'),
  'anon has no privilege on plaid.transactions');
select ok((select relrowsecurity from pg_class where oid = 'plaid.transactions'::regclass),
  'row level security is on for plaid.transactions');
select is(
  (select array_agg(column_name::text order by column_name::text) from information_schema.columns
   where table_schema = 'plaid' and table_name = 'transactions'),
  array['account_id', 'amount_cents', 'category', 'category_detailed', 'counterparty_name', 'description',
    'item_id', 'location_city', 'location_state', 'merchant_name', 'payment_app', 'pending', 'posted_on', 'student_id',
    'transaction_id'],
  -- The bank's description and the payment app were added on purpose (Ben,
  -- Nov 15, 20261116000000): they tell a parent's Zelle from a cash-out. The
  -- other party's name and the city and state too (Nov 18, 20261119000000).
  -- item_id: which of the student's banks a row came from (Dec 4, 20261204150000).
  'only the kept fields exist: no street address, coordinates, counterparty list or payment details');

select ok(not has_function_privilege('anon', 'public.plaid_transactions_cursor(text)', 'execute'), 'anon cannot read a cursor');
select ok(not has_function_privilege('anon', 'public.apply_plaid_transactions_sync(text, text, jsonb, jsonb, jsonb, text)', 'execute'),
  'anon cannot save a sync');
select ok(not has_function_privilege('anon', 'public.spending_by_category(integer)', 'execute'), 'anon cannot read spending');
select ok(not has_function_privilege('anon', 'public.income_by_month(integer)', 'execute'), 'anon cannot read income');
-- Only the server saves transactions (20261204120000): no student can write
-- rows into their own history with the public key.
select ok(not has_function_privilege('authenticated', 'public.apply_plaid_transactions_sync(text, text, jsonb, jsonb, jsonb, text)', 'execute'),
  'a signed-in student cannot call the old save');
select ok(not has_function_privilege('authenticated', 'public.apply_plaid_transactions_sync_as(uuid, text, text, jsonb, jsonb, jsonb, text)', 'execute'),
  'a signed-in student cannot call the server save');
select ok(not has_function_privilege('anon', 'public.apply_plaid_transactions_sync_as(uuid, text, text, jsonb, jsonb, jsonb, text)', 'execute'),
  'anon cannot call the server save');
select ok(has_function_privilege('service_role', 'public.apply_plaid_transactions_sync_as(uuid, text, text, jsonb, jsonb, jsonb, text)', 'execute'),
  'the server can save');
-- Long digit runs keep only their last 4 (account and reference numbers).
select is(plaid.mask_digit_runs('ACH DEBIT 004417839921'), 'ACH DEBIT ****9921', 'a 12-digit number keeps only its last 4');
select is(plaid.mask_digit_runs('STORE 02134 ZIP 12345'), 'STORE 02134 ZIP 12345', 'runs of 5 or fewer digits are kept');
select is(plaid.mask_digit_runs(plaid.mask_digit_runs('REF 123456')), 'REF ****3456', 'masking twice changes nothing');
-- Rows stay while the bank is linked (20261119000000): no delete by age.
select ok(to_regprocedure('public.purge_old_plaid_transactions()') is null, 'there is no daily purge by age');

-- anon, as the Data API runs it
set local role anon;
select throws_ok($$select public.apply_plaid_transactions_sync('item-ana', null, '[]', '[]', '[]', 'c0')$$, '42501', null,
  'anon is refused when saving a sync');
select throws_ok($$select * from public.spending_by_category(3)$$, '42501', null, 'anon is refused when reading spending');
reset role;

-- ana saves a sync
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "d0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is(public.plaid_transactions_cursor('item-ana'), null, 'no cursor before the first sync');
select is(pg_temp.save('item-ana', null,
  jsonb_build_array(
    pg_temp.txn('ana-food', 5, 1200),
    pg_temp.txn('ana-pending', 3, 800, 'FOOD_AND_DRINK', true),
    pg_temp.txn('ana-transfer', 4, 5000, 'TRANSFER_OUT'),
    pg_temp.txn('ana-loan', 6, 3000, 'LOAN_PAYMENTS'),
    pg_temp.txn('ana-pay', 2, -48000, 'INCOME'),
    pg_temp.txn('ana-edge', 730, 777),
    pg_temp.txn('ana-old', 1100, 999)),
  '[]', '[]', 'c1'), true, 'a student saves their own sync');
select is(public.plaid_transactions_cursor('item-ana'), 'c1', 'and the cursor moves with it');
select is(public.plaid_transactions_cursor('item-other'), null, 'a cursor is read only for the caller''s own Item');
select throws_ok($$select count(*) from plaid.transactions$$, '42501', null, 'a student cannot read plaid.transactions');
select throws_ok($$insert into plaid.transactions (student_id, transaction_id, posted_on, amount_cents)
  values ('d0000000-0000-4000-8000-000000000001', 'x', current_date, 1)$$, '42501', null, 'a student cannot insert a transaction');
select throws_ok($$update plaid.transactions set amount_cents = 0$$, '42501', null, 'a student cannot update a transaction');
select throws_ok($$delete from plaid.transactions$$, '42501', null, 'a student cannot delete a transaction');
select is((select sum(spent_cents)::bigint from public.spending_by_category(3)), 1200::bigint,
  'spending leaves out pending items, transfers and loan payments');
select is((select sum(income_cents)::bigint from public.income_by_month(3)), 48000::bigint, 'income counts money marked INCOME');
select is(pg_temp.save('item-ana', 'c1',
  jsonb_build_array(pg_temp.txn('ana-trip', 10, 2500)
    || '{"counterparty_name": "Blue Bottle Coffee", "location_city": "Brooklyn", "location_state": "NY"}'),
  '[]', '[]', 'c1-trip'), true, 'a sync saves the other party and the city and state');
-- back to c1, which the cursor checks below expect
select is(pg_temp.save('item-ana', 'c1-trip', '[]', jsonb_build_array(pg_temp.txn('ana-trip', 10, 2600)), '[]', 'c1'), true,
  'a later sync without them still runs');
reset role;
select is((select counterparty_name || ' / ' || location_city || ', ' || location_state || ' / ' || amount_cents
           from plaid.transactions where transaction_id = 'ana-trip'),
  'Blue Bottle Coffee / Brooklyn, NY / 2600', 'and never wipes them, while updating the rest');

select is((select count(*)::int from plaid.transactions where transaction_id = 'ana-old'), 1,
  'a transaction 3 years old is stored, since rows stay while the bank is linked');
select is((select count(*)::int from plaid.transactions where transaction_id = 'ana-edge'), 1,
  'and so is one 2 years old');
select is((select merchant_name || ' / ' || account_id from plaid.transactions where transaction_id = 'ana-food'),
  'Chipotle / acc-1', 'the merchant name and account id are kept for bill detection and card spending');

-- ben cannot see or change ana's rows
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "d0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is(public.plaid_transactions_cursor('item-ana'), null, 'a student reads only their own cursor');
select is(pg_temp.save('item-ben', '', jsonb_build_array(pg_temp.txn('ben-food', 1, 1000)), '[]', '[]', 'b1'), true,
  'another student saves their own first sync, an empty starting cursor counting as none');
select is((select sum(spent_cents)::bigint from public.spending_by_category(3)), 1000::bigint,
  'a student''s totals hold only their own transactions');
select is(pg_temp.save('item-ben', 'b1', '[]', jsonb_build_array(pg_temp.txn('ana-food', 5, 1)), '["ana-pay"]', 'b2'), true,
  'a sync naming another student''s ids still runs');
reset role;
select is((select amount_cents from plaid.transactions
           where student_id = 'd0000000-0000-4000-8000-000000000001' and transaction_id = 'ana-food'), 1200::bigint,
  'but it never changes their row');
select is((select count(*)::int from plaid.transactions
           where student_id = 'd0000000-0000-4000-8000-000000000001' and transaction_id = 'ana-pay'), 1,
  'or removes it');

-- a student with no linked bank, and a session with no student
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "d0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is(pg_temp.save('item-none', null, jsonb_build_array(pg_temp.txn('x', 1, 1)), '[]', '[]', 'n1'), false,
  'with no linked bank nothing is saved');
set local "request.jwt.claims" to '{"role": "authenticated"}';
select throws_ok($$select pg_temp.save('item-none', null, '[]', '[]', '[]', 'n1')$$, '28000', null,
  'a session with no student is refused');
reset role;

-- the cap: 100,000 rows per student, an abuse guard far past any real student
insert into plaid.transactions (student_id, item_id, transaction_id, account_id, posted_on, amount_cents)
select 'd0000000-0000-4000-8000-000000000003', 'item-cap', 'cap-' || g, 'acc-1', current_date - 1, 100
from generate_series(1, 99999) g;
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "d0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is(pg_temp.save('item-cap', null, jsonb_build_array(pg_temp.txn('cap-100000', 1, 100)), '[]', '[]', 'k1'), true,
  'a sync that reaches exactly 100,000 rows is saved');
select is(pg_temp.save('item-cap', 'k1',
  jsonb_build_array(pg_temp.txn('cap-1', 1, 100), pg_temp.txn('cap-2', 1, 100)),
  jsonb_build_array(pg_temp.txn('cap-3', 1, 250)), '[]', 'k2'), true,
  'sending rows already kept again at the cap still works');
select throws_ok($$select pg_temp.save('item-cap', 'k2', jsonb_build_array(pg_temp.txn('cap-100001', 1, 100)), '[]', '[]', 'k3')$$,
  '54000', null, 'one row past 100,000 is refused');
select is(public.plaid_transactions_cursor('item-cap'), 'k2', 'and the refused sync saves nothing, not even its cursor');
select is(pg_temp.save('item-cap', 'k2', jsonb_build_array(pg_temp.txn('cap-100001', 1, 100)), '[]', '["cap-4"]', 'k4'), true,
  'a sync that removes as many as it adds still fits');
reset role;

-- a sync only lands on the Item and cursor it was read from (review, Nov 12)
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "d0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is(pg_temp.save('item-ana', 'c0', jsonb_build_array(pg_temp.txn('ana-late', 1, 500)), '[]', '[]', 'c9'), false,
  'a batch read from an outdated cursor is refused');
select is(public.plaid_transactions_cursor('item-ana'), 'c1', 'and the saved cursor stays where it was');
select is(pg_temp.save('item-other', 'c1', jsonb_build_array(pg_temp.txn('ana-late', 1, 500)), '[]', '[]', 'c9'), false,
  'a batch for an Item that is not the caller''s linked one is refused');
reset role;
select is((select count(*)::int from plaid.transactions where transaction_id = 'ana-late'), 0,
  'and neither refused batch saved a row');

-- relink: a sync read for item-old answers after the student disconnected
-- and linked item-new
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "d0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is(public.plaid_transactions_cursor('item-old'), null, 'the old Item has no cursor yet');
select is(public.delete_bank_link(), true, 'the student disconnects while the sync is in flight');
-- the server saves a link (save_bank_link_as, 20261204150000), and only a
-- value shaped like a sealed token (20261117110000_security_quotas.sql), so
-- this one is long enough to pass.
set local role service_role;
select lives_ok($$select public.save_bank_link_as('d0000000-0000-4000-8000-000000000005', 'item-new', 'v1.' || repeat('A', 40), 'First Platypus Bank', null)$$, 'and links a new bank');
set local role authenticated;
select is(pg_temp.save('item-old', null, jsonb_build_array(pg_temp.txn('old-row', 1, 700)), '[]', '[]', 'old-c1'), false,
  'the old Item''s batch is refused on the new link');
select is(public.plaid_transactions_cursor('item-new'), null, 'the new link keeps no cursor from the old Item');
select is((select coalesce(sum(spent_cents), 0)::bigint from public.spending_by_category(3)), 0::bigint,
  'and no old row counts in the new link''s totals');

-- two refreshes for item-new read the same cursor; the newer one saves first
select is(pg_temp.save('item-new', null, jsonb_build_array(pg_temp.txn('posted-1', 1, 900)), '[]', '["pending-1"]', 'C2'),
  true, 'the first batch to arrive is saved');
select is(pg_temp.save('item-new', null, jsonb_build_array(pg_temp.txn('pending-1', 1, 900, 'FOOD_AND_DRINK', true)), '[]', '[]', 'C1'),
  false, 'the second batch, read from the same cursor, is refused');
select is(public.plaid_transactions_cursor('item-new'), 'C2', 'so the cursor never goes back');
reset role;
select is((select count(*)::int from plaid.transactions
           where student_id = 'd0000000-0000-4000-8000-000000000005' and transaction_id = 'pending-1'), 0,
  'and the removed pending row does not come back');

-- a student calling the save directly with the public key is refused
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "d0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok($$select public.apply_plaid_transactions_sync('item-ana', null, '[]', '[]', '[]', 'c0')$$, '42501', null,
  'a signed-in student is refused when saving a sync themselves');
reset role;
select is((select count(*)::int from plaid.transactions
           where description ~ '[0-9]{6}' or merchant_name ~ '[0-9]{6}' or counterparty_name ~ '[0-9]{6}'), 0,
  'no saved row keeps a run of 6 or more digits');

-- what deletes the rows: disconnecting, and deleting the account
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "d0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is(public.delete_bank_link(), true, 'a student disconnects their bank');
reset role;
select is((select count(*)::int from plaid.transactions where student_id = 'd0000000-0000-4000-8000-000000000001'), 0,
  'disconnecting deletes every one of their transactions');
delete from auth.users where id = 'd0000000-0000-4000-8000-000000000002';
select is((select count(*)::int from plaid.transactions where student_id = 'd0000000-0000-4000-8000-000000000002'), 0,
  'deleting the account deletes every one of their transactions');

select * from finish();
rollback;
