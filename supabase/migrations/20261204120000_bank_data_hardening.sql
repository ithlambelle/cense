-- Created with Claude Code (2026-12-04). Bank data hardening (US-14
-- follow-up, after #135 and #181): only the server saves transactions, and
-- long digit runs such as account numbers never reach the database.
--
-- Why: until now apply_plaid_transactions_sync() was granted to every
-- signed-in student, so anyone with the app's public key and their own
-- session could call it directly and write made-up transactions into their
-- own history (never anyone else's: the function only writes rows for
-- auth.uid()). Safe to spend, This month and card matches read those rows, so
-- only rows that came from Plaid through our server should be there. Bank
-- descriptions also sometimes carry account or reference numbers
-- ("ACH DEBIT 004417839921"); we have no use for them, so we do not keep them.
--
-- What this does:
-- 1. plaid.mask_digit_runs(text): any number of 6 or more digits keeps only
--    its last 4. Groups of 3 or more digits joined by one space or dash
--    ("4111 1111 1111 1111", "0044-1783-9921") count as one number, and
--    full-width digits count as digits. The number becomes "…9921" (U+2026),
--    or just "9921" right after a letter, digit, "_", "*" or "#" (so
--    "TO X123456789" becomes "TO X6789"). Shorter runs (ZIP codes, store
--    numbers, dashed dates) are untouched; a compact date such as 20261204 is
--    masked like any other 8-digit number. Masking twice changes nothing, and
--    the result is never longer than the input.
--    Why this form: the income and spending rules (plaid.names_own_account,
--    is_income, is_spending, payment_app_of, is_cash_out, and
--    web/src/lib/budget/recurring.ts) read "to/from" followed by x, * or #
--    and a digit as the student's own account, and word boundaries next to
--    letters. "…" is not a letter, digit, "*" or "#", and is only written
--    where a non-word character already stood before the number, so masked
--    text classifies exactly like the original (checked in
--    supabase/tests/database/plaid_transactions.test.sql). An earlier
--    "****9921" form read as an own account and dropped payroll from income.
-- 2. public.apply_plaid_transactions_sync_as(student, ...): the same save as
--    apply_plaid_transactions_sync() (20261203120000, cap 100,000), for the
--    student the server names, masking merchant, description and other party
--    before cutting them to their column's length, so no cut leaves the first
--    digits of a number and masking can never break a length check (a check
--    failing would refuse every later sync for that student).
--    Only the service role may call it; the app calls it from the server
--    after checking the student's session (web/src/lib/plaid/transactions.ts).
-- 3. Rows already saved are masked once, and cut to fit as in 2.
--
-- Expand, then contract (Dec 5, after Mabelle's review of #190): this file
-- only adds, so it can be pasted while the app before this change is still
-- serving, before or after this PR merges. That app saves transactions with
-- the student's own session through apply_plaid_transactions_sync(), which
-- this file leaves granted. Closing that path is the contract step,
-- 20261205110000_bank_data_hardening_contract.sql: it takes execute away
-- from signed-in students and masks any row the old path saved in between.
-- Paste the contract only once this PR's app is live.
-- Order: this file (cense-preview first, then production), merge, wait for
-- the deploy, then the contract file. Until this runs, the new app falls back
-- to the old function, so linking keeps working.
-- Safe to run again, also after the multi-bank migration (20261204150000):
-- once plaid.transactions has item_id, step 2 is skipped, because that
-- migration replaces apply_plaid_transactions_sync_as with the version that
-- saves item_id and putting this one back would break every sync.
-- Undo: supabase/rollbacks/20261204120000_bank_data_hardening.down.sql.

-- The three passes: join digit groups into one number, then mask a number
-- after a non-word character (or at the start) as "…" and its last 4, then
-- any number left (after a letter, digit, "_", "*" or "#") as its last 4.
create or replace function plaid.mask_digit_runs(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
    regexp_replace(
      regexp_replace(p_text, '([0-9０-９]{3,})[ -](?=[0-9０-９]{3,})', '\1', 'g'),
      '(^|[^[:alnum:]_*#])[0-9０-９]{2,}([0-9０-９]{4})', '\1…\2', 'g'),
    '[0-9０-９]{2,}([0-9０-９]{4})', '\1', 'g')
$$;

revoke execute on function plaid.mask_digit_runs(text) from public, anon, authenticated;

-- Skipped once the multi-bank migration (20261204150000) is in: it adds
-- plaid.transactions.item_id and its own version of this function, which this
-- one (no item_id) would overwrite and break.
do $guard$
begin
  if exists (select 1 from pg_attribute
             where attrelid = 'plaid.transactions'::regclass and attname = 'item_id' and not attisdropped) then
    raise notice 'multi-bank is in: apply_plaid_transactions_sync_as left as it is';
    return;
  end if;
  execute $fn$
  create or replace function public.apply_plaid_transactions_sync_as(
    p_student_id uuid,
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
  as $body$
  declare
    v_student uuid := p_student_id;
    v_item text;
    v_cursor text;
    v_kept integer;
  begin
    if v_student is null then
      raise exception 'no student' using errcode = '28000';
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
      x.category, x.category_detailed, nullif(left(plaid.mask_digit_runs(x.merchant_name), 100), ''),
      nullif(left(plaid.mask_digit_runs(x.description), 200), ''),
      case when x.payment_app in ('venmo', 'zelle', 'cash_app', 'paypal', 'apple_cash') then x.payment_app end,
      nullif(left(plaid.mask_digit_runs(x.counterparty_name), 100), ''), nullif(left(x.location_city, 100), ''), nullif(left(x.location_state, 50), '')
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
  $body$
  $fn$;
end
$guard$;

revoke execute on function public.apply_plaid_transactions_sync_as(uuid, text, text, jsonb, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.apply_plaid_transactions_sync_as(uuid, text, text, jsonb, jsonb, jsonb, text) to service_role;

update plaid.transactions
set merchant_name = left(plaid.mask_digit_runs(merchant_name), 100),
    description = left(plaid.mask_digit_runs(description), 200),
    counterparty_name = left(plaid.mask_digit_runs(counterparty_name), 100)
where merchant_name is distinct from plaid.mask_digit_runs(merchant_name)
   or description is distinct from plaid.mask_digit_runs(description)
   or counterparty_name is distinct from plaid.mask_digit_runs(counterparty_name);
