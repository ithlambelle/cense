-- Optional day for ongoing groceries and transport. No rows are changed.
-- Apply to the verified preview database before exercising student-money saves.
-- Rent and phone still require a day; tuition/non-payer rows still forbid one.
begin;
alter table public.bill_coverage drop constraint if exists bill_coverage_due_day_when_paying;
alter table public.bill_coverage add constraint bill_coverage_due_day_when_paying check (
  case
    when covered_by not in ('me', 'split') or bill = 'tuition' then due_day is null
    when bill in ('groceries', 'car') then true
    else due_day is not null
  end
);
commit;
