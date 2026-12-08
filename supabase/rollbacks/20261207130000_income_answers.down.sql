-- Created with Claude Code (2026-12-07). Undoes 20261207130000_income_answers.sql:
-- the three server-only functions and the two tables, with the students'
-- answers in them (an earlier version's trigger and student-callable saves
-- too, if present). The app keeps working without them: no income question is
-- shown, and safe to spend counts no answered income, as before.

drop trigger if exists bank_items_forget_paycheck_answers on public.bank_items;
drop function if exists public.forget_paycheck_answers();
drop function if exists public.save_paycheck_answer(text, text);
drop function if exists public.delete_paycheck_answer(text);
drop function if exists public.save_paycheck_answer(text, text, uuid);
drop function if exists public.save_least_income(bigint);
drop function if exists public.delete_paycheck_answer_as(uuid, text);
drop function if exists public.save_paycheck_answer_as(uuid, text, text, uuid);
drop function if exists public.save_least_income_as(uuid, bigint);
drop table if exists public.paycheck_answers;
drop table if exists public.income_answers;
