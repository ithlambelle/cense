-- Created with Claude Code (2026-12-06). The read-only analytics role
-- (20261206120000_analytics_readonly_role.sql): it reads the analytics views
-- and nothing else, the views hold only counts, students who turned
-- Analytics off are left out, and the app's own roles cannot read the views.
-- Also that the audit settings (20261206120100_pgaudit_plaid_reads.sql) are
-- on the admin and analytics roles only.
-- Run with `npx supabase test db` on the local stack (CI does this in the e2e
-- job). One transaction, rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(30);

-- So this test can act as the role (rolled back with the rest).
grant cense_analytics to current_user;

-- 1. The role: no login until an admin sets a password, read-only, time limit.
select ok(not (select rolcanlogin from pg_roles where rolname = 'cense_analytics'), 'cense_analytics cannot log in until an admin turns login on');
select ok((select 'default_transaction_read_only=on' = any(rolconfig) from pg_roles where rolname = 'cense_analytics'), 'every session of cense_analytics is read-only');
select ok((select 'statement_timeout=30s' = any(rolconfig) from pg_roles where rolname = 'cense_analytics'), 'cense_analytics queries stop after 30 seconds');
select ok(not (select rolsuper or rolcreaterole or rolcreatedb or rolbypassrls from pg_roles where rolname = 'cense_analytics'), 'cense_analytics has no admin powers');

-- 2. Nothing outside the analytics schema: no table, view or sequence in
-- public, plaid or auth, and no function that runs with more rights.
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'plaid', 'auth') and c.relkind in ('r', 'v', 'm', 'p', 'f')
     and has_table_privilege('cense_analytics', c.oid, 'select')),
  0, 'cense_analytics can select no table or view in public, plaid or auth');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'plaid', 'auth', 'analytics') and p.prosecdef
     and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
     and has_function_privilege('cense_analytics', p.oid, 'execute')),
  0, 'cense_analytics can run no security definer function');
select ok(not has_schema_privilege('cense_analytics', 'plaid', 'usage'), 'cense_analytics cannot use the plaid schema');
select ok(not has_schema_privilege('cense_analytics', 'auth', 'usage'), 'cense_analytics cannot use the auth schema (sign-in records)');

-- 3. The views hold counts only: no column names a student, an email or money.
select is(
  (select count(*)::int from information_schema.columns
   where table_schema = 'analytics'
     and column_name ~ '(student_id|user_id|email|name|_cents|description|merchant|token|institution)'),
  0, 'no analytics view has a column that names a student, an email, money or a bank');
select set_eq(
  $$ select table_name::text from information_schema.views where table_schema = 'analytics' $$,
  array['students_by_week', 'funnel', 'cards_by_status', 'reminders_by_week', 'penny_asks_by_week'],
  'the analytics schema has exactly the five summary views');

-- 4. Two students: Ana counts, Ben turned Analytics off.
insert into auth.users (id, email) values
  ('a1000000-0000-4000-8000-000000000001', 'an-ana@example.com'),
  ('a1000000-0000-4000-8000-000000000002', 'an-ben@example.com');
insert into public.profiles (student_id) values
  ('a1000000-0000-4000-8000-000000000001'), ('a1000000-0000-4000-8000-000000000002')
  on conflict (student_id) do nothing;
update public.profiles set analytics_opted_out_at = now() where student_id = 'a1000000-0000-4000-8000-000000000002';
insert into public.card_applications (student_id, card_id, card_name, source, status, autopay_status) values
  ('a1000000-0000-4000-8000-000000000001', 'test-card-an', 'Test Card', 'added', 'approved', 'on'),
  ('a1000000-0000-4000-8000-000000000002', 'test-card-an', 'Test Card', 'added', 'approved', 'on');
insert into public.penny_asks (student_id) values
  ('a1000000-0000-4000-8000-000000000001'), ('a1000000-0000-4000-8000-000000000002');

-- Counts before, as the admin sees them through the same views.
-- Everyone's questions to Penny this week, Ben's included, read as the admin.
create temp table before_counts as
  select count(*)::int as all_asks from public.penny_asks
  where date_trunc('week', asked_at) = date_trunc('week', now());
grant select on before_counts to cense_analytics;

-- 5. As cense_analytics. pgTAP lives in the extensions schema, which the
-- role cannot use on Supabase; this grant is rolled back with the test.
grant usage on schema extensions to cense_analytics;
set local role cense_analytics;

select lives_ok($$ select * from analytics.students_by_week $$, 'cense_analytics reads students_by_week');
select lives_ok($$ select * from analytics.funnel $$, 'cense_analytics reads funnel');
select lives_ok($$ select * from analytics.cards_by_status $$, 'cense_analytics reads cards_by_status');
select lives_ok($$ select * from analytics.reminders_by_week $$, 'cense_analytics reads reminders_by_week');
select lives_ok($$ select * from analytics.penny_asks_by_week $$, 'cense_analytics reads penny_asks_by_week');

select is((select applications from analytics.cards_by_status where card_id = 'test-card-an' and status = 'approved'), 1,
  'a card applied for by two students counts one: the student who turned Analytics off is left out');
select ok((select asks from analytics.penny_asks_by_week where week = date_trunc('week', now())::date) >= 1, 'Ana''s question to Penny is counted');
select is((select asks from analytics.penny_asks_by_week where week = date_trunc('week', now())::date), (select all_asks - 1 from before_counts), 'Ben''s question to Penny is not');

select throws_ok($$ select count(*) from public.profiles $$, '42501', null, 'cense_analytics cannot read public.profiles');
select throws_ok($$ select count(*) from public.card_applications $$, '42501', null, 'cense_analytics cannot read public.card_applications');
select throws_ok($$ select count(*) from public.bank_balances $$, '42501', null, 'cense_analytics cannot read public.bank_balances');
select throws_ok($$ select count(*) from plaid.transactions $$, '42501', null, 'cense_analytics cannot read plaid.transactions');
select throws_ok($$ select count(*) from plaid.items $$, '42501', null, 'cense_analytics cannot read plaid.items (bank tokens)');
select throws_ok($$ select count(*) from auth.users $$, '42501', null, 'cense_analytics cannot read auth.users (sign-in records)');
select throws_ok($$ insert into public.penny_asks (student_id) values ('a1000000-0000-4000-8000-000000000001') $$, '42501', null, 'cense_analytics cannot write');

reset role;

-- 6. The app's roles cannot read the views.
set local role anon;
select throws_ok($$ select * from analytics.funnel $$, '42501', null, 'anon cannot read the analytics views');
reset role;
set local role authenticated;
select throws_ok($$ select * from analytics.funnel $$, '42501', null, 'a signed-in student cannot read the analytics views');
reset role;
set local role service_role;
select throws_ok($$ select * from analytics.funnel $$, '42501', null, 'service_role cannot read the analytics views');
reset role;

-- 7. Audit logging: on the admin and analytics roles, naming every plaid table.
select ok((select 'pgaudit.role=cense_audit_reads' = any(rolconfig) from pg_roles where rolname = 'postgres'), 'reads of plaid tables by postgres are logged');
select ok((select 'pgaudit.role=cense_audit_reads' = any(rolconfig) and 'pgaudit.log=read' = any(rolconfig) from pg_roles where rolname = 'cense_analytics'), 'reads by cense_analytics are logged');

select * from finish();
rollback;
