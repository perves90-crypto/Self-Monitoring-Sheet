-- PRIMARY DISTRIBUTOR TENANT MEMBERSHIP / OPERATIONAL ROLE AUDIT
-- READ-ONLY diagnostic query. No DDL, DML, RPC or automatic repair.
--
-- PRECONDITION: first verify the exact target schema using
-- supabase/drafts/primary-company-concern-org-depot-schema-preflight.sql.
-- This query assumes Phase 31B tenant columns exist on
-- supply_chain_locations and supply_chain_role_assignments.
-- If those columns do not exist, STOP; do not modify schema to run this query.
--
-- It also assumes user_scope_assignments has:
-- user_id, role, org_unit_id, is_primary, is_active
-- and user_profiles has: user_id, is_active.
-- Validate these columns against the target catalog before execution.

with base as (
  select
    d.id as distributor_id,
    d.db_id,
    d.db_code,
    d.db_name,
    d.user_id,
    d.is_active as distributor_is_active,
    d.location_id,
    l.company_id,
    l.concern_id,
    l.org_unit_id as canonical_db_point_id,
    d.db_point_area_unit_id as distributor_db_point_id
  from public.supply_chain_distributors d
  left join public.supply_chain_locations l on l.id = d.location_id
),
membership as (
  select
    b.distributor_id,
    count(m.id) filter (
      where m.is_active
        and m.company_id = b.company_id
        and m.concern_id = b.concern_id
    ) as exact_active_membership_count,
    count(m.id) filter (where m.is_active) as all_active_membership_count,
    count(m.id) filter (
      where m.is_active and m.is_primary
        and m.company_id = b.company_id
        and m.concern_id = b.concern_id
    ) as exact_primary_membership_count
  from base b
  left join public.user_concern_memberships m on m.user_id = b.user_id
  group by b.distributor_id
),
operational_scope as (
  select
    b.distributor_id,
    count(s.*) filter (
      where s.is_active
        and s.role = 'distributor'
        and s.org_unit_id = b.distributor_db_point_id
    ) as exact_active_distributor_scope_count,
    count(s.*) filter (
      where s.is_active and s.role = 'distributor'
    ) as all_active_distributor_scope_count,
    count(s.*) filter (
      where s.is_active and s.is_primary
        and s.role = 'distributor'
        and s.org_unit_id = b.distributor_db_point_id
    ) as exact_primary_distributor_scope_count
  from base b
  left join public.user_scope_assignments s on s.user_id = b.user_id
  group by b.distributor_id
),
supply_role as (
  select
    b.distributor_id,
    count(a.*) filter (
      where a.is_active and a.is_primary
        and a.role_key = 'distributor'
        and a.location_id = b.location_id
        and a.company_id = b.company_id
        and a.concern_id = b.concern_id
    ) as exact_active_primary_sc_role_count,
    count(a.*) filter (
      where a.is_active and a.is_primary and a.role_key = 'distributor'
    ) as all_active_primary_distributor_sc_role_count
  from base b
  left join public.supply_chain_role_assignments a on a.user_id = b.user_id
  group by b.distributor_id
),
profile_state as (
  select
    b.distributor_id,
    count(p.user_id) filter (where p.is_active) as active_profile_count
  from base b
  left join public.user_profiles p on p.user_id = b.user_id
  group by b.distributor_id
),
diagnostics as (
  select
    b.*,
    m.exact_active_membership_count,
    m.all_active_membership_count,
    m.exact_primary_membership_count,
    o.exact_active_distributor_scope_count,
    o.all_active_distributor_scope_count,
    o.exact_primary_distributor_scope_count,
    r.exact_active_primary_sc_role_count,
    r.all_active_primary_distributor_sc_role_count,
    p.active_profile_count,
    array_remove(array[
      case when b.user_id is null then 'AUTH_USER_ID_MISSING' end,
      case when b.company_id is null or b.concern_id is null then 'CANONICAL_TENANT_PAIR_MISSING' end,
      case when m.exact_active_membership_count = 0 then 'NO_ACTIVE_MEMBERSHIP_FOR_DISTRIBUTOR_TENANT' end,
      case when m.exact_active_membership_count > 1 then 'DUPLICATE_ACTIVE_MEMBERSHIP_FOR_TENANT' end,
      case when m.exact_primary_membership_count <> 1 then 'PRIMARY_MEMBERSHIP_CARDINALITY_NOT_ONE' end,
      case when o.exact_active_distributor_scope_count = 0 then 'DISTRIBUTOR_DBPOINT_SCOPE_MISSING' end,
      case when o.exact_active_distributor_scope_count > 1 then 'DUPLICATE_DISTRIBUTOR_DBPOINT_SCOPE' end,
      case when o.all_active_distributor_scope_count > o.exact_active_distributor_scope_count then 'EXTRA_ACTIVE_DISTRIBUTOR_SCOPE' end,
      case when o.exact_primary_distributor_scope_count <> 1 then 'PRIMARY_DISTRIBUTOR_SCOPE_CARDINALITY_NOT_ONE' end,
      case when r.exact_active_primary_sc_role_count = 0 then 'MATCHING_PRIMARY_SUPPLY_CHAIN_ROLE_MISSING' end,
      case when r.exact_active_primary_sc_role_count > 1 then 'DUPLICATE_MATCHING_PRIMARY_SUPPLY_CHAIN_ROLE' end,
      case when r.all_active_primary_distributor_sc_role_count > r.exact_active_primary_sc_role_count then 'EXTRA_ACTIVE_PRIMARY_DISTRIBUTOR_SUPPLY_CHAIN_ROLE' end,
      case when p.active_profile_count <> 1 then 'ACTIVE_PROFILE_CARDINALITY_NOT_ONE' end,
      case when b.distributor_is_active and b.canonical_db_point_id is distinct from b.distributor_db_point_id then 'LOCATION_DISTRIBUTOR_DBPOINT_MISMATCH' end
    ], null) as issue_codes
  from base b
  join membership m on m.distributor_id = b.distributor_id
  join operational_scope o on o.distributor_id = b.distributor_id
  join supply_role r on r.distributor_id = b.distributor_id
  join profile_state p on p.distributor_id = b.distributor_id
)
select
  distributor_id,
  db_id,
  db_code,
  db_name,
  user_id,
  company_id,
  concern_id,
  canonical_db_point_id,
  exact_active_membership_count,
  all_active_membership_count,
  exact_primary_membership_count,
  exact_active_distributor_scope_count,
  all_active_distributor_scope_count,
  exact_primary_distributor_scope_count,
  exact_active_primary_sc_role_count,
  all_active_primary_distributor_sc_role_count,
  active_profile_count,
  case when cardinality(issue_codes) = 0 then 'READY_FOR_MEMBERSHIP_REVIEW' else 'BLOCKED' end as audit_status,
  issue_codes
from diagnostics
order by db_id;

-- INTERPRETATION / LIMITATIONS:
-- * This is a diagnostic gate, not authorization and not permission to Submit.
-- * user_concern_memberships.role_key is a tenant-membership label, not SO/ASM/RSM.
-- * user_scope_assignments is the operational DB Point assignment source here.
-- * Supply Chain role assignment is checked as a consistency mirror only.
-- * This does not decide whether a Distributor needs is_primary=true membership;
--   the current query flags cardinality for owner review, not an approved policy.
-- * It does not audit employee SO/ASM/RSM scope, Admin/Finance rights, or Primary
--   permission grants.
-- * Do not repair mismatches by copying tenant values from DB code, name or region.
-- * Empty output does not prove the Distributor population is empty.
