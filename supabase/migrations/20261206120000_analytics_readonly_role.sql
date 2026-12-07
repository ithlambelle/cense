-- Created with Claude Code (2026-12-06). A read-only database role for
-- analytics (security process, Ben, Dec 5): it reads team-level counts and
-- nothing else.
--
-- cense_analytics can read only the views in the new `analytics` schema.
-- Each view returns counts, never a student id, email, name, amount, bank or
-- transaction. It has no grant on public's tables, the plaid schema, or the
-- auth schema (sign-in records), so a direct query there is refused.
-- Students who turned Analytics off in Profile (profiles.analytics_opted_out_at)
-- are left out of every count, as they are from PostHog.
--
-- The views:
-- - analytics.students_by_week: new students each week (from profiles).
-- - analytics.funnel: one row. How many students took the quiz, tracked a
--   card, got approved, turned on autopay, linked a bank, answered the
--   budget questions and set a goal.
-- - analytics.cards_by_status: applications per card and status.
-- - analytics.reminders_by_week: reminders sent and acted on, per week and kind.
-- - analytics.penny_asks_by_week: typed questions to Penny per week.
-- They run as their owner (postgres), so they can read the tables the role
-- cannot. The schema is not exposed to the Data API (only public is), and
-- anon, authenticated and service_role get nothing in it.
--
-- The role is created without login, and no password is in this file (the
-- repo is public). To use it, an admin runs once in the SQL editor, with a
-- password kept in a password manager. Run both lines together in one tab:
-- production logs DDL (log_statement = ddl), and the first line keeps the
-- password out of the Postgres logs for that session.
--   set log_statement = 'none';
--   alter role cense_analytics with login password '<new password>';
-- To shut it off again: alter role cense_analytics nologin;
-- Every session is read-only and stops a query after 30 seconds.
--
-- Applied by hand in the Supabase SQL editor: cense-preview first, then
-- production. Safe to run again. Undo:
-- supabase/rollbacks/20261206120000_analytics_readonly_role.down.sql.
-- Tested by supabase/tests/database/analytics_readonly_role.test.sql.

-- 1. The role.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'cense_analytics') then
    create role cense_analytics nologin noinherit nocreatedb nocreaterole connection limit 3;
  end if;
end
$$;
alter role cense_analytics set default_transaction_read_only = on;
alter role cense_analytics set statement_timeout = '30s';

-- 2. The schema, readable only by the role.
create schema if not exists analytics;
revoke all on schema analytics from public, anon, authenticated, service_role;
grant usage on schema analytics to cense_analytics;

-- 3. The views. Opted-out students are dropped by joining to profiles.
create or replace view analytics.students_by_week as
select date_trunc('week', p.created_at)::date as week, count(*)::int as new_students
from public.profiles p
where p.analytics_opted_out_at is null
group by 1;

create or replace view analytics.funnel as
with counted as (
  select student_id from public.profiles where analytics_opted_out_at is null
)
select
  (select count(*) from counted)::int as students,
  (select count(distinct r.student_id) from public.recommendations r join counted using (student_id))::int as took_quiz,
  (select count(distinct a.student_id) from public.card_applications a join counted using (student_id))::int as tracked_card,
  (select count(distinct a.student_id) from public.card_applications a join counted using (student_id) where a.status = 'approved')::int as approved,
  (select count(distinct a.student_id) from public.card_applications a join counted using (student_id) where a.autopay_status = 'on')::int as autopay_on,
  (select count(distinct b.student_id) from public.bank_links b join counted using (student_id))::int as linked_bank,
  (select count(distinct b.student_id) from public.bank_links b join counted using (student_id) where b.answered_at is not null)::int as answered_budget,
  (select count(distinct g.student_id) from public.goals g join counted using (student_id))::int as set_goal;

create or replace view analytics.cards_by_status as
select a.card_id, a.status, count(*)::int as applications
from public.card_applications a
join public.profiles p using (student_id)
where p.analytics_opted_out_at is null
group by 1, 2;

create or replace view analytics.reminders_by_week as
select date_trunc('week', r.sent_at)::date as week, r.kind,
  count(*)::int as sent, count(r.acted_at)::int as acted_on
from public.reminders r
join public.profiles p using (student_id)
where p.analytics_opted_out_at is null and r.sent_at is not null
group by 1, 2;

create or replace view analytics.penny_asks_by_week as
select date_trunc('week', q.asked_at)::date as week, count(*)::int as asks
from public.penny_asks q
join public.profiles p using (student_id)
where p.analytics_opted_out_at is null
group by 1;

-- 4. Grants: select on the views to the role only.
revoke all on all tables in schema analytics from public, anon, authenticated, service_role;
grant select on all tables in schema analytics to cense_analytics;
