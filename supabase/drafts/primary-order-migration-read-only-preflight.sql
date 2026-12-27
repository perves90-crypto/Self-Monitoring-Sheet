-- READ-ONLY PREFLIGHT — Primary Demand / DB Order System
-- Safe catalog inspection only. No DDL, DML, RPC calls, or data mutation.
-- Run only against the explicitly selected intended Supabase project/environment.
-- This script does NOT prove business data is correct or authorize migration.
--
-- Result set 1: migration history relation and relevant applied migration rows.
-- If the history table is absent or its schema differs, stop and inspect manually.

select
  to_regclass('supabase_migrations.schema_migrations') as migration_history_relation;

-- Result set 2: required relation existence.
with required(relname) as (
  values
    ('companies'), ('concerns'), ('user_concern_memberships'),
    ('user_scope_assignments'), ('org_units'),
    ('supply_chain_locations'), ('supply_chain_distributors'),
    ('sku_items'), ('supply_chain_depot_inventory_batches'),
    ('supply_chain_depot_inventory_ledger'),
    ('primary_orders'), ('primary_order_lines'),
    ('primary_order_events'), ('primary_invoices'),
    ('primary_invoice_lines'), ('primary_invoice_events'),
    ('primary_credit_accounts'), ('primary_online_payments'),
    ('primary_credit_reservations'), ('primary_credit_reservation_payments'),
    ('primary_depot_stock_reservations'),
    ('primary_permission_definitions'), ('primary_permission_grants')
)
select r.relname as required_relation,
       to_regclass('public.' || r.relname) as resolved_relation,
       (to_regclass('public.' || r.relname) is not null) as exists_in_public
from required r
order by r.relname;

-- Result set 3: exact columns for relevant shared and Primary relations.
select table_schema, table_name, column_name, data_type,
       udt_name, is_nullable, numeric_precision, numeric_scale,
       column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'companies','concerns','user_concern_memberships','user_scope_assignments',
    'org_units','supply_chain_locations','supply_chain_distributors','sku_items',
    'supply_chain_depot_inventory_batches','supply_chain_depot_inventory_ledger',
    'primary_orders','primary_order_lines','primary_order_events',
    'primary_invoices','primary_invoice_lines','primary_invoice_events',
    'primary_credit_accounts','primary_online_payments',
    'primary_credit_reservations','primary_credit_reservation_payments',
    'primary_depot_stock_reservations','primary_permission_definitions',
    'primary_permission_grants'
  )
order by table_name, ordinal_position;

-- Result set 4: constraints and definitions for the relevant relations.
select n.nspname as schema_name, c.relname as table_name,
       con.conname as constraint_name, con.contype as constraint_type,
       pg_get_constraintdef(con.oid, true) as definition,
       con.convalidated as is_validated
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname like 'primary\_%' escape '\'
order by c.relname, con.contype, con.conname;

-- Result set 5: indexes and definitions for Primary tables.
select schemaname, tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename like 'primary\_%' escape '\'
order by tablename, indexname;

-- Result set 6: RLS enabled/forced state and relation owner.
select n.nspname as schema_name, c.relname as table_name,
       pg_get_userbyid(c.relowner) as relation_owner,
       c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind in ('r','p')
  and (c.relname like 'primary\_%' escape '\'
       or c.relname in ('supply_chain_locations','supply_chain_distributors',
                        'sku_items','supply_chain_depot_inventory_batches'))
order by c.relname;

-- Result set 7: policies on Primary and shared source relations.
select schemaname, tablename, policyname, permissive, roles,
       cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and (tablename like 'primary\_%' escape '\'
       or tablename in ('supply_chain_locations','supply_chain_distributors',
                        'sku_items','supply_chain_depot_inventory_batches'))
order by tablename, policyname;

-- Result set 8: triggers on Primary and shared Depot source tables.
select n.nspname as schema_name, c.relname as table_name,
       t.tgname as trigger_name, pg_get_triggerdef(t.oid, true) as definition,
       t.tgenabled as enabled_state
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
where not t.tgisinternal
  and n.nspname = 'public'
  and (c.relname like 'primary\_%' escape '\'
       or c.relname in ('supply_chain_depot_inventory_batches',
                        'supply_chain_depot_inventory_ledger'))
order by c.relname, t.tgname;

-- Result set 9: relevant function signatures and security attributes.
select n.nspname as schema_name, p.proname as function_name,
       pg_get_function_identity_arguments(p.oid) as identity_arguments,
       pg_get_userbyid(p.proowner) as function_owner,
       p.prosecdef as security_definer,
       p.proconfig as function_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and (p.proname like 'primary\_%' escape '\'
       or p.proname ilike '%depot%inventory%'
       or p.proname ilike '%distributor%setup%')
order by p.proname, identity_arguments;

-- Result set 10: grants on Primary relations.
select table_schema, table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name like 'primary\_%' escape '\'
order by table_name, grantee, privilege_type;

-- Result set 11: applied migration history (run only if the relation exists
-- and the exact history table columns have been confirmed in Result set 1).
-- Supabase standard table shape normally includes version/name, but inspect first:
-- select version, name from supabase_migrations.schema_migrations
-- where version like '202612%' order by version;

-- Operator checklist after running:
-- [ ] Confirm correct project ref/environment before capturing output.
-- [ ] Confirm migration history table exists and inspect its exact columns.
-- [ ] Compare every applied migration version with repository files/checksums.
-- [ ] Verify actual Distributor->Location->Company/Concern and assigned Depot keys.
-- [ ] Verify user_concern_memberships and user_scope_assignments role/scope values.
-- [ ] Verify sku_items.dp_rate type, precision, active status and carton conversion.
-- [ ] Inventory every Depot batch writer outside this catalog report too (Edge Functions,
--     scheduled jobs, admin clients and external integrations).
-- [ ] Review SECURITY DEFINER owner, search_path, EXECUTE grants and RLS bypass.
-- [ ] Do not run draft CREATE/ALTER statements or mark any Distributor READY based only
--     on this preflight. Record evidence and obtain separate approval before migration.
