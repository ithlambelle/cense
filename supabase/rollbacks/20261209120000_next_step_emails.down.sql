-- Created with Claude Code (2026-12-09). Undoes
-- 20261209120000_next_step_emails.sql: drops the four functions, the
-- next_step_emails table (with every row: which steps were seen and which
-- emails went out) and profiles.remind_next_steps (its grant goes with it).
-- Nothing else was changed by that migration, so nothing else is put back.
--
-- Take NEXT_STEP_EMAILS out of Vercel and redeploy FIRST: with it on, Home
-- calls record_next_step and Reminder settings reads remind_next_steps.
-- Safe to run again.

drop function if exists public.claim_next_step_emails(int, text[]);
drop function if exists public.mark_next_step_email_sent(uuid);
drop function if exists public.release_next_step_email(uuid);
drop function if exists public.record_next_step(text);

drop table if exists public.next_step_emails;

alter table public.profiles drop column if exists remind_next_steps;

notify pgrst, 'reload schema';
