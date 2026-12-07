-- Created with Claude Code (2026-12-07). Safe to spend v2.1, phase 3 (Ben
-- approved section 3 of the proposal, Dec 7): two answers a student gives
-- about their income, so the number is honest about uncertain pay.
--
-- 1. income_answers: "What's the least you're sure you'll make in a month?",
--    asked when money comes in with no schedule (gig payouts, tips, family
--    money now and then, cash). One row a student. Safe to spend counts it as
--    the month's income when no paycheck on a schedule is found
--    (web/src/lib/safe-to-spend/plan.ts, step 10). The app keeps it at or
--    under the student's 3-month average before saving (the database cannot
--    see that average); it is the student's own answer, like bill_coverage.
-- 2. paycheck_answers: "Is this your paycheck?" after 2 deposits from one
--    payer with a payroll cue (yes or no), and "New job? How often are you
--    paid?" after 1 (weekly, biweekly, semimonthly, monthly or not_sure).
--    One row a student and payer. payer_key is the detector's own key for the
--    payer, an HMAC-SHA256 of the payer's identity with a server secret
--    derived from PLAID_TOKEN_KEY (web/src/lib/budget/recurring.ts, payerKey;
--    Dec 8: a plain SHA-256 could be confirmed by hashing guesses): never a
--    name, an amount, a date or a bank line. No never asks about that payer
--    again and is never counted, until the student undoes it (Profile,
--    "Paychecks you answered", delete_paycheck_answer_as). bank_id is the
--    bank the payer's pay lands in (bank_items.id, the app's own id for a linked bank, never
--    Plaid's item id or an account number): disconnecting that bank deletes
--    its answers and no others (audit, Dec 8: one bank's disconnect cleared
--    every bank's answers). Null when the bank could not be told (an account
--    saved before account ids were kept): such an answer goes with the last
--    bank. A key is made from the account the pay lands in, so linking a bank
--    again (new account ids) asks again.
--
-- Who reads and writes:
-- - A student reads only their own rows (row level security), and never
--   writes them. Only the server does, through save_least_income_as,
--   save_paycheck_answer_as and delete_paycheck_answer_as: service role
--   only, called with the id of the student in the verified session, as
--   save_bank_link_as is (audit, Dec 8: with the student's own session the
--   API's checks could be skipped by calling the functions directly: the
--   3-month average cap on the least, and payer keys taken from the current
--   reading). PUT /safe-to-spend/income, PUT /safe-to-spend/paychecks and
--   DELETE /safe-to-spend/paychecks/{key} check first, then call them.
--   Neither save saves anything for a student with no linked bank.
-- - Both go with the bank data: deleted with bank_links (the last bank
--   disconnected, or the account deleted). A paycheck answer also goes with
--   its own bank (bank_id, on delete cascade); the answers about the banks
--   left stay. The least the student makes is their own answer and stays,
--   like bill_coverage.
--
-- The app works without this migration: a missing table reads as no answers
-- and no question is shown (it could not be saved), so safe to spend is
-- exactly as before.
-- Safe to run again. Undo: supabase/rollbacks/20261207130000_income_answers.down.sql.

create table if not exists public.income_answers (
  student_id uuid primary key references public.bank_links (student_id) on delete cascade,
  -- Whole cents a month, $0 to $100,000 (MAX_MONTHLY_CENTS in compute.ts).
  least_monthly_cents bigint not null check (least_monthly_cents between 0 and 10000000),
  updated_at timestamptz not null default now()
);

create table if not exists public.paycheck_answers (
  student_id uuid not null references public.bank_links (student_id) on delete cascade,
  payer_key text not null check (payer_key ~ '^[0-9a-f]{64}$'),
  bank_id uuid references public.bank_items (id) on delete cascade,
  answer text not null check (answer in ('yes', 'no', 'weekly', 'biweekly', 'semimonthly', 'monthly', 'not_sure')),
  answered_at timestamptz not null default now(),
  primary key (student_id, payer_key)
);
-- A local stack that ran an earlier version of this file has no bank_id yet.
alter table public.paycheck_answers add column if not exists bank_id uuid references public.bank_items (id) on delete cascade;
-- A bank's disconnect finds its answers by this.
create index if not exists paycheck_answers_bank_id on public.paycheck_answers (bank_id);

-- Supabase's default privileges give anon and authenticated every privilege
-- on new tables in public. Take them back so the grants below are the only ones.
revoke all on table public.income_answers from public, anon, authenticated;
revoke all on table public.paycheck_answers from public, anon, authenticated;
grant select on table public.income_answers to authenticated;
grant select on table public.paycheck_answers to authenticated;

alter table public.income_answers enable row level security;
drop policy if exists "Students can read their own income answer" on public.income_answers;
create policy "Students can read their own income answer"
  on public.income_answers for select to authenticated
  using ((select auth.uid()) = student_id);

alter table public.paycheck_answers enable row level security;
drop policy if exists "Students can read their own paycheck answers" on public.paycheck_answers;
create policy "Students can read their own paycheck answers"
  on public.paycheck_answers for select to authenticated
  using ((select auth.uid()) = student_id);

-- An earlier version of this file (never applied anywhere hosted) let a
-- signed-in student call the saves directly, and cleared every answer when
-- any bank went.
drop trigger if exists bank_items_forget_paycheck_answers on public.bank_items;
drop function if exists public.forget_paycheck_answers();
drop function if exists public.save_least_income(bigint);
drop function if exists public.save_paycheck_answer(text, text);
drop function if exists public.save_paycheck_answer(text, text, uuid);
drop function if exists public.delete_paycheck_answer(text);

-- Saves a student's "least you're sure you'll make in a month", replacing
-- what was there. False when the student has no linked bank (nothing saved).
-- An amount outside $0 to $100,000 is refused (22023); the cap at their
-- 3-month average is the server's, checked before the call. Takes the
-- student's bank lock first, so it never races a disconnect.
create or replace function public.save_least_income_as(p_student_id uuid, p_least_monthly_cents bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := p_student_id;
begin
  if v_student is null then
    raise exception 'a student is required' using errcode = '22023';
  end if;
  if p_least_monthly_cents is null or p_least_monthly_cents < 0 or p_least_monthly_cents > 10000000 then
    raise exception 'the amount must be $0 to $100,000' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('disconnect_bank_link:' || v_student::text, 0));
  if not exists (select 1 from public.bank_links where student_id = v_student) then
    return false;
  end if;
  insert into public.income_answers (student_id, least_monthly_cents, updated_at)
  values (v_student, p_least_monthly_cents, now())
  on conflict (student_id) do update set least_monthly_cents = excluded.least_monthly_cents, updated_at = excluded.updated_at;
  return true;
end;
$$;

revoke execute on function public.save_least_income_as(uuid, bigint) from public, anon, authenticated;
grant execute on function public.save_least_income_as(uuid, bigint) to service_role;

-- Saves a student's answer about one payer, with the bank its pay lands in,
-- replacing an earlier one. False when the student has no linked bank. A
-- key that is not 64 hex characters, an answer not listed, or a bank that
-- is not the student's is refused (22023); past 200 payers a student, a new
-- one is refused (54000), so no student can fill the table. The server
-- passes only the key of the payer it asked about now.
create or replace function public.save_paycheck_answer_as(p_student_id uuid, p_payer_key text, p_answer text, p_bank_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := p_student_id;
begin
  if v_student is null then
    raise exception 'a student is required' using errcode = '22023';
  end if;
  if p_payer_key is null or p_payer_key !~ '^[0-9a-f]{64}$' then
    raise exception 'unknown payer' using errcode = '22023';
  end if;
  if p_answer is null or p_answer not in ('yes', 'no', 'weekly', 'biweekly', 'semimonthly', 'monthly', 'not_sure') then
    raise exception 'unknown answer' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('disconnect_bank_link:' || v_student::text, 0));
  if not exists (select 1 from public.bank_links where student_id = v_student) then
    return false;
  end if;
  if p_bank_id is not null and not exists (select 1 from public.bank_items where id = p_bank_id and student_id = v_student) then
    raise exception 'unknown bank' using errcode = '22023';
  end if;
  if not exists (select 1 from public.paycheck_answers where student_id = v_student and payer_key = p_payer_key)
    and (select count(*) from public.paycheck_answers where student_id = v_student) >= 200 then
    raise exception 'too many answers' using errcode = '54000';
  end if;
  insert into public.paycheck_answers (student_id, payer_key, bank_id, answer, answered_at)
  values (v_student, p_payer_key, p_bank_id, p_answer, now())
  on conflict (student_id, payer_key) do update set bank_id = excluded.bank_id, answer = excluded.answer, answered_at = excluded.answered_at;
  return true;
end;
$$;

revoke execute on function public.save_paycheck_answer_as(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.save_paycheck_answer_as(uuid, text, text, uuid) to service_role;

-- Undoes a student's answer about one payer (Profile, "Paychecks you
-- answered"; audit, Dec 8: a No was forever): the payer may be asked about
-- and counted again. True when an answer was deleted. A key that is not 64
-- hex characters is refused (22023).
create or replace function public.delete_paycheck_answer_as(p_student_id uuid, p_payer_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := p_student_id;
  v_deleted integer;
begin
  if v_student is null then
    raise exception 'a student is required' using errcode = '22023';
  end if;
  if p_payer_key is null or p_payer_key !~ '^[0-9a-f]{64}$' then
    raise exception 'unknown payer' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('disconnect_bank_link:' || v_student::text, 0));
  delete from public.paycheck_answers where student_id = v_student and payer_key = p_payer_key;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke execute on function public.delete_paycheck_answer_as(uuid, text) from public, anon, authenticated;
grant execute on function public.delete_paycheck_answer_as(uuid, text) to service_role;
