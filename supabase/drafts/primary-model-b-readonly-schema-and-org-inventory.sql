-- READ-ONLY ONLY: Model B (tenant-owned organization) inventory preflight.
-- Do not run on Production unless the owner has explicitly authorized read-only inspection.
-- This file contains SELECT statements only. It does not apply migrations, infer mappings,
-- write data, invoke RPCs, or grant permissions.
--
-- Purpose: establish the actual schema shape BEFORE running
-- primary-distributor-tenant-readiness-dry-run.sql. The latter assumes Phase 31B tenant
-- columns exist on Supply Chain tables and must not be run until verified.

-- QUERY 1 — Relevant tables and columns actually present in this database.
select
  table_name,
  column_name,
  data_type,
  is_nullable,
  column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'org_units','companies','concerns','user_concern_memberships',
    'user_scope_assignments','supply_chain_locations',
    'supply_chain_distributors','supply_chain_role_assignments',
    'supply_chain_depot_inventory_batches'
  )
order by table_name, ordinal_position;

-- QUERY 2 — Relevant constraints and indexes. This reveals whether tenant composite
-- keys/FKs are really deployed; a source migration file is not proof of deployment.
select
  c.relname as table_name,
  con.conname as constraint_name,
  con.contype as constraint_type,
  pg_get_constraintdef(con.oid, true) as definition
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in (
    'org_units','companies','concerns','user_concern_memberships',
    'user_scope_assignments','supply_chain_locations',
    'supply_chain_distributors','supply_chain_role_assignments'
  )
order by c.relname, con.contype, con.conname;

-- QUERY 3 — Zone-rooted hierarchy integrity using the base org_units columns.
-- This is tenant-neutral structural inspection only; Model B ownership cannot be
-- evaluated until company_id/concern_id have been deployed and approved mappings exist.
with recursive tree as (
  select
    u.id, u.parent_id, u.unit_type, u.code, u.name, u.is_active,
    u.id as root_id, 0 as depth,
    array[u.id] as path,
    false as cycle_detected
  from public.org_units u
  where u.parent_id is null
  union all
  select
    child.id, child.parent_id, child.unit_type, child.code, child.name, child.is_active,
    parent.root_id, parent.depth + 1,
    parent.path || child.id,
    child.id = any(parent.path)
  from public.org_units child
  join tree parent on child.parent_id = parent.id
  where not parent.cycle_detected
)
select
  id, parent_id, root_id, depth, unit_type, code, name, is_active,
  case
    when depth = 0 and unit_type <> 'zone' then 'ROOT_NOT_ZONE'
    when depth > 0 and unit_type = 'zone' then 'NON_ROOT_ZONE'
    when cycle_detected then 'CYCLE_DETECTED'
    else 'REVIEW_PARENT_TYPE'
  end as structural_review
from tree
where
  (depth = 0 and unit_type <> 'zone')
  or (depth > 0 and unit_type = 'zone')
  or cycle_detected
order by root_id, depth, code;

-- QUERY 4 — Orphan units not reachable from any root.
with recursive reachable(id) as (
  select id from public.org_units where parent_id is null
  union all
  select child.id
  from public.org_units child
  join reachable parent on child.parent_id = parent.id
)
select u.id, u.parent_id, u.unit_type, u.code, u.name, u.is_active
from public.org_units u
left join reachable r on r.id = u.id
where r.id is null
order by u.unit_type, u.code;

-- QUERY 5 — Existing tenant ownership coverage, only when these columns are present.
-- Run this query only after QUERY 1 confirms both columns exist on org_units.
-- select
--   count(*) as total_org_units,
--   count(*) filter (where company_id is not null and concern_id is not null) as tenant_mapped,
--   count(*) filter (where company_id is null or concern_id is null) as tenant_unmapped
-- from public.org_units;

-- QUERY 6 — Migration history is environment-specific. Inspect the project's supported
-- Supabase migration history through its authorized read-only mechanism; do not assume
-- a table named supabase_migrations.schema_migrations exists in every deployment.

-- STOP CONDITIONS:
-- 1. If a required table/column is absent, do not patch the SQL or apply a migration to
--    make the audit run. Record the exact schema gap.
-- 2. If org_units has no tenant ownership columns, Model B readiness is NOT established.
-- 3. Do not map roots from their names, codes, geography, DB labels or Depot.
-- 4. Do not run the existing distributor tenant readiness dry-run until Phase 31B's
--    exact tenant columns and constraints are confirmed in the live catalog.
-- 5. Do not modify any row or enable Primary Order submission from this inventory alone.
