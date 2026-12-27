-- READ-ONLY SCHEMA PREFLIGHT for Primary Distributor Tenant Readiness Audit.
-- Safe to run before the main audit. Queries information_schema only.
-- No DDL, DML, RPC, or automatic repair.
-- A result of zero missing columns is necessary but not sufficient: verify applied
-- migration history and constraints separately before running the data audit.

with expected(table_name, column_name) as (
  values
    ('supply_chain_distributors','id'),
    ('supply_chain_distributors','user_id'),
    ('supply_chain_distributors','location_id'),
    ('supply_chain_distributors','db_id'),
    ('supply_chain_distributors','db_name'),
    ('supply_chain_distributors','db_code'),
    ('supply_chain_distributors','is_active'),
    ('supply_chain_distributors','division_unit_id'),
    ('supply_chain_distributors','region_unit_id'),
    ('supply_chain_distributors','area_unit_id'),
    ('supply_chain_distributors','db_point_area_unit_id'),
    ('supply_chain_distributors','assigned_depot_location_id'),
    ('supply_chain_locations','id'),
    ('supply_chain_locations','location_type'),
    ('supply_chain_locations','is_active'),
    ('supply_chain_locations','org_unit_id'),
    ('supply_chain_locations','company_id'),
    ('supply_chain_locations','concern_id'),
    ('companies','id'),
    ('companies','is_active'),
    ('concerns','id'),
    ('concerns','company_id'),
    ('concerns','is_active'),
    ('user_concern_memberships','user_id'),
    ('user_concern_memberships','company_id'),
    ('user_concern_memberships','concern_id'),
    ('user_concern_memberships','is_active'),
    ('user_profiles','user_id'),
    ('user_profiles','is_active'),
    ('user_scope_assignments','user_id'),
    ('user_scope_assignments','role'),
    ('user_scope_assignments','org_unit_id'),
    ('user_scope_assignments','is_active'),
    ('supply_chain_role_assignments','user_id'),
    ('supply_chain_role_assignments','role_key'),
    ('supply_chain_role_assignments','location_id'),
    ('supply_chain_role_assignments','company_id'),
    ('supply_chain_role_assignments','concern_id'),
    ('supply_chain_role_assignments','is_primary'),
    ('supply_chain_role_assignments','is_active'),
    ('org_units','id'),
    ('org_units','unit_type'),
    ('org_units','parent_id'),
    ('org_units','is_active')
)
select
  e.table_name,
  e.column_name,
  case when c.column_name is null then 'MISSING' else 'PRESENT' end as schema_status
from expected e
left join information_schema.columns c
  on c.table_schema = 'public'
 and c.table_name = e.table_name
 and c.column_name = e.column_name
order by e.table_name, e.column_name;

-- Proceed only when every expected column is PRESENT and the actual migration history,
-- foreign keys, unique indexes, check constraints, and role semantics are reviewed.
-- If any row is MISSING, stop and mark the global readiness report REVIEW REQUIRED.
