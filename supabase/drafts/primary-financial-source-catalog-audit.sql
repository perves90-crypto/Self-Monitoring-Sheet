-- PRIMARY FINANCIAL BALANCE SOURCE RECONCILIATION — CATALOG INVENTORY
-- READ-ONLY catalog audit. No business rows are read and no data is modified.
-- Run only inside BEGIN READ ONLY using a least-privilege audit role.
--
-- Goal: discover actual financial source candidates; do not treat a table name,
-- column name, or Supply Chain deposit record as proof of Primary spendable funds.
-- Catalog patterns are deliberately broad and require human review.

-- 1) Candidate relations and their actual schema/type.
select
  n.nspname as schema_name,
  c.relname as relation_name,
  case c.relkind
    when 'r' then 'table'
    when 'p' then 'partitioned_table'
    when 'v' then 'view'
    when 'm' then 'materialized_view'
    when 'f' then 'foreign_table'
    else c.relkind::text
  end as relation_type,
  pg_get_userbyid(c.relowner) as owner_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname not in ('pg_catalog','information_schema','auth','storage','realtime','graphql','vault','extensions')
  and (
    c.relname ~* '(credit|advance|payment|collection|deposit|ledger|account|balance|receipt|invoice|financial|opening|adjustment|bank|transaction)'
    or c.relname like 'primary_%'
  )
order by n.nspname, c.relname;

-- 2) Actual columns/types/defaults for candidate relations.
select
  c.table_schema,
  c.table_name,
  c.ordinal_position,
  c.column_name,
  c.data_type,
  c.udt_name,
  c.numeric_precision,
  c.numeric_scale,
  c.is_nullable,
  c.column_default
from information_schema.columns c
where c.table_schema not in ('pg_catalog','information_schema','auth','storage','realtime','graphql','vault','extensions')
  and (
    c.table_name ~* '(credit|advance|payment|collection|deposit|ledger|account|balance|receipt|invoice|financial|opening|adjustment|bank|transaction)'
    or c.table_name like 'primary_%'
  )
order by c.table_schema, c.table_name, c.ordinal_position;

-- 3) Keys/checks/FKs on candidate financial relations.
select
  ns.nspname as schema_name,
  tbl.relname as table_name,
  con.conname as constraint_name,
  case con.contype when 'p' then 'PRIMARY KEY' when 'u' then 'UNIQUE'
    when 'f' then 'FOREIGN KEY' when 'c' then 'CHECK' else con.contype::text end as constraint_type,
  pg_get_constraintdef(con.oid, true) as definition,
  con.convalidated as is_validated
from pg_constraint con
join pg_class tbl on tbl.oid = con.conrelid
join pg_namespace ns on ns.oid = tbl.relnamespace
where ns.nspname not in ('pg_catalog','information_schema','auth','storage','realtime','graphql','vault','extensions')
  and (tbl.relname ~* '(credit|advance|payment|collection|deposit|ledger|account|balance|receipt|invoice|financial|opening|adjustment|bank|transaction)'
       or tbl.relname like 'primary_%')
order by ns.nspname, tbl.relname, con.contype, con.conname;

-- 4) Triggers on candidate financial relations (immutability/posting controls).
select
  ns.nspname as schema_name,
  tbl.relname as table_name,
  trg.tgname as trigger_name,
  pg_get_triggerdef(trg.oid, true) as trigger_definition,
  trg.tgenabled as enabled_state
from pg_trigger trg
join pg_class tbl on tbl.oid = trg.tgrelid
join pg_namespace ns on ns.oid = tbl.relnamespace
where not trg.tgisinternal
  and ns.nspname not in ('pg_catalog','information_schema','auth','storage','realtime','graphql','vault','extensions')
  and (tbl.relname ~* '(credit|advance|payment|collection|deposit|ledger|account|balance|receipt|invoice|financial|opening|adjustment|bank|transaction)'
       or tbl.relname like 'primary_%')
order by ns.nspname, tbl.relname, trg.tgname;

-- 5) Candidate server routines. Names/signatures only; source bodies are not exposed.
select
  n.nspname as schema_name,
  p.proname as routine_name,
  pg_get_function_identity_arguments(p.oid) as identity_arguments,
  pg_get_userbyid(p.proowner) as owner_name,
  p.prosecdef as security_definer,
  p.provolatile as volatility,
  p.prokind as routine_kind
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname not in ('pg_catalog','information_schema','auth','storage','realtime','graphql','vault','extensions')
  and p.proname ~* '(credit|advance|payment|collection|deposit|ledger|account|balance|receipt|invoice|financial|opening|adjustment|bank|transaction|post|reconcile)'
order by n.nspname, p.proname, identity_arguments;

-- 6) RLS policies on candidate financial relations.
select
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
from pg_policies
where schemaname not in ('pg_catalog','information_schema','auth','storage','realtime','graphql','vault','extensions')
  and (tablename ~* '(credit|advance|payment|collection|deposit|ledger|account|balance|receipt|invoice|financial|opening|adjustment|bank|transaction)'
       or tablename like 'primary_%')
order by schemaname, tablename, policyname;

-- 7) Column-level/table-level grants for candidate financial relations.
-- Interpret carefully: inherited roles and service credentials may affect effective access.
select
  table_schema,
  table_name,
  grantee,
  privilege_type,
  is_grantable
from information_schema.role_table_grants
where table_schema not in ('pg_catalog','information_schema','auth','storage','realtime','graphql','vault','extensions')
  and (table_name ~* '(credit|advance|payment|collection|deposit|ledger|account|balance|receipt|invoice|financial|opening|adjustment|bank|transaction)'
       or table_name like 'primary_%')
order by table_schema, table_name, grantee, privilege_type;

-- REVIEW LIMITATIONS:
-- * Pattern search can miss differently named systems and include false positives.
-- * This inventory does not read account balances, payment evidence or source files.
-- * It cannot prove completeness of external integrations, bank feeds or service-role writers.
-- * A candidate source is authoritative only after Finance owner confirms its accounting
--   meaning, tenant/Distributor mapping, posting lifecycle, reconciliation and audit trail.
-- * Never add multiple sources together until overlap/double-count rules are evidenced.
-- * No Primary account should be activated and no order should be submitted from this audit.
