-- Initial bank findings must not replace manual answers, even across tabs.
-- Null due_day explicitly represents continuous groceries/car spending.
alter table public.bill_coverage drop constraint if exists bill_coverage_due_day_when_paying;
alter table public.bill_coverage add constraint bill_coverage_due_day_when_paying check (
  case when covered_by not in ('me', 'split') or bill = 'tuition' then due_day is null
       when bill in ('groceries', 'car') then true
       else due_day is not null end
);

create or replace function public.initialize_safe_to_spend_answers(p_bills jsonb, p_set_aside_cents bigint, p_linked_at timestamptz)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_link public.bank_links%rowtype;
begin
  select * into v_link from public.bank_links where student_id = auth.uid() for update;
  if not found or v_link.answered_at is not null or v_link.linked_at is distinct from p_linked_at then
    return false;
  end if;
  return public.save_safe_to_spend_answers(p_bills, p_set_aside_cents);
end;
$$;
revoke execute on function public.initialize_safe_to_spend_answers(jsonb, bigint, timestamptz) from public, anon;
grant execute on function public.initialize_safe_to_spend_answers(jsonb, bigint, timestamptz) to authenticated;
