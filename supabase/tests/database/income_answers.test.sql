-- Created with Claude Code (2026-12-07). The student's income answers
-- (20261207130000_income_answers.sql): a student reads only their own rows
-- and writes none; only the server saves and undoes (service role, Dec 8),
-- only well-formed answers about the student's own banks, only with a
-- linked bank; and the answers go with the bank data: each paycheck answer
-- with its own bank (Dec 8). One transaction, rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(33);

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
insert into public.bank_items (id, student_id, item_id, institution_name) values
  ('b5000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000001', 'item-income-ana-1', 'Bank One'),
  ('b5000000-0000-4000-8000-000000000002', 'f5000000-0000-4000-8000-000000000001', 'item-income-ana-2', 'Bank Two'),
  ('b5000000-0000-4000-8000-000000000003', 'f5000000-0000-4000-8000-000000000002', 'item-income-ben', 'Bank Three');

create function pg_temp.as_student(p_student text) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_student, 'role', 'authenticated')::text, true);
end
$$;
create function pg_temp.key(p_seed text) returns text language sql as $$
  select encode(extensions.digest(p_seed, 'sha256'), 'hex')
$$;
-- The server's calls (service role), as web/src/lib/plaid/income-answers.ts makes them.
create function pg_temp.least(p_student uuid, p_cents bigint) returns boolean language plpgsql as $$
declare v boolean;
begin
  set local role service_role;
  v := public.save_least_income_as(p_student, p_cents);
  reset role;
  return v;
end
$$;
create function pg_temp.answer(p_student uuid, p_key text, p_answer text, p_bank uuid) returns boolean language plpgsql as $$
declare v boolean;
begin
  set local role service_role;
  v := public.save_paycheck_answer_as(p_student, p_key, p_answer, p_bank);
  reset role;
  return v;
end
$$;
create function pg_temp.undo(p_student uuid, p_key text) returns boolean language plpgsql as $$
declare v boolean;
begin
  set local role service_role;
  v := public.delete_paycheck_answer_as(p_student, p_key);
  reset role;
  return v;
end
$$;

-- Who may do what.
select ok((select relrowsecurity from pg_class where oid = 'public.income_answers'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.paycheck_answers'::regclass), 'row level security is on for both');
select ok(not has_table_privilege('anon', 'public.income_answers', 'select, insert, update, delete')
  and not has_table_privilege('anon', 'public.paycheck_answers', 'select, insert, update, delete'), 'anon has no privilege on either table');
select ok(has_table_privilege('authenticated', 'public.income_answers', 'select')
  and not has_table_privilege('authenticated', 'public.income_answers', 'insert, update, delete')
  and has_table_privilege('authenticated', 'public.paycheck_answers', 'select')
  and not has_table_privilege('authenticated', 'public.paycheck_answers', 'insert, update, delete'), 'students only read the tables');
-- Dec 8: a student calling a save directly would skip the API's checks (the
-- 3-month average cap, payer keys from the current reading).
select ok(not has_function_privilege('anon', 'public.save_least_income_as(uuid,bigint)', 'execute')
  and not has_function_privilege('authenticated', 'public.save_least_income_as(uuid,bigint)', 'execute')
  and not has_function_privilege('authenticated', 'public.save_paycheck_answer_as(uuid,text,text,uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.delete_paycheck_answer_as(uuid,text)', 'execute')
  and has_function_privilege('service_role', 'public.save_least_income_as(uuid,bigint)', 'execute')
  and has_function_privilege('service_role', 'public.save_paycheck_answer_as(uuid,text,text,uuid)', 'execute')
  and has_function_privilege('service_role', 'public.delete_paycheck_answer_as(uuid,text)', 'execute'), 'only the server saves and undoes');
select is((select array_agg(distinct array_to_string(proconfig, ',')) from pg_proc
  where oid in ('public.save_least_income_as(uuid,bigint)'::regprocedure, 'public.save_paycheck_answer_as(uuid,text,text,uuid)'::regprocedure, 'public.delete_paycheck_answer_as(uuid,text)'::regprocedure)),
  array['search_path=""'], 'every function has an empty search path');
select ok(to_regprocedure('public.save_least_income(bigint)') is null and to_regprocedure('public.save_paycheck_answer(text,text)') is null
  and to_regprocedure('public.save_paycheck_answer(text,text,uuid)') is null and to_regprocedure('public.delete_paycheck_answer(text)') is null
  and to_regprocedure('public.forget_paycheck_answers()') is null, 'no student-callable save and no clear-everything trigger function');

-- The server saves ana's answers, and saves them again.
select ok(pg_temp.least('f5000000-0000-4000-8000-000000000001', 98000), 'the least ana makes is saved');
select ok(pg_temp.least('f5000000-0000-4000-8000-000000000001', 50000), 'and lowered');
select is((select least_monthly_cents from public.income_answers where student_id = 'f5000000-0000-4000-8000-000000000001'), 50000::bigint, 'the second save replaced the first');
select ok(pg_temp.answer('f5000000-0000-4000-8000-000000000001', pg_temp.key('campus cafe'), 'yes', 'b5000000-0000-4000-8000-000000000001'), 'yes to a payer at Bank One');
select ok(pg_temp.answer('f5000000-0000-4000-8000-000000000001', pg_temp.key('doordash'), 'no', 'b5000000-0000-4000-8000-000000000001'), 'no to another at Bank One');
select ok(pg_temp.answer('f5000000-0000-4000-8000-000000000001', pg_temp.key('new job'), 'biweekly', 'b5000000-0000-4000-8000-000000000002'), 'how often a new job at Bank Two pays');
select ok(pg_temp.answer('f5000000-0000-4000-8000-000000000001', pg_temp.key('old account'), 'no', null), 'an answer whose bank could not be told is saved too');
select is((select count(*)::int from public.paycheck_answers where student_id = 'f5000000-0000-4000-8000-000000000001'), 4, 'four answers saved');
select throws_ok($$select pg_temp.least('f5000000-0000-4000-8000-000000000001', -1)$$, '22023', null, 'a negative amount is refused');
select throws_ok($$select pg_temp.least('f5000000-0000-4000-8000-000000000001', 10000001)$$, '22023', null, 'over $100,000 is refused');
select throws_ok($$select pg_temp.answer('f5000000-0000-4000-8000-000000000001', 'Campus Cafe', 'yes', null)$$, '22023', null, 'a payer name in place of a key is refused');
select throws_ok($$select pg_temp.answer('f5000000-0000-4000-8000-000000000001', pg_temp.key('x'), 'maybe', null)$$, '22023', null, 'an answer not listed is refused');
select throws_ok($$select pg_temp.answer('f5000000-0000-4000-8000-000000000001', pg_temp.key('x'), 'yes', 'b5000000-0000-4000-8000-000000000003')$$, '22023', null, 'another student''s bank is refused');
select throws_ok($$select pg_temp.answer(null, pg_temp.key('x'), 'yes', null)$$, '22023', null, 'a student is required');
-- Undo (Dec 8): the No about DoorDash is gone, so the payer may be asked again.
select ok(pg_temp.undo('f5000000-0000-4000-8000-000000000001', pg_temp.key('doordash')), 'ana''s No is undone');
select is(pg_temp.undo('f5000000-0000-4000-8000-000000000001', pg_temp.key('doordash')), false, 'undoing it again deletes nothing');
select is(pg_temp.undo('f5000000-0000-4000-8000-000000000002', pg_temp.key('campus cafe')), false, 'an undo for ben never touches ana''s answer');
select throws_ok($$select pg_temp.undo('f5000000-0000-4000-8000-000000000001', 'DoorDash')$$, '22023', null, 'a payer name in place of a key is refused');

-- A student reads only their own rows, and cannot call the saves; a student with no bank gets nothing saved.
select ok(pg_temp.answer('f5000000-0000-4000-8000-000000000002', pg_temp.key('ben job'), 'monthly', 'b5000000-0000-4000-8000-000000000003'), 'ben''s answer is saved');
select pg_temp.as_student('f5000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.paycheck_answers) + (select count(*)::int from public.income_answers), 1, 'ben sees only his own row');
select throws_ok($$select public.save_least_income_as('f5000000-0000-4000-8000-000000000002', 999999)$$, '42501', null, 'a student cannot call the save, even for themselves');
select throws_ok($$insert into public.income_answers (student_id, least_monthly_cents) values ('f5000000-0000-4000-8000-000000000002', 1)$$, '42501', null, 'nor write a table directly');
reset role;
select is(pg_temp.least('f5000000-0000-4000-8000-000000000003', 1000), false, 'nothing is saved for a student with no linked bank');
select is(pg_temp.answer('f5000000-0000-4000-8000-000000000003', pg_temp.key('x'), 'yes', null), false, 'no paycheck answer either');

-- The bank data: one bank disconnected takes only its own answers (Dec 8:
-- it took every bank's) and keeps the least she makes; the last bank takes both.
delete from public.bank_items where item_id = 'item-income-ana-1';
select is((select array_agg(payer_key order by payer_key) from public.paycheck_answers where student_id = 'f5000000-0000-4000-8000-000000000001'),
  (select array_agg(k order by k) from unnest(array[pg_temp.key('new job'), pg_temp.key('old account')]) as k),
  'Bank One disconnected: its answer is gone; Bank Two''s and the unknown bank''s stay');
select is((select least_monthly_cents from public.income_answers where student_id = 'f5000000-0000-4000-8000-000000000001'), 50000::bigint, 'the least she makes is her own answer and stays');
delete from public.bank_links where student_id = 'f5000000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.income_answers where student_id = 'f5000000-0000-4000-8000-000000000001')
  + (select count(*)::int from public.paycheck_answers where student_id = 'f5000000-0000-4000-8000-000000000001'), 0, 'her last bank disconnected: all her answers are gone');

select * from finish();
rollback;
