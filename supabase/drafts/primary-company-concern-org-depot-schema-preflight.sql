-- PRIMARY COMPANY / CONCERN / ORG / DEPOT SCHEMA PREFLIGHT
-- READ-ONLY CATALOG INSPECTION ONLY.
-- Safe to run against a selected target with a read-only database role.
-- Does not inspect business row values, execute dynamic SQL, or modify anything.
-- Review output before authoring any target-specific row audit.

-- 1) Which candidate relations exist?
with wanted(table_name) as (
  values
    ('companies'),
    ('concerns'),
    ('user_concern_memberships'),
    ('org_units'),
    ('supply_chain_locations'),
    ('supply_chain_distributors'),
    ('supply_chain_role_assignments'),
    ('supply_chain_depot_inventory_batches'),
    ('supply_chain_depot_inventory_ledger'),
    ('supabase_migrations')
)
select
  w.table_name,
  (c.oid is not null) as relation_exists,
  case when c.oid is not null then c.relkind end as relation_kind,
  case when c.oid is not null then n.nspname end as schema_name
from wanted w
left join pg_class c on c.relname = w.table_name
left join pg_namespace n on n.oid = c.relnamespace
where c.oid is null or n.nspname not in ('pg_catalog', 'information_schema')
order by w.table_name, schema_name;

-- 2) Actual columns and types for candidate relations.
select
  table_schema,
  table_name,
  ordinal_position,
  column_name,
  data_type,
  udt_name,
  is_nullable,
  column_default
from information_schema.columns
where table_schema not in ('pg_catalog', 'information_schema')
  and table_name in (
    'companies', 'concerns', 'user_concern_memberships', 'org_units',
    'supply_chain_locations', 'supply_chain_distributors',
    'supply_chain_role_assignments',
    'supply_chain_depot_inventory_batches',
    'supply_chain_depot_inventory_ledger'
  )
order by table_schema, table_name, ordinal_position;

-- 3) Primary/unique/foreign/check constraints touching those relations.
select
  ns.nspname as schema_name,
  tbl.relname as table_name,
  con.conname as constraint_name,
  case con.contype
    when 'p' then 'PRIMARY KEY'
    when 'u' then 'UNIQUE'
    when 'f' then 'FOREIGN KEY'
    when 'c' then 'CHECK'
    when 'x' then 'EXCLUSION'
    else con.contype::text
  end as constraint_type,
  pg_get_constraintdef(con.oid, true) as definition,
  con.convalidated as is_validated
from pg_constraint con
join pg_class tbl on tbl.oid = con.conrelid
join pg_namespace ns on ns.oid = tbl.relnamespace
where ns.nspname not in ('pg_catalog', 'information_schema')
  and tbl.relname in (
    'companies', 'concerns', 'user_concern_memberships', 'org_units',
    'supply_chain_locations', 'supply_chain_distributors',
    'supply_chain_role_assignments',
    'supply_chain_depot_inventory_batches',
    'supply_chain_depot_inventory_ledger'
  )
order by ns.nspname, tbl.relname, con.contype, con.conname;

-- 4) Foreign keys from other relations INTO the organization/tenant/depot tables.
select
  src_ns.nspname as source_schema,
  src.relname as source_table,
  con.conname as constraint_name,
  dst_ns.nspname as target_schema,
  dst.relname as target_table,
  pg_get_constraintdef(con.oid, true) as definition,
  con.convalidated as is_validated
from pg_constraint con
join pg_class src on src.oid = con.conrelid
join pg_namespace src_ns on src_ns.oid = src.relnamespace
join pg_class dst on dst.oid = con.confrelid
join pg_namespace dst_ns on dst_ns.oid = dst.relnamespace
where con.contype = 'f'
  and (
    dst.relname in (
      'companies', 'concerns', 'user_concern_memberships', 'org_units',
      'supply_chain_locations', 'supply_chain_distributors'
    )
    or src.relname in (
      'org_units', 'supply_chain_locations', 'supply_chain_distributors',
      'supply_chain_depot_inventory_batches',
      'supply_chain_depot_inventory_ledger'
    )
  )
  and src_ns.nspname not in ('pg_catalog', 'information_schema')
order by dst_ns.nspname, dst.relname, src_ns.nspname, src.relname, con.conname;

-- 5) Indexes relevant to tenant, parent-chain, Distributor and Depot identity.
select
  schemaname as schema_name,
  tablename as table_name,
  indexname,
  indexdef
from pg_indexes
where schemaname not in ('pg_catalog', 'information_schema')
  and tablename in (
    'companies', 'concerns', 'user_concern_memberships', 'org_units',
    'supply_chain_locations', 'supply_chain_distributors',
    'supply_chain_role_assignments',
    'supply_chain_depot_inventory_batches',
    'supply_chain_depot_inventory_ledger'
  )
order by schemaname, tablename, indexname;

-- 6) Migration history relation shape only; migration application state
-- must be reviewed separately after confirming the actual migration table.
select
  table_schema,
  table_name,
  column_name,
  data_type,
  udt_name,
  is_nullable
from information_schema.columns
where table_schema not in ('pg_catalog', 'information_schema')
  and table_name in ('supabase_migrations', 'schema_migrations')
order by table_schema, table_name, ordinal_position;

-- END: no DDL/DML, no RPC calls, no row updates.
