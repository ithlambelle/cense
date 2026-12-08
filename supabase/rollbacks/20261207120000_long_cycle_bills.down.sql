-- Created with Claude Code (2026-12-07). Undoes 20261207120000_long_cycle_bills.sql:
-- the paging read, the trigger, the two functions and the table (the saved
-- bills are only a reading of the transactions, which stay). The app keeps
-- working without them: safe to spend then counts no bills every few months,
-- and reads transactions with my_recent_transactions, as before.

drop function if exists public.my_recent_transactions_page(integer, date, text);
drop trigger if exists bank_items_forget_long_cycle_bills on public.bank_items;
drop function if exists public.forget_long_cycle_bills();
drop function if exists public.save_long_cycle_bills(uuid, jsonb);
drop table if exists public.long_cycle_bills;
