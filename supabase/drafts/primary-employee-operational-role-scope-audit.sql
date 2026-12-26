-- PRIMARY SO / ASM / RSM OPERATIONAL ROLE & ORG SCOPE AUDIT
-- READ-ONLY diagnostic. No DDL, DML, RPC, grant or repair.
--
-- Purpose: enumerate active employee scope assignments, resolve their
-- org_units row and parent chain, and flag obvious role/scope conflicts.
--
-- IMPORTANT:
-- * The repo permits multiple role aliases; this query does NOT declare them
--   equivalent or activate any Primary permission.
-- * SO / sales_officer scope semantics need owner confirmation. They are
--   reported as REVIEW_REQUIRED rather than guessed.
-- * Run only after confirming the target catalog contains the referenced
--   columns. Execute with a read-only DB role.
--
-- Expected org types below are diagnostic checks from the repository's
-- established hierarchy: Zone > Division > Region > ASM Area > DB Point > SO.

with active_assignments as (
  select
    a.id as assignment_id,
    a.user_id,
    a.role as raw_role,
    a.org_unit_id,
    a.is_primary,
    p.display_name,
    p.employee_code,
    p.is_active as profile_is_active,
    u.unit_type as assigned_unit_type,
    u.code as assigned_unit_code,
    u.name as assigned_unit_name,
    u.is_active as assigned_unit_is_active,
    u.parent_id as assigned_parent_id,
    parent.unit_type as parent_unit_type,
    parent.code as parent_unit_code,
    parent.name as parent_unit_name,
    parent.parent_id as grandparent_id,
    grandparent.unit_type as grandparent_unit_type,
    grandparent.code as grandparent_unit_code,
    grandparent.name as grandparent_unit_name,
    greatgrandparent.unit_type as greatgrandparent_unit_type,
    greatgrandparent.code as greatgrandparent_unit_code,
    greatgrandparent.name as greatgrandparent_unit_name
  from public.user_scope_assignments a
  left join public.user_profiles p on p.user_id = a.user_id
  left join public.org_units u on u.id = a.org_unit_id
  left join public.org_units parent on parent.id = u.parent_id
  left join public.org_units grandparent on grandparent.id = parent.parent_id
  left join public.org_units greatgrandparent on greatgrandparent.id = grandparent.parent_id
  where a.is_active
),
counts as (
  select
    user_id,
    count(*) as active_assignment_count,
    count(*) filter (where is_primary) as active_primary_assignment_count
  from active_assignments
  group by user_id
),
diagnosed as (
  select
    a.*,
    c.active_assignment_count,
    c.active_primary_assignment_count,
    array_remove(array[
      case when a.profile_is_active is distinct from true then 'PROFILE_MISSING_OR_INACTIVE' end,
      case when a.org_unit_id is null then 'ORG_SCOPE_MISSING' end,
      case when a.org_unit_id is not null and a.assigned_unit_type is null then 'ORG_UNIT_NOT_FOUND' end,
      case when a.assigned_unit_is_active is distinct from true then 'ORG_UNIT_INACTIVE' end,
      case when a.raw_role in ('asm') and a.assigned_unit_type is distinct from 'asm_area'
        then 'ASM_ROLE_SCOPE_TYPE_MISMATCH' end,
      case when a.raw_role in ('rsm','region_manager') and a.assigned_unit_type is distinct from 'region'
        then 'RSM_ROLE_SCOPE_TYPE_MISMATCH' end,
      case when a.raw_role = 'zone_manager' and a.assigned_unit_type is distinct from 'zone'
        then 'ZONE_ROLE_SCOPE_TYPE_MISMATCH' end,
      case when a.raw_role = 'division_manager' and a.assigned_unit_type is distinct from 'division'
        then 'DIVISION_ROLE_SCOPE_TYPE_MISMATCH' end,
      case when a.raw_role in ('so','sales_officer') then 'SO_SCOPE_SEMANTICS_REVIEW_REQUIRED' end,
      case when a.raw_role not in (
        'so','sales_officer','asm','rsm','region_manager',
        'zone_manager','division_manager','national_admin','mis',
        'system_admin','it','admin_department','admin','distributor'
      ) then 'UNKNOWN_ROLE_ALIAS' end,
      case when c.active_primary_assignment_count > 1 then 'MULTIPLE_ACTIVE_PRIMARY_ASSIGNMENTS' end,
      case when c.active_assignment_count > 1 then 'MULTIPLE_ACTIVE_ASSIGNMENTS_REVIEW' end
    ], null) as issue_codes
  from active_assignments a
  join counts c on c.user_id = a.user_id
)
select
  assignment_id,
  user_id,
  display_name,
  employee_code,
  raw_role,
  org_unit_id,
  assigned_unit_type,
  assigned_unit_code,
  assigned_unit_name,
  parent_unit_type,
  parent_unit_code,
  parent_unit_name,
  grandparent_unit_type,
  grandparent_unit_code,
  grandparent_unit_name,
  greatgrandparent_unit_type,
  greatgrandparent_unit_code,
  greatgrandparent_unit_name,
  is_primary,
  active_assignment_count,
  active_primary_assignment_count,
  case when cardinality(issue_codes) = 0 then 'NO_OBVIOUS_CONFLICT' else 'REVIEW_REQUIRED' end as audit_status,
  issue_codes
from diagnosed
order by raw_role, display_name, employee_code, assignment_id;

-- SUMMARY / REVIEW RULES:
-- 1) Review each distinct raw role alias with the data owner before mapping it
--    to Primary permissions.
-- 2) For SO, confirm whether org_unit_id must reference an 'so' unit or its
--    parent DB Point; do not choose automatically.
-- 3) Confirm whether multiple active assignments are legitimate for a role.
-- 4) This query checks only active user_scope_assignments. It does not prove
--    historical validity, effective dates, tenant membership, or permission
--    grant scope.
-- 5) A zero-row result does not prove the employee population is empty.
-- 6) No assignment is promoted, repaired, disabled, or granted Primary access.
