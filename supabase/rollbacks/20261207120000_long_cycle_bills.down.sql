-- Created with Claude Code (2026-12-07). Undoes 20261207120000_long_cycle_bills.sql:
-- the trigger, the two functions and the table (the saved bills are only a
-- reading of the transactions, which stay). The app keeps working without
-- them: safe to spend then counts no bills every few months, as before.

drop trigger if exists bank_items_forget_long_cycle_bills on public.bank_items;
drop function if exists public.forget_long_cycle_bills();
drop function if exists public.save_long_cycle_bills(uuid, jsonb);
drop table if exists public.long_cycle_bills;
