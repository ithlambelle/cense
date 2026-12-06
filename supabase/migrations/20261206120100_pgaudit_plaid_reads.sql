-- Created with Claude Code (2026-12-06). Logs reads of the plaid tables by
-- the admin role and the analytics role (security process, Ben, Dec 5), with
-- pgaudit.
--
-- Object logging: cense_audit_reads is a role that cannot log in and is
-- granted to no one. Its only job is to name what gets logged. pgaudit logs
-- any select on a table cense_audit_reads can select, here every table in
-- the plaid schema, now and later (default privileges).
--
-- Who is logged: sessions that log in as postgres (the SQL editor, the
-- dashboard, migrations) and as cense_analytics
-- (20261206120000_analytics_readonly_role.sql). The setting is per login
-- role, and SET ROLE does not change it, so the app's own requests (through
-- authenticator as anon, authenticated or service_role) are not logged.
-- cense_analytics also gets session logging of every read it does, since it
-- should only ever read the analytics views; a read of anything else is
-- refused by grants, and the refusal shows in the Postgres logs.
--
-- Logs go to the Postgres logs (dashboard: Logs, Postgres), with an AUDIT:
-- prefix. Retention is the plan's log retention.
--
-- Applied by hand in the Supabase SQL editor after
-- 20261206120000_analytics_readonly_role.sql: cense-preview first, then
-- production. Open a new SQL editor tab afterwards: role settings apply to
-- new sessions. Safe to run again. Undo:
-- supabase/rollbacks/20261206120100_pgaudit_plaid_reads.down.sql.

create extension if not exists pgaudit;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'cense_audit_reads') then
    create role cense_audit_reads nologin noinherit;
  end if;
end
$$;

-- What is logged: reads of every plaid table, including tables added later.
grant usage on schema plaid to cense_audit_reads;
grant select on all tables in schema plaid to cense_audit_reads;
alter default privileges in schema plaid grant select on tables to cense_audit_reads;

-- Who is logged.
alter role postgres set pgaudit.role = 'cense_audit_reads';
alter role cense_analytics set pgaudit.role = 'cense_audit_reads';
alter role cense_analytics set pgaudit.log = 'read';
-- Each log line names the table and leaves out the statement's parameters.
alter role postgres set pgaudit.log_parameter = off;
alter role cense_analytics set pgaudit.log_parameter = off;
