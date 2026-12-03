begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(12);
insert into auth.users(id,email) values
 ('b0d90000-0000-4000-8000-000000000051','notice-ana@example.test'),
 ('b0d90000-0000-4000-8000-000000000052','notice-bo@example.test');
insert into public.bank_links(student_id,institution_name) values
 ('b0d90000-0000-4000-8000-000000000051','Ana bank'),
 ('b0d90000-0000-4000-8000-000000000052','Bo bank');
insert into plaid.items(student_id,item_id,token_ciphertext) values
 ('b0d90000-0000-4000-8000-000000000051','notice-ana-item','v1.'||repeat('A',40));
select ok(not has_function_privilege('authenticated','public.apply_plaid_bank_notice(text,text)','execute'),'students cannot forge bank notices');
select ok(not has_function_privilege('anon','public.apply_plaid_bank_notice(text,text)','execute'),'anonymous callers cannot forge notices');
select ok(has_function_privilege('service_role','public.apply_plaid_bank_notice(text,text)','execute'),'verified server handler may apply notices');
select ok(not has_column_privilege('authenticated','public.bank_links','bank_update_at','UPDATE'),'students cannot invent notice timestamps');
set local role service_role;
select public.apply_plaid_bank_notice('unknown-item','updates');
select public.apply_plaid_bank_notice('notice-ana-item','updates');
reset role;
select ok((select bank_update_at is not null from public.bank_links where student_id='b0d90000-0000-4000-8000-000000000051'),'verified Item resolves to its owner');
select is((select bank_update_at from public.bank_links where student_id='b0d90000-0000-4000-8000-000000000052'),null::timestamptz,'other student remains untouched');
set local role authenticated;
set local request.jwt.claims='{"sub":"b0d90000-0000-4000-8000-000000000051","role":"authenticated"}';
select public.clear_bank_update_notice('2000-01-01');
select ok((select bank_update_at is not null from public.bank_links),'stale refresh cannot clear a newer notice');
select public.clear_bank_update_notice((select bank_update_at from public.bank_links));
select is((select bank_update_at from public.bank_links),null::timestamptz,'successful matching refresh clears its own notice');
reset role;
set local role service_role;
select public.apply_plaid_bank_notice('notice-ana-item','relink');
select public.apply_plaid_bank_notice('notice-ana-item','reconnect');
reset role;
select is((select status from public.bank_links where student_id='b0d90000-0000-4000-8000-000000000051'),'relink_needed','late reconnect cannot downgrade a required relink');
set local role authenticated;
select public.clear_bank_update_notice((select bank_update_at from public.bank_links));
select ok((select bank_update_at is not null from public.bank_links),'broken connection cannot silently clear its notice');
select ok(not has_function_privilege('anon','public.clear_bank_update_notice(timestamptz)','execute'),'anonymous callers cannot clear notices');
select is((select count(*)::int from public.bank_links),1,'notice reads remain RLS scoped');
select * from finish();
rollback;
