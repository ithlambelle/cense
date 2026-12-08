begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(13);
insert into auth.users(id,email) values
 ('b0d90000-0000-4000-8000-000000000051','notice-ana@example.test'),
 ('b0d90000-0000-4000-8000-000000000052','notice-bo@example.test');
insert into public.bank_links(student_id) values
 ('b0d90000-0000-4000-8000-000000000051'),
 ('b0d90000-0000-4000-8000-000000000052');
insert into plaid.items(student_id,item_id,token_ciphertext) values
 ('b0d90000-0000-4000-8000-000000000051','notice-ana-item','v1.'||repeat('A',40)),
 ('b0d90000-0000-4000-8000-000000000051','notice-ana-item-2','v1.'||repeat('C',40)),
 ('b0d90000-0000-4000-8000-000000000052','notice-bo-item','v1.'||repeat('B',40));
-- Since 20261204150000_multi_bank.sql a notice lands on the Item's own bank.
insert into public.bank_items(student_id,item_id,institution_name) values
 ('b0d90000-0000-4000-8000-000000000051','notice-ana-item','Ana bank'),
 ('b0d90000-0000-4000-8000-000000000051','notice-ana-item-2','Ana card bank'),
 ('b0d90000-0000-4000-8000-000000000052','notice-bo-item','Bo bank');
create function pg_temp.bank(p_item text) returns public.bank_items language sql as $$
  select * from public.bank_items where item_id = p_item $$;
select ok(not has_function_privilege('authenticated','public.apply_plaid_bank_notice(text,text)','execute'),'students cannot forge bank notices');
select ok(not has_function_privilege('anon','public.apply_plaid_bank_notice(text,text)','execute'),'anonymous callers cannot forge notices');
select ok(has_function_privilege('service_role','public.apply_plaid_bank_notice(text,text)','execute'),'verified server handler may apply notices');
select ok(not has_table_privilege('authenticated','public.bank_items','UPDATE'),'students cannot invent notice timestamps');
set local role service_role;
select public.apply_plaid_bank_notice('unknown-item','updates');
select public.apply_plaid_bank_notice('notice-ana-item','updates');
reset role;
select ok((select bank_update_at is not null from pg_temp.bank('notice-ana-item')),'verified Item resolves to its own bank');
select is((select count(*)::int from public.bank_items where bank_update_at is not null),1,'other banks, hers and other students'', remain untouched');
set local role authenticated;
set local request.jwt.claims='{"sub":"b0d90000-0000-4000-8000-000000000051","role":"authenticated"}';
select public.clear_bank_update_notice((select id from public.bank_items where institution_name='Ana bank'),'2000-01-01');
select ok((select bank_update_at is not null from public.bank_items where institution_name='Ana bank'),'stale refresh cannot clear a newer notice');
select public.clear_bank_update_notice((select id from public.bank_items where institution_name='Ana bank'),(select bank_update_at from public.bank_items where institution_name='Ana bank'));
select is((select bank_update_at from public.bank_items where institution_name='Ana bank'),null::timestamptz,'successful matching refresh clears its own notice');
reset role;
set local role service_role;
select public.apply_plaid_bank_notice('notice-ana-item','relink');
select public.apply_plaid_bank_notice('notice-ana-item','reconnect');
reset role;
select is((select status from pg_temp.bank('notice-ana-item')),'relink_needed','late reconnect cannot downgrade a required relink');
set local role authenticated;
select public.clear_bank_update_notice((select id from public.bank_items where institution_name='Ana bank'),(select bank_update_at from public.bank_items where institution_name='Ana bank'));
select ok((select bank_update_at is not null from public.bank_items where institution_name='Ana bank'),'broken connection cannot silently clear its notice');
select ok(not has_function_privilege('anon','public.clear_bank_update_notice(uuid,timestamptz)','execute'),'anonymous callers cannot clear notices');
select is((select count(*)::int from public.bank_items),2,'notice reads remain RLS scoped');
reset role;
select is((select status from pg_temp.bank('notice-ana-item-2')),'active','her other bank stays active');
select * from finish();
rollback;
