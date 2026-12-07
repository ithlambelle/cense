-- Created with Claude Code (2026-12-07). The student's income answers
-- (20261207130000_income_answers.sql): a student reads only their own rows,
-- writes only through the two saves (their own rows, only with a linked
-- bank, only well-formed answers), and the answers go with the bank data.
-- One transaction, rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);

-- ana has two banks, ben one, nobank none.
insert into auth.users (id, email) values
  ('f5000000-0000-4000-8000-000000000001', 'income-ana@example.com'),
  ('f5000000-0000-4000-8000-000000000002', 'income-ben@example.com'),
  ('f5000000-0000-4000-8000-000000000003', 'income-nobank@example.com');
insert into plaid.items (student_id, item_id, token_ciphertext) values
  ('f5000000-0000-4000-8000-000000000001', 'item-income-ana-1', 'v1.test'),
  ('f5000000-0000-4000-8000-000000000001', 'item-income-ana-2', 'v1.test'),
  ('f5000000-0000-4000-8000-000000000002', 'item-income-ben', 'v1.test');
insert into public.bank_links (student_id) values
  ('f5000000-0000-4000-8000-000000000001'),
  ('f5000000-0000-4000-8000-000000000002');
insert into public.bank_items (student_id, item_id, institution_name) values
  ('f5000000-0000-4000-8000-000000000001', 'item-income-ana-1', 'Bank One'),
  ('f5000000-0000-4000-8000-000000000001', 'item-income-ana-2', 'Bank Two'),
  ('f5000000-0000-4000-8000-000000000002', 'item-income-ben', 'Bank Three');

create function pg_temp.as_student(p_student text) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_student, 'role', 'authenticated')::text, true);
end
$$;
create function pg_temp.key(p_seed text) returns text language sql as $$
  select encode(extensions.digest(p_seed, 'sha256'), 'hex')
$$;

-- Who may do what.
select ok((select relrowsecurity from pg_class where oid = 'public.income_answers'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.paycheck_answers'::regclass), 'row level security is on for both');
select ok(not has_table_privilege('anon', 'public.income_answers', 'select, insert, update, delete')
  and not has_table_privilege('anon', 'public.paycheck_answers', 'select, insert, update, delete'), 'anon has no privilege on either table');
select ok(has_table_privilege('authenticated', 'public.income_answers', 'select')
  and not has_table_privilege('authenticated', 'public.income_answers', 'insert, update, delete')
  and has_table_privilege('authenticated', 'public.paycheck_answers', 'select')
  and not has_table_privilege('authenticated', 'public.paycheck_answers', 'insert, update, delete'), 'students read the tables and write only through the saves');
select ok(not has_function_privilege('anon', 'public.save_least_income(bigint)', 'execute')
  and not has_function_privilege('anon', 'public.save_paycheck_answer(text,text)', 'execute')
  and has_function_privilege('authenticated', 'public.save_least_income(bigint)', 'execute')
  and has_function_privilege('authenticated', 'public.save_paycheck_answer(text,text)', 'execute'), 'signed-in students may save, anon may not');
select is((select array_agg(distinct array_to_string(proconfig, ',')) from pg_proc
  where oid in ('public.save_least_income(bigint)'::regprocedure, 'public.save_paycheck_answer(text,text)'::regprocedure, 'public.forget_paycheck_answers()'::regprocedure)),
  array['search_path=""'], 'every function has an empty search path');

-- ana saves her answers, and saves them again.
select pg_temp.as_student('f5000000-0000-4000-8000-000000000001');
select ok(public.save_least_income(98000), 'ana saves the least she makes');
select ok(public.save_least_income(50000), 'and lowers it');
select is((select least_monthly_cents from public.income_answers), 50000::bigint, 'the second save replaced the first');
select ok(public.save_paycheck_answer(pg_temp.key('campus cafe'), 'yes'), 'ana says yes to one payer');
select ok(public.save_paycheck_answer(pg_temp.key('doordash'), 'no'), 'and no to another');
select ok(public.save_paycheck_answer(pg_temp.key('new job'), 'biweekly'), 'and says how often a new job pays');
select is((select count(*)::int from public.paycheck_answers), 3, 'three answers saved');
select throws_ok($$select public.save_least_income(-1)$$, '22023', null, 'a negative amount is refused');
select throws_ok($$select public.save_least_income(10000001)$$, '22023', null, 'over $100,000 is refused');
select throws_ok($$select public.save_paycheck_answer('Campus Cafe', 'yes')$$, '22023', null, 'a payer name in place of a key is refused');
select throws_ok($$select public.save_paycheck_answer(pg_temp.key('x'), 'maybe')$$, '22023', null, 'an answer not listed is refused');
reset role;

-- ben sees only his own; a student with no bank saves nothing.
select pg_temp.as_student('f5000000-0000-4000-8000-000000000002');
select ok(public.save_paycheck_answer(pg_temp.key('ben job'), 'monthly'), 'ben saves his own answer');
select is((select count(*)::int from public.paycheck_answers) + (select count(*)::int from public.income_answers), 1, 'ben sees only his own row');
select throws_ok($$insert into public.income_answers (student_id, least_monthly_cents) values ('f5000000-0000-4000-8000-000000000002', 1)$$, '42501', null, 'a student cannot write a table directly');
reset role;
select pg_temp.as_student('f5000000-0000-4000-8000-000000000003');
select is(public.save_least_income(1000), false, 'nothing is saved for a student with no linked bank');
select is(public.save_paycheck_answer(pg_temp.key('x'), 'yes'), false, 'no paycheck answer either');
reset role;

-- The bank data: one bank disconnected clears the paycheck answers (payer
-- keys come from accounts) and keeps the least she makes; the last bank
-- takes both.
delete from public.bank_items where item_id = 'item-income-ana-1';
select is((select count(*)::int from public.paycheck_answers where student_id = 'f5000000-0000-4000-8000-000000000001'), 0, 'one of ana''s banks disconnected: her paycheck answers are cleared');
select is((select least_monthly_cents from public.income_answers where student_id = 'f5000000-0000-4000-8000-000000000001'), 50000::bigint, 'the least she makes is her own answer and stays');
delete from public.bank_links where student_id = 'f5000000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.income_answers where student_id = 'f5000000-0000-4000-8000-000000000001'), 0, 'her last bank disconnected: her answer is gone');

select * from finish();
rollback;
