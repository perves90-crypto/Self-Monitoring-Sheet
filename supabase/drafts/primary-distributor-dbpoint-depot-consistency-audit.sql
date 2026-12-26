-- PRIMARY DISTRIBUTOR / DB POINT / DEPOT CONSISTENCY AUDIT
-- READ-ONLY ROW AUDIT. NO DDL, DML, RPC OR DATA REPAIR.
--
-- PRECONDITION:
-- Run primary-company-concern-org-depot-schema-preflight.sql first.
-- This query version assumes Phase 31B tenant columns exist on
-- supply_chain_locations (company_id, concern_id). If absent, DO NOT run;
-- prepare a target-specific variant after reviewing actual catalog output.
--
-- Findings are diagnostic only. Do not auto-correct any row.
-- An empty result means no mismatches were detected by these predicates;
-- it does not prove every external writer or business rule is correct.

with distributor_map as (
  select
    d.id as distributor_id,
    d.db_id,
    d.db_code,
    d.db_name,
    d.user_id,
    d.is_active as distributor_is_active,
    d.location_id as distributor_location_id,
    d.division_unit_id,
    d.region_unit_id,
    d.area_unit_id,
    d.db_point_area_unit_id,
    d.assigned_depot_location_id,
    dl.location_type as distributor_location_type,
    dl.is_active as distributor_location_is_active,
    dl.org_unit_id as location_db_point_id,
    dl.company_id,
    dl.concern_id,
    depot.location_type as depot_location_type,
    depot.is_active as depot_is_active,
    depot.company_id as depot_company_id,
    depot.concern_id as depot_concern_id,
    div.unit_type as actual_division_type,
    div.is_active as division_is_active,
    reg.unit_type as actual_region_type,
    reg.parent_id as actual_region_parent_id,
    reg.is_active as region_is_active,
    area.unit_type as actual_area_type,
    area.parent_id as actual_area_parent_id,
    area.is_active as area_is_active,
    dbp.unit_type as actual_db_point_type,
    dbp.parent_id as actual_db_point_parent_id,
    dbp.is_active as db_point_is_active
  from public.supply_chain_distributors d
  left join public.supply_chain_locations dl
    on dl.id = d.location_id
  left join public.supply_chain_locations depot
    on depot.id = d.assigned_depot_location_id
  left join public.org_units div
    on div.id = d.division_unit_id
  left join public.org_units reg
    on reg.id = d.region_unit_id
  left join public.org_units area
    on area.id = d.area_unit_id
  left join public.org_units dbp
    on dbp.id = d.db_point_area_unit_id
),
findings as (
  select distributor_id, db_id, db_code, db_name, user_id,
    'DIST_LOCATION_MISSING'::text as finding_code,
    'Distributor has no linked Location row'::text as finding_detail
  from distributor_map where distributor_location_type is null

  union all
  select distributor_id, db_id, db_code, db_name, user_id,
    'DIST_LOCATION_TYPE_INVALID',
    'Linked Location is not typed distributor'
  from distributor_map
  where distributor_location_type is not null
    and distributor_location_type <> 'distributor'

  union all
  select distributor_id, db_id, db_code, db_name, user_id,
    'DIST_LOCATION_INACTIVE',
    'Distributor is active but linked Location is inactive'
  from distributor_map
  where distributor_is_active and distributor_location_is_active is distinct from true

  union all
  select distributor_id, db_id, db_code, db_name, user_id,
    'LOCATION_DB_POINT_MISMATCH',
    'Location.org_unit_id differs from Distributor.db_point_area_unit_id'
  from distributor_map
  where location_db_point_id is distinct from db_point_area_unit_id

  union all
  select distributor_id, db_id, db_code, db_name, user_id,
    'DIVISION_INVALID',
    'Division is missing, inactive, or has an unexpected unit_type'
  from distributor_map
  where actual_division_type is distinct from 'division'
     or division_is_active is distinct from true

  union all
  select distributor_id, db_id, db_code, db_name, user_id,
    'REGION_PARENT_MISMATCH',
    'Region is missing, inactive, wrong type, or not a child of selected Division'
  from distributor_map
  where actual_region_type is distinct from 'region'
     or region_is_active is distinct from true
     or actual_region_parent_id is distinct from division_unit_id

  union all
  select distributor_id, db_id, db_code, db_name, user_id,
    'AREA_PARENT_MISMATCH',
    'Area is missing, inactive, wrong type, or not a child of selected Region'
  from distributor_map
  where actual_area_type is distinct from 'asm_area'
     or area_is_active is distinct from true
     or actual_area_parent_id is distinct from region_unit_id

  union all
  select distributor_id, db_id, db_code, db_name, user_id,
    'DB_POINT_PARENT_MISMATCH',
    'DB Point is missing, inactive, wrong type, or not a child of selected Area'
  from distributor_map
  where actual_db_point_type is distinct from 'db_point'
     or db_point_is_active is distinct from true
     or actual_db_point_parent_id is distinct from area_unit_id

  union all
  select distributor_id, db_id, db_code, db_name, user_id,
    'ASSIGNED_DEPOT_MISSING_OR_INVALID',
    'Assigned Depot is missing, inactive, or not typed depot'
  from distributor_map
  where depot_location_type is distinct from 'depot'
     or depot_is_active is distinct from true

  union all
  select distributor_id, db_id, db_code, db_name, user_id,
    'DEPOT_TENANT_MISMATCH',
    'Distributor Location and assigned Depot do not share the exact Company/Concern pair'
  from distributor_map
  where company_id is null or concern_id is null
     or depot_company_id is distinct from company_id
     or depot_concern_id is distinct from concern_id
)
select
  distributor_id,
  db_id,
  db_code,
  db_name,
  user_id,
  finding_code,
  finding_detail
from findings
order by db_id, finding_code;

-- SUMMARY: count findings by code from the same diagnostic predicates.
-- Run the main query above and aggregate its output externally if required.
-- This avoids duplicating the CTE and ensures the detailed evidence remains
-- the canonical result set.

-- IMPORTANT LIMITATIONS:
-- 1) This checks current row relationships only, not all historical changes.
-- 2) It does not prove tenant ownership of org_units; that business model is
--    still awaiting owner approval (Global / Tenant-owned / Mapping Bridge).
-- 3) It does not inspect user_concern_memberships, active operational scopes,
--    provisioning function behavior, or external integrations.
-- 4) It does not decide whether cross-Concern Depot fulfillment is allowed.
-- 5) Do not treat results as a migration/backfill instruction.
