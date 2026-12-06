-- Created with Claude Code (2026-12-06). Undoes
-- 20261206120000_analytics_readonly_role.sql: drops the analytics views and
-- the read-only role. No student data is touched. Run
-- 20261206120100_pgaudit_plaid_reads.down.sql first if that was applied.
-- Safe to run again.
drop schema if exists analytics cascade;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'cense_analytics') then
    execute 'drop owned by cense_analytics';
    execute 'drop role cense_analytics';
  end if;
end
$$;
