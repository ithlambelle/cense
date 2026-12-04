-- Roll back only after reverting the app. Preserve existing continuous
-- answers by translating them back to the legacy day-31 representation.
drop function if exists public.initialize_safe_to_spend_answers(jsonb, bigint, timestamptz);
update public.bill_coverage set due_day = 31 where covered_by in ('me', 'split') and bill in ('groceries', 'car') and due_day is null;
alter table public.bill_coverage drop constraint if exists bill_coverage_due_day_when_paying;
alter table public.bill_coverage add constraint bill_coverage_due_day_when_paying
  check (((covered_by in ('me', 'split')) and bill <> 'tuition') = (due_day is not null));
