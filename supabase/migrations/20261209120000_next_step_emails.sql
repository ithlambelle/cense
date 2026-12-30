-- Created with Claude Code (2026-12-09). The next step email: one short
-- email when the step Home shows a student ("Link your bank", "Check your
-- budget", "Your goals" and so on, web/src/lib/home/next-step.ts) has waited
-- a few days and they have not been back (CJ, Nov 23: sure about finding a
-- card, "not sure about after"; every email until now is about a card, so a
-- student with no approved card never heard from Cense again).
--
-- Nothing is sent until the app is told to (NEXT_STEP_EMAILS=on in Vercel).
-- With it off the app calls none of these functions, so applying this alone
-- changes nothing a student sees and writes no rows.
--
-- It is its own small table, not a new reminders.kind: every reminders row
-- belongs to a card (card_application_id is not null, with a foreign key),
-- and Updates, the follow-ups and the claim all read it that way. The claim
-- here takes the same lock as claim_due_reminders and reads reminders for
-- the one-email-a-day rule, so the two can never send a student two emails
-- in a day from one run. claim_due_reminders itself is not changed: a card
-- reminder is never held back by a next step email.
--
-- Who decides the step: Home does, with the student's own session, exactly
-- as it shows it. Each time Home is opened it calls record_next_step() with
-- the step it showed (null when it shows none, or the step is already done).
-- The daily job never works the step out and never reads bank balances or
-- transactions. Before sending, the claim checks from rows already stored
-- (the bank link's existence, the profile, the cards, the goal) that the
-- step has not been done since.
--
-- The claim's rules:
-- - only a step the app asks for (p_steps: the app's list of steps that are on)
-- - the step has been the student's next step for 3 days, and they have not
--   opened Home for 3 days
-- - never the same step twice (one row per student and step, kept once sent)
-- - at most one next step email per student in 14 days
-- - never on a day a reminder email went out or is going out (one a day)
-- - never to a student who unsubscribed or turned "Your next step" off
--   (profiles.remind_next_steps, default on, like every other kind)
-- - only to an account whose email is confirmed and that is not deleted
-- - one attempt a day and 3 in all, a stuck claim retried after 15 minutes
-- - never more than 25 in one call, whatever the caller asks (the app asks
--   for 10 at most: Resend's free plan sends 100 emails a day in all)
--
-- Changes:
-- 1. profiles.remind_next_steps (default true); students may change it.
-- 2. next_step_emails: no student access at all (row level security on, no
--    policy, no grant). Deleted with the account.
-- 3. record_next_step(text): students, for their own row only (auth.uid()).
-- 4. claim_next_step_emails(int, text[]), mark_next_step_email_sent(uuid),
--    release_next_step_email(uuid): the service role only (the daily cron).
--
-- Applied by hand in the Supabase SQL editor: cense-preview first, then
-- production, BEFORE NEXT_STEP_EMAILS is set to on. Safe to run again. To
-- back it out: supabase/rollbacks/20261209120000_next_step_emails.down.sql.

-- 1
alter table public.profiles
  add column if not exists remind_next_steps boolean not null default true;
grant update (remind_next_steps) on public.profiles to authenticated;

-- 2
create table if not exists public.next_step_emails (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users (id) on delete cascade,
  -- Home's step ids (NEXT_STEP_IDS in web/src/lib/home/next-step.ts)
  step text not null check (step in (
    'link_bank', 'check_budget', 'cover_essentials', 'turn_on_autopay',
    'start_emergency_fund', 'find_a_card', 'your_goals')),
  -- when Home first showed this step, and when it last did
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  claimed_at timestamptz,
  -- the last send attempt; set by the claim, kept on release
  attempted_at timestamptz,
  attempts smallint not null default 0 check (attempts >= 0),
  sent_at timestamptz,
  -- never the same step twice: a sent row is kept for good
  constraint next_step_emails_one_per_step unique (student_id, step),
  constraint next_step_emails_sent_after_claim
    check (sent_at is null or claimed_at is not null)
);

-- what the cron job looks for: not sent yet, longest quiet first
create index if not exists next_step_emails_unsent_idx
  on public.next_step_emails (last_seen_at)
  where sent_at is null;

revoke all on table public.next_step_emails from anon, authenticated;
alter table public.next_step_emails enable row level security;

-- 3. Home tells the database which step it showed. Null (or a step this
-- table does not know) means there is nothing to email about. A step Home no
-- longer shows is dropped unless its email already went out (kept, so it is
-- never sent again) or is going out right now.
create or replace function public.record_next_step(p_step text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := auth.uid();
begin
  if v_student is null then
    return;
  end if;

  delete from public.next_step_emails
  where student_id = v_student
    and step is distinct from p_step
    and sent_at is null
    and (claimed_at is null or claimed_at < now() - interval '15 minutes');

  if p_step is null or p_step not in (
       'link_bank', 'check_budget', 'cover_essentials', 'turn_on_autopay',
       'start_emergency_fund', 'find_a_card', 'your_goals') then
    return;
  end if;

  insert into public.next_step_emails (student_id, step)
  values (v_student, p_step)
  on conflict (student_id, step) do update set last_seen_at = now();
end;
$$;

revoke execute on function public.record_next_step(text) from public, anon;
grant execute on function public.record_next_step(text) to authenticated;

-- 4. The next step emails to send now, at most one per student, each
-- claimed (claimed_at = now(), attempts + 1) and returned with its address.
create or replace function public.claim_next_step_emails(p_limit int, p_steps text[])
returns table (
  email_id uuid,
  student_id uuid,
  step text,
  email text
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  -- the reminder claim's own lock, so the two claims never run at once;
  -- released when this transaction ends
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('cense.claim_due_reminders'));

  return query
  -- the names Postgres knows, read once (as claim_due_reminders does)
  with zones as materialized (
    select name from pg_catalog.pg_timezone_names
  ),
  -- each student who takes these emails, and the start of their today
  student_day as materialized (
    select p.student_id,
           p.budget_checked_at,
           ((now() at time zone z.tz)::date)::timestamp at time zone z.tz as today_starts
    from public.profiles p
    left join zones n on n.name = p.time_zone
    cross join lateral (select coalesce(n.name, 'America/New_York') as tz) z
    where p.reminders_unsubscribed_at is null
      and p.remind_next_steps
  ),
  eligible as (
    -- one per student: the step Home showed most recently
    select distinct on (e.student_id) e.id, e.last_seen_at
    from public.next_step_emails e
    join student_day d on d.student_id = e.student_id
    where e.sent_at is null
      and e.step = any (p_steps)
      -- the step has waited 3 days, and so has Home
      and e.first_seen_at <= now() - interval '3 days'
      and e.last_seen_at <= now() - interval '3 days'
      and (e.claimed_at is null or e.claimed_at < now() - interval '15 minutes')
      -- one attempt a day; one tried today waits for tomorrow
      and (e.attempted_at is null or e.attempted_at < d.today_starts)
      and e.attempts < 3
      -- a confirmed account that is not deleted
      and exists (select 1 from auth.users u where u.id = e.student_id
                  and u.email_confirmed_at is not null and u.deleted_at is null)
      -- at most one next step email in 14 days: none sent since, none going out
      and not exists (
        select 1 from public.next_step_emails s
        where s.student_id = e.student_id
          and s.id <> e.id
          and (s.sent_at >= now() - interval '14 days'
               or (s.sent_at is null and s.claimed_at >= now() - interval '15 minutes'))
      )
      -- one email a day: no reminder sent today, none being sent right now
      and not exists (
        select 1 from public.reminders r
        where r.student_id = e.student_id
          and (r.sent_at >= d.today_starts
               or (r.sent_at is null and r.claimed_at >= now() - interval '15 minutes'))
      )
      -- the step is not done since Home last showed it, as far as rows
      -- already stored can tell (no balance or transaction is read)
      and case e.step
            when 'link_bank' then
              not exists (select 1 from public.bank_links b where b.student_id = e.student_id)
            when 'check_budget' then
              d.budget_checked_at is null
              and exists (select 1 from public.bank_links b where b.student_id = e.student_id)
            when 'cover_essentials' then
              exists (select 1 from public.bank_links b where b.student_id = e.student_id)
            when 'turn_on_autopay' then
              exists (select 1 from public.card_applications a
                      where a.student_id = e.student_id and a.status = 'approved' and a.autopay_status <> 'on')
            when 'start_emergency_fund' then
              exists (select 1 from public.bank_links b where b.student_id = e.student_id)
              and not exists (select 1 from public.goals g
                              where g.student_id = e.student_id
                                and (g.preset = 'emergency_fund' or g.accepted_monthly_cents is not null))
            when 'find_a_card' then
              not exists (select 1 from public.card_applications a where a.student_id = e.student_id)
            when 'your_goals' then
              exists (select 1 from public.bank_links b where b.student_id = e.student_id)
              and not exists (select 1 from public.goals g
                              where g.student_id = e.student_id and g.accepted_monthly_cents is not null)
            else false
          end
    order by e.student_id, e.last_seen_at desc, e.id
  ),
  picked as (
    -- the student away longest first
    select e.id
    from public.next_step_emails e
    where e.id in (select c.id from eligible c)
      and e.sent_at is null
    order by e.last_seen_at, e.id
    limit least(greatest(p_limit, 0), 25)
    for update of e skip locked
  )
  update public.next_step_emails e
  set claimed_at = now(),
      attempted_at = now(),
      attempts = e.attempts + 1
  from picked, auth.users u
  where e.id = picked.id
    and u.id = e.student_id
  returning e.id, e.student_id, e.step, u.email::text;
end;
$$;

-- the email went out: set sent_at once. The row is then kept for good.
create or replace function public.mark_next_step_email_sent(p_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with marked as (
    update public.next_step_emails
    set sent_at = now()
    where id = p_id and sent_at is null and claimed_at is not null
    returning 1
  )
  select exists (select 1 from marked);
$$;

-- the email failed: claimable again on the student's next day (the claim is
-- backdated past the 15-minute window, attempts kept). True when that was
-- its last attempt (3): it will not be tried again.
create or replace function public.release_next_step_email(p_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with released as (
    update public.next_step_emails
    set claimed_at = now() - interval '16 minutes'
    where id = p_id and sent_at is null and claimed_at is not null
    returning attempts
  )
  select coalesce((select attempts >= 3 from released), false);
$$;

-- who can run what: the service role only (the daily cron). Supabase gives
-- anon and authenticated execute on new functions by default.
revoke execute on function public.claim_next_step_emails(int, text[]) from public, anon, authenticated;
revoke execute on function public.mark_next_step_email_sent(uuid) from public, anon, authenticated;
revoke execute on function public.release_next_step_email(uuid) from public, anon, authenticated;
grant execute on function public.claim_next_step_emails(int, text[]) to service_role;
grant execute on function public.mark_next_step_email_sent(uuid) to service_role;
grant execute on function public.release_next_step_email(uuid) to service_role;

notify pgrst, 'reload schema';
