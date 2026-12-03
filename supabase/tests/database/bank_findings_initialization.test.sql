begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(10);
insert into auth.users (id,email) values
 ('b0d90000-0000-4000-8000-000000000031','findings-ana@example.test'),
 ('b0d90000-0000-4000-8000-000000000032','findings-bo@example.test');
insert into public.bank_links(student_id,institution_name,linked_at) values
 ('b0d90000-0000-4000-8000-000000000031','Ana bank','2026-11-29T10:00:00Z'),
 ('b0d90000-0000-4000-8000-000000000032','Bo bank','2026-11-29T10:00:00Z');
select ok(not has_function_privilege('anon','public.initialize_safe_to_spend_answers(jsonb,bigint,timestamptz)','execute'),'anonymous callers cannot initialize');
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0d90000-0000-4000-8000-000000000031","role":"authenticated"}';
select is(public.initialize_safe_to_spend_answers('[{"bill":"groceries","covered_by":"me","monthly_cents":20000,"due_day":null}]',0,'2026-11-29T09:00:00Z'),false,'stale link generation cannot initialize');
select is(public.initialize_safe_to_spend_answers('[{"bill":"groceries","covered_by":"me","monthly_cents":20000,"due_day":null}]',0,'2026-11-29T10:00:00Z'),true,'continuous reserve initializes without a fake due date');
select is((select monthly_cents from public.bill_coverage where bill='groceries'),20000::bigint,'initial monthly reserve saved');
select is(public.save_safe_to_spend_answers('[{"bill":"rent","covered_by":"me","monthly_cents":100000,"due_day":1}]',5000),true,'manual answer can replace bank inference');
select is(public.initialize_safe_to_spend_answers('[{"bill":"rent","covered_by":"me","monthly_cents":65000,"due_day":1}]',0,'2026-11-29T10:00:00Z'),false,'late inference cannot overwrite a manual save');
select is((select monthly_cents from public.bill_coverage where bill='rent'),100000::bigint,'manual rent preserved');
select is((select set_aside_cents from public.bank_links),5000::bigint,'manual set-aside preserved');
select is((select count(*)::int from public.bank_links),1,'RLS exposes only the caller bank');
reset role;
select is((select answered_at from public.bank_links where student_id='b0d90000-0000-4000-8000-000000000032'),null::timestamptz,'other student is untouched');
select * from finish();
rollback;
