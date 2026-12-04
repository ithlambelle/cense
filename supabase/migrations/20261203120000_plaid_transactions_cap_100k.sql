-- Created with Claude Code (2026-12-03). Raise the transactions kept per
-- student from 10,000 to 100,000, so the cap is an abuse guard no real
-- student reaches, not a storage limit.
--
-- Why (Ben, Dec 3): since 20261119000000 transactions are kept for as long as
-- the bank stays linked, with no delete by age, so the 10,000-row cap became
-- a lifetime ceiling. A student who reached it would have every later sync
-- refused (54000), saving nothing, for good. Students make about 2 to 5
-- transactions a day, a few thousand rows over two years; 100,000 is decades
-- of that. The app reads up to 200 pages of 500 (MAX_SYNC_PAGES in
-- web/src/lib/plaid/transactions.ts) and reports to the team if either cap is
-- ever reached.
--
-- What this does: apply_plaid_transactions_sync() is the same as in
-- 20261119000000, except the cap is 100,000. Nothing is deleted and no table
-- changes.
--
-- Applied by hand in the Supabase SQL editor after
-- 20261119000000_plaid_transactions_two_years.sql (it needs that file's three
-- columns): cense-preview first, then production. Either order with the app
-- is safe. Safe to run again.
-- Undo: supabase/rollbacks/20261203120000_plaid_transactions_cap_100k.down.sql.

create or replace function public.apply_plaid_transactions_sync(
  p_item_id text,
  p_start_cursor text,
  p_added jsonb,
  p_modified jsonb,
  p_removed jsonb,
  p_cursor text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := auth.uid();
  v_item text;
  v_cursor text;
  v_kept integer;
begin
  if v_student is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  -- held until the end, so a disconnect cannot land halfway through, and two
  -- syncs for the same student check the cursor and count rows one at a time
  select i.item_id, i.transactions_cursor into v_item, v_cursor
  from plaid.items i where i.student_id = v_student for update;
  if not found or v_item is distinct from p_item_id then
    return false;
  end if;
  if nullif(v_cursor, '') is distinct from nullif(p_start_cursor, '') then
    return false;
  end if;

  insert into plaid.transactions as t
    (student_id, transaction_id, account_id, posted_on, amount_cents, pending, category, category_detailed, merchant_name,
     description, payment_app, counterparty_name, location_city, location_state)
  select distinct on (x.transaction_id)
    v_student, x.transaction_id, x.account_id, x.posted_on, x.amount_cents, coalesce(x.pending, false),
    x.category, x.category_detailed, nullif(left(x.merchant_name, 100), ''),
    nullif(left(x.description, 200), ''),
    case when x.payment_app in ('venmo', 'zelle', 'cash_app', 'paypal', 'apple_cash') then x.payment_app end,
    nullif(left(x.counterparty_name, 100), ''), nullif(left(x.location_city, 100), ''), nullif(left(x.location_state, 50), '')
  from (
    select r.*, 1 as source, e.ord
    from jsonb_array_elements(coalesce(p_added, '[]'::jsonb)) with ordinality as e(item, ord),
      jsonb_to_record(e.item) as r(transaction_id text, account_id text, posted_on date, amount_cents bigint,
        pending boolean, category text, category_detailed text, merchant_name text, description text, payment_app text,
        counterparty_name text, location_city text, location_state text)
    union all
    select r.*, 2 as source, e.ord
    from jsonb_array_elements(coalesce(p_modified, '[]'::jsonb)) with ordinality as e(item, ord),
      jsonb_to_record(e.item) as r(transaction_id text, account_id text, posted_on date, amount_cents bigint,
        pending boolean, category text, category_detailed text, merchant_name text, description text, payment_app text,
        counterparty_name text, location_city text, location_state text)
  ) x
  order by x.transaction_id, x.source desc, x.ord desc
  on conflict (student_id, transaction_id) do update set
    account_id = excluded.account_id,
    posted_on = excluded.posted_on,
    amount_cents = excluded.amount_cents,
    pending = excluded.pending,
    category = excluded.category,
    category_detailed = excluded.category_detailed,
    merchant_name = excluded.merchant_name,
    -- an older app that sends no description never wipes one already saved
    description = coalesce(excluded.description, t.description),
    payment_app = coalesce(excluded.payment_app, t.payment_app),
    -- the same for the other party and the place, until the app sends them
    counterparty_name = coalesce(excluded.counterparty_name, t.counterparty_name),
    location_city = coalesce(excluded.location_city, t.location_city),
    location_state = coalesce(excluded.location_state, t.location_state);

  delete from plaid.transactions t
  where t.student_id = v_student
    and t.transaction_id in (select jsonb_array_elements_text(coalesce(p_removed, '[]'::jsonb)));

  -- counted after the removals, so ids sent again (already kept) never count twice
  select count(*) into v_kept from plaid.transactions where student_id = v_student;
  if v_kept > 100000 then
    raise exception 'too many transactions kept' using errcode = '54000';
  end if;

  update plaid.items
  set transactions_cursor = p_cursor, transactions_synced_at = now()
  where student_id = v_student and item_id = p_item_id;
  return true;
end;
$$;

revoke execute on function public.apply_plaid_transactions_sync(text, text, jsonb, jsonb, jsonb, text) from public, anon;
grant execute on function public.apply_plaid_transactions_sync(text, text, jsonb, jsonb, jsonb, text) to authenticated;
