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
--    payer, a SHA-256 hash (web/src/lib/budget/recurring.ts): never a name, an
--    amount, a date or a bank line. No never asks about that payer again and
--    is never counted.
--
-- Who reads and writes:
-- - A student reads only their own rows (row level security), and writes
--   only through save_least_income(cents) and save_paycheck_answer(key,
--   answer), which act on auth.uid() only, as save_safe_to_spend_answers does.
--   Neither saves anything for a student with no linked bank.
-- - Both go with the bank data: deleted with bank_links (the last bank
--   disconnected, or the account deleted). paycheck_answers is also cleared
--   when any one bank is disconnected: a payer key is made from the account
--   the pay landed in, so a key from a bank that is gone means nothing (the
--   questions are asked again from the banks left, as needed). The least the
--   student makes is their own answer and stays, like bill_coverage.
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
  answer text not null check (answer in ('yes', 'no', 'weekly', 'biweekly', 'semimonthly', 'monthly', 'not_sure')),
  answered_at timestamptz not null default now(),
  primary key (student_id, payer_key)
);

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

-- Saves the caller's "least you're sure you'll make in a month", replacing
-- what was there. False when the caller has no linked bank (nothing saved).
-- An amount outside $0 to $100,000 is refused (22023). Takes the student's
-- bank lock first, so it never races a disconnect.
create or replace function public.save_least_income(p_least_monthly_cents bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := auth.uid();
begin
  if v_student is null then
    raise exception 'sign in first' using errcode = '42501';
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

revoke execute on function public.save_least_income(bigint) from public, anon;
grant execute on function public.save_least_income(bigint) to authenticated;

-- Saves the caller's answer about one payer, replacing an earlier one. False
-- when the caller has no linked bank. A key that is not a SHA-256 hash or an
-- answer not listed is refused (22023); past 200 payers a student, a new one
-- is refused (54000), so no student can fill the table.
create or replace function public.save_paycheck_answer(p_payer_key text, p_answer text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := auth.uid();
begin
  if v_student is null then
    raise exception 'sign in first' using errcode = '42501';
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
  if not exists (select 1 from public.paycheck_answers where student_id = v_student and payer_key = p_payer_key)
    and (select count(*) from public.paycheck_answers where student_id = v_student) >= 200 then
    raise exception 'too many answers' using errcode = '54000';
  end if;
  insert into public.paycheck_answers (student_id, payer_key, answer, answered_at)
  values (v_student, p_payer_key, p_answer, now())
  on conflict (student_id, payer_key) do update set answer = excluded.answer, answered_at = excluded.answered_at;
  return true;
end;
$$;

revoke execute on function public.save_paycheck_answer(text, text) from public, anon;
grant execute on function public.save_paycheck_answer(text, text) to authenticated;

-- One bank disconnected: its payer keys mean nothing now, so the answers
-- about payers go. (The last bank takes bank_links, and the cascade above
-- takes both tables' rows.)
create or replace function public.forget_paycheck_answers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.paycheck_answers where student_id = old.student_id;
  return old;
end;
$$;

revoke execute on function public.forget_paycheck_answers() from public, anon, authenticated;

drop trigger if exists bank_items_forget_paycheck_answers on public.bank_items;
create trigger bank_items_forget_paycheck_answers
  after delete on public.bank_items
  for each row execute function public.forget_paycheck_answers();
