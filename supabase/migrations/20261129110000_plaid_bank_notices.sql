-- Verified Plaid Item/Transactions notices, applied only by the server.
alter table public.bank_links add column if not exists bank_update_at timestamptz;
create or replace function public.apply_plaid_bank_notice(p_item_id text,p_notice text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_notice is null or p_notice not in ('updates','reconnect','relink') then raise exception 'invalid bank notice'; end if;
  update public.bank_links b set bank_update_at = clock_timestamp(),
    status = case when p_notice='relink' or b.status='relink_needed' then 'relink_needed'
      when p_notice='reconnect' then 'reconnect_needed' else b.status end
  where b.student_id = (select i.student_id from plaid.items i where i.item_id=p_item_id);
end;
$$;
revoke execute on function public.apply_plaid_bank_notice(text,text) from public,anon,authenticated;
grant execute on function public.apply_plaid_bank_notice(text,text) to service_role;
create or replace function public.clear_bank_update_notice(p_seen_at timestamptz)
returns void language sql security definer set search_path = '' as $$
  update public.bank_links set bank_update_at=null
  where student_id=auth.uid() and bank_update_at=p_seen_at and status='active';
$$;
revoke execute on function public.clear_bank_update_notice(timestamptz) from public,anon;
grant execute on function public.clear_bank_update_notice(timestamptz) to authenticated;
