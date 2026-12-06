-- Created with Claude Code (2026-12-06). Undoes
-- 20261206120100_pgaudit_plaid_reads.sql: stops the audit logging and drops
-- its role. Logs already written stay in the Postgres logs. The pgaudit
-- extension stays installed (harmless with nothing set); drop it by hand with
-- `drop extension pgaudit;` if nothing else uses it. Safe to run again.
alter role postgres reset pgaudit.role;
alter role postgres reset pgaudit.log_parameter;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'cense_analytics') then
    execute 'alter role cense_analytics reset pgaudit.role';
    execute 'alter role cense_analytics reset pgaudit.log';
    execute 'alter role cense_analytics reset pgaudit.log_parameter';
  end if;
  if exists (select 1 from pg_roles where rolname = 'cense_audit_reads') then
    execute 'alter default privileges in schema plaid revoke select on tables from cense_audit_reads';
    execute 'drop owned by cense_audit_reads';
    execute 'drop role cense_audit_reads';
  end if;
end
$$;
