-- No automatic data rewrite: abort if newer ongoing-expense rows exist.
-- Keep this migration until the student explicitly assigns days to those rows.
begin;
do $$ begin
  if exists (select 1 from public.bill_coverage where covered_by in ('me','split') and bill in ('groceries','car') and due_day is null) then
    raise exception 'Ongoing expense rows must be reviewed before restoring the required-day constraint';
  end if;
end $$;
alter table public.bill_coverage drop constraint if exists bill_coverage_due_day_when_paying;
alter table public.bill_coverage add constraint bill_coverage_due_day_when_paying
  check (((covered_by in ('me', 'split')) and bill <> 'tuition') = (due_day is not null));
commit;
