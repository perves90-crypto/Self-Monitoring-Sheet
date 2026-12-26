-- READ-ONLY REVIEW DRAFT: Primary Distributor Tenant Readiness Audit
-- Repository-source validated against migrations:
-- 0001_initial_schema.sql, 0013_allow_division_org_unit.sql,
-- 0030_admin_distribution_setup.sql, 0031_distributor_auto_code_common_password.sql,
-- 20261223100000_concern_tenant_and_password_isolation.sql,
-- 20261224170000_depot_inventory_foundation.sql, and
-- 20261224211500_phase31b_supply_chain_tenant_enforcement.sql.
--
-- IMPORTANT:
-- 1) This does NOT prove these migrations are applied to the target database.
-- 2) Confirm live migration state and all referenced columns before execution.
-- 3) Run only with an explicitly authorized read-only DB role.
-- 4) No DDL, DML, RPC, backfill, or automatic repair is performed.
-- 5) One output row is returned for EVERY canonical Distributor, including READY rows.
-- 6) If the schema differs or Phase 31B tenant columns are absent, STOP; do not adapt
--    by guessing mappings or applying migrations.

with distributor_base as (
  select
    d.id as distributor_id,
    d.user_id,
    d.location_id,
    d.db_id,
    d.db_name,
    d.db_code,
    d.is_active as distributor_active,
    d.division_unit_id,
    d.region_unit_id,
    d.area_unit_id,
    d.db_point_area_unit_id,
    d.assigned_depot_location_id,
    l.location_type,
    l.is_active as location_active,
    l.org_unit_id as location_db_point_id,
    l.company_id,
    l.concern_id,
    c.is_active as company_active,
    n.company_id as concern_company_id,
    n.is_active as concern_active,
    depot.location_type as depot_type,
    depot.is_active as depot_active,
    depot.company_id as depot_company_id,
    depot.concern_id as depot_concern_id,
    p.is_active as profile_active,
    coalesce(m.active_membership_count, 0) as active_tenant_membership_count,
    coalesce(m.matching_membership_count, 0) as matching_tenant_membership_count,
    coalesce(sa.active_distributor_scope_count, 0) as active_distributor_scope_count,
    coalesce(sa.matching_distributor_scope_count, 0) as matching_distributor_scope_count,
    coalesce(sra.active_distributor_role_count, 0) as active_distributor_role_count,
    coalesce(sra.matching_distributor_role_count, 0) as matching_distributor_role_count,
    (div.id is not null and div.unit_type = 'division' and div.is_active) as division_valid,
    (reg.id is not null and reg.unit_type = 'region' and reg.parent_id = d.division_unit_id and reg.is_active) as region_valid,
    (ar.id is not null and ar.unit_type = 'asm_area' and ar.parent_id = d.region_unit_id and ar.is_active) as area_valid,
    (dp.id is not null and dp.unit_type = 'db_point' and dp.parent_id = d.area_unit_id and dp.is_active) as db_point_valid
  from public.supply_chain_distributors d
  left join public.supply_chain_locations l on l.id = d.location_id
  left join public.companies c on c.id = l.company_id
  left join public.concerns n on n.id = l.concern_id
  left join public.supply_chain_locations depot on depot.id = d.assigned_depot_location_id
  left join public.user_profiles p on p.user_id = d.user_id
  left join public.org_units div on div.id = d.division_unit_id
  left join public.org_units reg on reg.id = d.region_unit_id
  left join public.org_units ar on ar.id = d.area_unit_id
  left join public.org_units dp on dp.id = d.db_point_area_unit_id
  left join lateral (
    select
      count(*) filter (where cm.is_active) as active_membership_count,
      count(*) filter (
        where cm.is_active
          and cm.company_id = l.company_id
          and cm.concern_id = l.concern_id
      ) as matching_membership_count
    from public.user_concern_memberships cm
    where cm.user_id = d.user_id
  ) m on true
  left join lateral (
    select
      count(*) as active_distributor_scope_count,
      count(*) filter (where a.org_unit_id = d.db_point_area_unit_id) as matching_distributor_scope_count
    from public.user_scope_assignments a
    where a.user_id = d.user_id
      and a.is_active
      and a.role = 'distributor'
  ) sa on true
  left join lateral (
    select
      count(*) as active_distributor_role_count,
      count(*) filter (
        where a.location_id = d.location_id
          and a.company_id = l.company_id
          and a.concern_id = l.concern_id
      ) as matching_distributor_role_count
    from public.supply_chain_role_assignments a
    where a.user_id = d.user_id
      and a.is_active
      and a.is_primary
      and a.role_key = 'distributor'
  ) sra on true
),
findings as (
  select *,
    array_remove(array[
      case when location_id is null or location_type is distinct from 'distributor' then 'DISTRIBUTOR_LOCATION_MISSING_OR_WRONG_TYPE' end,
      case when location_active is distinct from true then 'DISTRIBUTOR_LOCATION_INACTIVE' end,
      case when distributor_active is distinct from true then 'DISTRIBUTOR_INACTIVE' end,
      case when company_id is null or concern_id is null then 'TENANT_PAIR_MISSING' end,
      case when company_active is distinct from true then 'COMPANY_MISSING_OR_INACTIVE' end,
      case when concern_company_id is null or concern_company_id is distinct from company_id then 'CONCERN_MISSING_OR_COMPANY_MISMATCH' end,
      case when concern_active is distinct from true then 'CONCERN_INACTIVE' end,
      case when active_tenant_membership_count = 0 then 'NO_ACTIVE_TENANT_MEMBERSHIP' end,
      case when matching_tenant_membership_count = 0 then 'NO_MEMBERSHIP_FOR_DISTRIBUTOR_TENANT' end,
      case when matching_tenant_membership_count > 1 then 'MULTIPLE_MATCHING_ACTIVE_MEMBERSHIPS' end,
      case when profile_active is distinct from true then 'PROFILE_MISSING_OR_INACTIVE' end,
      case when active_distributor_scope_count = 0 then 'DISTRIBUTOR_OPERATIONAL_SCOPE_MISSING' end,
      case when matching_distributor_scope_count = 0 then 'DISTRIBUTOR_SCOPE_DB_POINT_MISMATCH' end,
      case when active_distributor_scope_count > 1 then 'MULTIPLE_ACTIVE_DISTRIBUTOR_SCOPES' end,
      case when active_distributor_role_count = 0 then 'DISTRIBUTOR_SUPPLY_CHAIN_ROLE_MISSING' end,
      case when matching_distributor_role_count = 0 then 'DISTRIBUTOR_ROLE_LOCATION_OR_TENANT_MISMATCH' end,
      case when active_distributor_role_count > 1 then 'MULTIPLE_ACTIVE_PRIMARY_DISTRIBUTOR_ROLES' end,
      case when location_db_point_id is distinct from db_point_area_unit_id then 'LOCATION_DB_POINT_MISMATCH' end,
      case when division_valid is distinct from true then 'DIVISION_INVALID' end,
      case when region_valid is distinct from true then 'REGION_HIERARCHY_INVALID' end,
      case when area_valid is distinct from true then 'AREA_HIERARCHY_INVALID' end,
      case when db_point_valid is distinct from true then 'DB_POINT_HIERARCHY_INVALID' end,
      case when depot_type is distinct from 'depot' then 'ASSIGNED_DEPOT_MISSING_OR_WRONG_TYPE' end,
      case when depot_active is distinct from true then 'ASSIGNED_DEPOT_INACTIVE' end,
      case when depot_company_id is distinct from company_id
             or depot_concern_id is distinct from concern_id then 'ASSIGNED_DEPOT_TENANT_MISMATCH' end
    ]::text[], null) as issue_codes
  from distributor_base
),
classified as (
  select *,
    case when cardinality(issue_codes) = 0 then 'READY' else 'BLOCKED' end as readiness_status
  from findings
)
select
  distributor_id,
  user_id,
  db_id,
  db_name,
  db_code,
  location_id,
  company_id,
  concern_id,
  assigned_depot_location_id,
  readiness_status,
  issue_codes,
  cardinality(issue_codes) as issue_count,
  count(*) over () as total_distributors_evaluated,
  count(*) filter (where readiness_status = 'READY') over () as ready_distributors,
  count(*) filter (where readiness_status = 'BLOCKED') over () as blocked_distributors
from classified
order by db_name, db_id;

-- Schema preflight (run separately before the audit): inspect information_schema.columns
-- for every referenced table/column. Also verify the actual applied migration set using
-- the project's authorized Supabase migration history mechanism. Do not assume that a
-- source migration file being present in GitHub means it is deployed.
