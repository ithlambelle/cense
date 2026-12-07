-- Created with Claude Code (2026-12-07). Bills every 3, 6 or 12 months, saved
-- by the server after a sync (20261207120000_long_cycle_bills.sql): a student
-- reads only their own row and writes none; only the service role saves, and
-- only well-formed bills for a student with a linked bank; the row goes with
-- the bank data. And the keyset read of recent transactions (Dec 8). One
-- transaction, rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);

-- ana has two banks, ben one, nobank none.
insert into auth.users (id, email) values
  ('f4000000-0000-4000-8000-000000000001', 'long-ana@example.com'),
  ('f4000000-0000-4000-8000-000000000002', 'long-ben@example.com'),
  ('f4000000-0000-4000-8000-000000000003', 'long-nobank@example.com');
insert into plaid.items (student_id, item_id, token_ciphertext) values
  ('f4000000-0000-4000-8000-000000000001', 'item-long-ana-1', 'v1.test'),
  ('f4000000-0000-4000-8000-000000000001', 'item-long-ana-2', 'v1.test'),
  ('f4000000-0000-4000-8000-000000000002', 'item-long-ben', 'v1.test');
insert into public.bank_links (student_id) values
  ('f4000000-0000-4000-8000-000000000001'),
  ('f4000000-0000-4000-8000-000000000002');
insert into public.bank_items (student_id, item_id, institution_name) values
  ('f4000000-0000-4000-8000-000000000001', 'item-long-ana-1', 'Bank One'),
  ('f4000000-0000-4000-8000-000000000001', 'item-long-ana-2', 'Bank Two'),
  ('f4000000-0000-4000-8000-000000000002', 'item-long-ben', 'Bank Three');

create function pg_temp.as_student(p_student text) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_student, 'role', 'authenticated')::text, true);
end
$$;
-- The server's save (service role), as web/src/lib/plaid/long-bills.ts calls it.
create function pg_temp.save(p_student uuid, p_bills jsonb) returns boolean language plpgsql as $$
declare v_saved boolean;
begin
  set local role service_role;
  v_saved := public.save_long_cycle_bills(p_student, p_bills);
  reset role;
  return v_saved;
end
$$;
create function pg_temp.geico(p_name text default 'Geico') returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('key', 'annual:geico', 'name', p_name, 'amountCents', 60000, 'cadence', 'annual',
    'nextDue', '2027-01-13', 'lastSeen', '2026-01-14', 'since', '2026-12-07', 'categoryDetailed', 'GENERAL_SERVICES_INSURANCE'))
$$;

-- Who may do what.
select ok((select relrowsecurity from pg_class where oid = 'public.long_cycle_bills'::regclass), 'row level security is on');
select ok(not has_table_privilege('anon', 'public.long_cycle_bills', 'select, insert, update, delete'), 'anon has no privilege on the table');
select ok(has_table_privilege('authenticated', 'public.long_cycle_bills', 'select')
  and not has_table_privilege('authenticated', 'public.long_cycle_bills', 'insert, update, delete'), 'students may only read it');
select ok(not has_function_privilege('anon', 'public.save_long_cycle_bills(uuid,jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.save_long_cycle_bills(uuid,jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.save_long_cycle_bills(uuid,jsonb)', 'execute'), 'only the server saves');
select is((select proconfig from pg_proc where oid = 'public.save_long_cycle_bills(uuid,jsonb)'::regprocedure), array['search_path=""'], 'the save has an empty search path');

-- The server saves; a second save replaces the first.
select ok(pg_temp.save('f4000000-0000-4000-8000-000000000001', pg_temp.geico()), 'the server saves ana''s bills');
select ok(pg_temp.save('f4000000-0000-4000-8000-000000000001', pg_temp.geico('GEICO')), 'and saves them again');
select is((select bills -> 0 ->> 'name' from public.long_cycle_bills where student_id = 'f4000000-0000-4000-8000-000000000001'), 'GEICO', 'the second save replaced the first');
select ok(pg_temp.save('f4000000-0000-4000-8000-000000000002', '[]'::jsonb), 'no bills is a save too, so the server waits a day before looking again');
select is(pg_temp.save('f4000000-0000-4000-8000-000000000003', pg_temp.geico()), false, 'nothing is saved for a student with no linked bank');
select throws_ok($$select pg_temp.save('f4000000-0000-4000-8000-000000000001', '[{"name": "Geico"}]'::jsonb)$$, '22023', null, 'a bill with no amount, cadence or dates is refused');
select throws_ok($$select pg_temp.save('f4000000-0000-4000-8000-000000000001', '{"bills": []}'::jsonb)$$, '22023', null, 'bills must be an array');
select throws_ok($$select pg_temp.save('f4000000-0000-4000-8000-000000000001',
  (select jsonb_agg(b) from generate_series(1, 21), lateral (select pg_temp.geico() -> 0 as b) x))$$, '22023', null, 'more than 20 bills is refused');

-- A student reads only their own row, and writes none.
select pg_temp.as_student('f4000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.long_cycle_bills), 1, 'ben sees one row: his own');
select throws_ok($$insert into public.long_cycle_bills (student_id) values ('f4000000-0000-4000-8000-000000000002')$$, '42501', null, 'a student cannot write a row');
select throws_ok($$select public.save_long_cycle_bills('f4000000-0000-4000-8000-000000000002', '[]'::jsonb)$$, '42501', null, 'nor call the save');
reset role;

-- my_recent_transactions_page (Dec 8): own rows, newest first with ties by
-- id, 1,000 a call, each page after the last row of the one before.
insert into plaid.transactions (student_id, item_id, transaction_id, account_id, posted_on, amount_cents, pending, category, category_detailed, merchant_name, description) values
  ('f4000000-0000-4000-8000-000000000001', 'item-long-ana-1', 'a-3', 'acc', current_date - 1, 500, false, 'FOOD_AND_DRINK', null, 'Cafe', null),
  ('f4000000-0000-4000-8000-000000000001', 'item-long-ana-1', 'a-1', 'acc', current_date - 1, 600, false, 'FOOD_AND_DRINK', null, 'Cafe', null),
  ('f4000000-0000-4000-8000-000000000001', 'item-long-ana-1', 'a-2', 'acc', current_date - 400, 60000, false, 'GENERAL_SERVICES', 'GENERAL_SERVICES_INSURANCE', 'Geico', null),
  ('f4000000-0000-4000-8000-000000000001', 'item-long-ana-1', 'a-old', 'acc', current_date - 800, 60000, false, 'GENERAL_SERVICES', 'GENERAL_SERVICES_INSURANCE', 'Geico', null),
  ('f4000000-0000-4000-8000-000000000002', 'item-long-ben', 'b-1', 'acc', current_date - 1, 700, false, 'FOOD_AND_DRINK', null, 'Cafe', null);
select ok(not has_function_privilege('anon', 'public.my_recent_transactions_page(integer,date,text)', 'execute')
  and has_function_privilege('authenticated', 'public.my_recent_transactions_page(integer,date,text)', 'execute'), 'students may read their pages, anon may not');
select is((select proconfig from pg_proc where oid = 'public.my_recent_transactions_page(integer,date,text)'::regprocedure), array['search_path=""'], 'the read has an empty search path');
select pg_temp.as_student('f4000000-0000-4000-8000-000000000001');
select is((select array_agg(transaction_id) from public.my_recent_transactions_page(730)), array['a-1', 'a-3', 'a-2'],
  'the first page: newest first, ties by id, own rows inside 2 years only');
select is((select array_agg(transaction_id) from public.my_recent_transactions_page(730, current_date - 1, 'a-1')), array['a-3', 'a-2'],
  'the next page starts after the last row read, on the same day too');
select is((select array_agg(transaction_id) from public.my_recent_transactions_page(730, current_date - 400, 'a-2')), null::text[],
  'after the last row: nothing');
select is((select count(*)::int from public.my_recent_transactions_page(null)), 0, 'no window, no rows');
reset role;

-- It goes with the bank data: one bank disconnected clears the row (its
-- transactions are gone); the last bank takes it with bank_links.
delete from public.bank_items where item_id = 'item-long-ana-1';
select is((select count(*)::int from public.long_cycle_bills where student_id = 'f4000000-0000-4000-8000-000000000001'), 0, 'one of ana''s banks disconnected: her bills are cleared');
delete from public.bank_links where student_id = 'f4000000-0000-4000-8000-000000000002';
select is((select count(*)::int from public.long_cycle_bills where student_id = 'f4000000-0000-4000-8000-000000000002'), 0, 'ben''s last bank disconnected: his row is gone');

select * from finish();
rollback;
