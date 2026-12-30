-- Created with Claude Code (2026-12-09). The next step email's rules in the
-- database (20261209120000_next_step_emails.sql): record_next_step(), which
-- Home calls with the step it showed, and claim_next_step_emails(),
-- mark_next_step_email_sent() and release_next_step_email(), which the daily
-- job uses. Run with `npx supabase test db` on the local stack (CI does this
-- in the e2e job). One transaction, rolled back at the end.
--
-- now() is fixed for the whole transaction; a row is made old by writing its
-- times in the past, and a later day by moving an attempt back a day. Every
-- student is on America/New_York (no time zone saved).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(47);

create temp table students (name text primary key, id uuid, confirmed boolean default true);
insert into students (name, id) values
  ('due',            'd9000000-0000-4000-8000-000000000001'),
  ('fresh',          'd9000000-0000-4000-8000-000000000002'),
  ('came_back',      'd9000000-0000-4000-8000-000000000003'),
  ('unsubscribed',   'd9000000-0000-4000-8000-000000000004'),
  ('setting_off',    'd9000000-0000-4000-8000-000000000005'),
  ('sent_recently',  'd9000000-0000-4000-8000-000000000007'),
  ('sent_long_ago',  'd9000000-0000-4000-8000-000000000008'),
  ('reminder_today', 'd9000000-0000-4000-8000-000000000009'),
  ('autopay_due',    'd9000000-0000-4000-8000-000000000010'),
  ('has_card',       'd9000000-0000-4000-8000-000000000011'),
  ('step_off',       'd9000000-0000-4000-8000-000000000012'),
  ('linked',         'd9000000-0000-4000-8000-000000000013'),
  ('goal_set',       'd9000000-0000-4000-8000-000000000014'),
  ('goal_open',      'd9000000-0000-4000-8000-000000000015'),
  ('budget',         'd9000000-0000-4000-8000-000000000016');
insert into students (name, id, confirmed) values
  ('unconfirmed',    'd9000000-0000-4000-8000-000000000006', false);
insert into auth.users (id, email, email_confirmed_at)
select id, 'nextstep-' || name || '@example.com', case when confirmed then now() end from students;

create function pg_temp.student(p_name text) returns uuid language sql as $$
  select id from students where name = p_name;
$$;

-- The steps the app has on (NEXT_STEP_EMAIL_STEPS): all but cover_essentials.
create function pg_temp.steps_on() returns text[] language sql as $$
  select array['link_bank', 'check_budget', 'turn_on_autopay', 'start_emergency_fund', 'find_a_card', 'your_goals'];
$$;

-- A step Home first showed `p_first` days ago and last showed `p_last` days ago.
create function pg_temp.seen(p_student text, p_step text, p_first int, p_last int) returns uuid language sql as $$
  insert into public.next_step_emails (student_id, step, first_seen_at, last_seen_at)
  values (pg_temp.student(p_student), p_step, now() - make_interval(days => p_first), now() - make_interval(days => p_last))
  returning id;
$$;

-- A step whose email went out `p_days` ago.
create function pg_temp.sent(p_student text, p_step text, p_days int) returns uuid language sql as $$
  insert into public.next_step_emails (student_id, step, first_seen_at, last_seen_at, claimed_at, attempted_at, attempts, sent_at)
  values (pg_temp.student(p_student), p_step, now() - make_interval(days => p_days + 4), now() - make_interval(days => p_days + 4),
          now() - make_interval(days => p_days), now() - make_interval(days => p_days), 1, now() - make_interval(days => p_days))
  returning id;
$$;

create function pg_temp.card(p_student text, p_autopay text default 'unknown') returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.card_applications (student_id, card_name, source, status, autopay_status)
  values (pg_temp.student(p_student), 'Test card', 'application', 'approved', p_autopay)
  returning id into v_id;
  return v_id;
end;
$$;

create function pg_temp.bank(p_student text) returns void language sql as $$
  insert into public.bank_links (student_id) values (pg_temp.student(p_student));
$$;

create function pg_temp.goal(p_student text, p_accepted bigint) returns void language sql as $$
  insert into public.goals (student_id, preset, name, amount_cents, target_date, monthly_cents, accepted_monthly_cents)
  values (pg_temp.student(p_student), 'trip', 'Trip', 60000, current_date + 90, 20000, p_accepted);
$$;

-- Settings.
update public.profiles set reminders_unsubscribed_at = now() where student_id = pg_temp.student('unsubscribed');
update public.profiles set remind_next_steps = false where student_id = pg_temp.student('setting_off');

-- What each student's other rows say.
select pg_temp.card('autopay_due');
select pg_temp.card('has_card');
select pg_temp.bank('step_off');
select pg_temp.bank('linked');
select pg_temp.bank('goal_set');
select pg_temp.goal('goal_set', 20000);
select pg_temp.bank('goal_open');
select pg_temp.goal('goal_open', null);
select pg_temp.bank('budget');

-- A card reminder already sent today to one of them.
insert into public.reminders (student_id, card_application_id, kind, occurrence, due_at)
select pg_temp.student('reminder_today'), pg_temp.card('reminder_today'), 'statement_closing',
       (now() at time zone 'America/New_York')::date + 2, now() - interval '1 hour';
update public.reminders set claimed_at = now(), sent_at = now() where student_id = pg_temp.student('reminder_today');

create temp table rows (name text primary key, id uuid);
insert into rows values
  ('due',            pg_temp.seen('due', 'find_a_card', 5, 4)),
  ('fresh',          pg_temp.seen('fresh', 'find_a_card', 2, 2)),
  ('came_back',      pg_temp.seen('came_back', 'find_a_card', 10, 1)),
  ('unsubscribed',   pg_temp.seen('unsubscribed', 'find_a_card', 5, 4)),
  ('setting_off',    pg_temp.seen('setting_off', 'find_a_card', 5, 4)),
  ('unconfirmed',    pg_temp.seen('unconfirmed', 'find_a_card', 5, 4)),
  ('sent_recently',  pg_temp.seen('sent_recently', 'find_a_card', 5, 4)),
  ('sent_long_ago',  pg_temp.seen('sent_long_ago', 'find_a_card', 5, 4)),
  ('reminder_today', pg_temp.seen('reminder_today', 'turn_on_autopay', 5, 4)),
  ('autopay_due',    pg_temp.seen('autopay_due', 'turn_on_autopay', 5, 4)),
  ('has_card',       pg_temp.seen('has_card', 'find_a_card', 5, 4)),
  ('step_off',       pg_temp.seen('step_off', 'cover_essentials', 5, 4)),
  ('linked',         pg_temp.seen('linked', 'link_bank', 5, 4)),
  ('goal_set',       pg_temp.seen('goal_set', 'your_goals', 5, 4)),
  ('goal_open',      pg_temp.seen('goal_open', 'your_goals', 5, 4)),
  ('budget',         pg_temp.seen('budget', 'check_budget', 5, 4));
select pg_temp.sent('sent_recently', 'link_bank', 10);
select pg_temp.sent('sent_long_ago', 'link_bank', 15);

create function pg_temp.row_id(p_name text) returns uuid language sql as $$
  select id from rows where name = p_name;
$$;

create function pg_temp.claimed(p_claim text, p_student text) returns setof text language plpgsql as $$
begin
  return query execute format('select step from %I where student_id = $1', p_claim) using pg_temp.student(p_student);
end;
$$;

-- The first run of the day.
create temp table claim1 as select * from public.claim_next_step_emails(1000, pg_temp.steps_on());

select results_eq($$select pg_temp.claimed('claim1', 'due')$$, $$values ('find_a_card')$$,
  'a step that has waited 3 days, with Home not opened for 3 days, is claimed');
select is((select email from claim1 where student_id = pg_temp.student('due')), 'nextstep-due@example.com',
  'with the address to send it to');
select is_empty($$select pg_temp.claimed('claim1', 'fresh')$$,
  'nothing sooner than 3 days after the step first showed');
select is_empty($$select pg_temp.claimed('claim1', 'came_back')$$,
  'nothing for a student who opened Home in the last 3 days');
select is_empty($$select pg_temp.claimed('claim1', 'unsubscribed')$$,
  'nothing for an unsubscribed student');
select is_empty($$select pg_temp.claimed('claim1', 'setting_off')$$,
  'nothing with Your next step turned off');
select is_empty($$select pg_temp.claimed('claim1', 'unconfirmed')$$,
  'nothing to an account whose email is not confirmed');
select is_empty($$select pg_temp.claimed('claim1', 'sent_recently')$$,
  'nothing within 14 days of the last next step email');
select results_eq($$select pg_temp.claimed('claim1', 'sent_long_ago')$$, $$values ('find_a_card')$$,
  'a different step is claimed once 14 days have passed');
select is_empty($$select pg_temp.claimed('claim1', 'reminder_today')$$,
  'nothing on a day a card reminder went out (one email a day)');
select results_eq($$select pg_temp.claimed('claim1', 'autopay_due')$$, $$values ('turn_on_autopay')$$,
  'Turn on autopay is claimed while an approved card has no autopay');
select is_empty($$select pg_temp.claimed('claim1', 'has_card')$$,
  'no Find a card email once the student tracks a card');
select is_empty($$select pg_temp.claimed('claim1', 'step_off')$$,
  'nothing for a step the app has not turned on');
select is_empty($$select pg_temp.claimed('claim1', 'linked')$$,
  'no Link your bank email once a bank is linked');
select is_empty($$select pg_temp.claimed('claim1', 'goal_set')$$,
  'no Your goals email once a plan is accepted');
select results_eq($$select pg_temp.claimed('claim1', 'goal_open')$$, $$values ('your_goals')$$,
  'Your goals is claimed while the plan is not accepted');
select results_eq($$select pg_temp.claimed('claim1', 'budget')$$, $$values ('check_budget')$$,
  'Check your budget is claimed while the budget is not checked');

-- The cron runs again at once: nothing is claimed twice.
create temp table claim2 as select * from public.claim_next_step_emails(1000, pg_temp.steps_on());
select is((select count(*)::int from claim2 where student_id in (select id from students)), 0,
  'a second run claims nothing again');

-- Sent: marked once, and kept.
select is(public.mark_next_step_email_sent(pg_temp.row_id('due')), true, 'a claimed email is marked sent');
select is(public.mark_next_step_email_sent(pg_temp.row_id('due')), false, 'and only once');
select is(public.mark_next_step_email_sent(pg_temp.row_id('fresh')), false, 'one never claimed cannot be marked sent');

-- A failed send: tried again on a later day, 3 times in all.
select is(public.release_next_step_email(pg_temp.row_id('sent_long_ago')), false, 'a failed send is released: not its last try');
create temp table claim3 as select * from public.claim_next_step_emails(1000, pg_temp.steps_on());
select is_empty($$select pg_temp.claimed('claim3', 'sent_long_ago')$$,
  'one tried today waits for tomorrow');
update public.next_step_emails set attempted_at = attempted_at - interval '1 day' where id = pg_temp.row_id('sent_long_ago');
create temp table claim4 as select * from public.claim_next_step_emails(1000, pg_temp.steps_on());
select results_eq($$select pg_temp.claimed('claim4', 'sent_long_ago')$$, $$values ('find_a_card')$$,
  'the next day it is tried again');
select public.release_next_step_email(pg_temp.row_id('sent_long_ago'));
update public.next_step_emails set attempted_at = attempted_at - interval '1 day' where id = pg_temp.row_id('sent_long_ago');
create temp table claim5 as select * from public.claim_next_step_emails(1000, pg_temp.steps_on());
select is(public.release_next_step_email(pg_temp.row_id('sent_long_ago')), true, 'the third failed try is the last');
update public.next_step_emails set attempted_at = attempted_at - interval '1 day' where id = pg_temp.row_id('sent_long_ago');
create temp table claim6 as select * from public.claim_next_step_emails(1000, pg_temp.steps_on());
select is_empty($$select pg_temp.claimed('claim6', 'sent_long_ago')$$,
  'after 3 tries it is never claimed again');

-- Home records the step it shows, as the student.
set local role authenticated;
set local request.jwt.claims = '{"sub":"d9000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$select public.record_next_step('find_a_card')$$, 'Home records a step whose email already went');
select public.record_next_step('your_goals');
reset role;
select is((select count(*)::int from public.next_step_emails
           where student_id = pg_temp.student('due') and step = 'find_a_card' and sent_at is not null), 1,
  'a step already emailed is kept, never queued again');
select is((select count(*)::int from public.next_step_emails
           where student_id = pg_temp.student('due') and sent_at is null and step = 'your_goals'), 1,
  'a new step is queued');

-- That new step waits its 3 days, but 14 days have not passed since the last email.
select pg_temp.bank('due');
update public.next_step_emails set first_seen_at = now() - interval '4 days', last_seen_at = now() - interval '4 days'
where student_id = pg_temp.student('due') and step = 'your_goals';
create temp table claim7 as select * from public.claim_next_step_emails(1000, pg_temp.steps_on());
select is_empty($$select pg_temp.claimed('claim7', 'due')$$,
  'the next step waits 14 days after the last email');
update public.next_step_emails set sent_at = sent_at - interval '15 days', claimed_at = claimed_at - interval '15 days'
where id = pg_temp.row_id('due');
create temp table claim8 as select * from public.claim_next_step_emails(1000, pg_temp.steps_on());
select results_eq($$select pg_temp.claimed('claim8', 'due')$$, $$values ('your_goals')$$,
  'and is claimed after them');

-- Seeing the same step again keeps when it first showed; a different step
-- replaces it; none clears it.
set local role authenticated;
set local request.jwt.claims = '{"sub":"d9000000-0000-4000-8000-000000000002","role":"authenticated"}';
select public.record_next_step('find_a_card');
reset role;
select ok((select first_seen_at < now() - interval '1 day' and last_seen_at = now() from public.next_step_emails
           where id = pg_temp.row_id('fresh')),
  'seeing the same step again keeps when it first showed and moves when it last did');
set local role authenticated;
set local request.jwt.claims = '{"sub":"d9000000-0000-4000-8000-000000000002","role":"authenticated"}';
select public.record_next_step('link_bank');
reset role;
select results_eq($$select step from public.next_step_emails where student_id = pg_temp.student('fresh')$$,
  $$values ('link_bank')$$,
  'a step Home no longer shows is dropped for the one it shows now');
set local role authenticated;
set local request.jwt.claims = '{"sub":"d9000000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$select public.record_next_step('pay_down_card')$$, 'a step the table does not know is not an error');
reset role;
select is((select count(*)::int from public.next_step_emails where student_id = pg_temp.student('fresh')), 0,
  'and leaves nothing queued, as no step does');
select is((select count(*)::int from public.next_step_emails where student_id = pg_temp.student('came_back')), 1,
  'another student''s row is untouched');

-- Who can reach what.
select ok((select relrowsecurity from pg_class where oid = 'public.next_step_emails'::regclass),
  'row level security is on for next_step_emails');
select ok(not has_table_privilege('authenticated', 'public.next_step_emails', 'select, insert, update, delete'),
  'students have no privilege on next_step_emails');
select ok(not has_table_privilege('anon', 'public.next_step_emails', 'select, insert, update, delete'),
  'nor does anyone signed out');
select ok(has_function_privilege('authenticated', 'public.record_next_step(text)', 'execute'),
  'students can record their own step');
select ok(not has_function_privilege('anon', 'public.record_next_step(text)', 'execute'),
  'signed out, no one can');
select ok(not has_function_privilege('authenticated', 'public.claim_next_step_emails(integer, text[])', 'execute'),
  'students cannot claim next step emails');
select ok(has_function_privilege('service_role', 'public.claim_next_step_emails(integer, text[])', 'execute'),
  'the cron job can');
select ok(has_column_privilege('authenticated', 'public.profiles', 'remind_next_steps', 'update'),
  'students can change Your next step');

-- The cap: the caller's limit, and never more than 25 whatever it asks.
insert into auth.users (id, email, email_confirmed_at)
select ('d9100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'nextstep-cap-' || n || '@example.com', now()
from generate_series(1, 30) n;
insert into public.next_step_emails (student_id, step, first_seen_at, last_seen_at)
select ('d9100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'find_a_card', now() - interval '6 days', now() - interval '6 days'
from generate_series(1, 30) n;
select is((select count(*)::int from public.claim_next_step_emails(2, pg_temp.steps_on())), 2,
  'a run claims no more than it asks for');
select is((select count(*)::int from public.claim_next_step_emails(1000, pg_temp.steps_on())), 25,
  'and never more than 25, whatever it asks');

-- Deleting the account deletes its rows.
delete from auth.users where id = pg_temp.student('due');
select is((select count(*)::int from public.next_step_emails where student_id = 'd9000000-0000-4000-8000-000000000001'), 0,
  'deleting the account deletes its next step rows');

select * from finish();
rollback;
