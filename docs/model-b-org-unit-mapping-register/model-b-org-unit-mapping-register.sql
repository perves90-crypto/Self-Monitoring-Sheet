-- Model B Organization Unit Tenant Mapping Register
-- READ ONLY: this script exports a review template; it does not update any table.
-- Run in Supabase SQL Editor using a read-only role where possible.
-- Never infer company_id / concern_id from names, codes, geography, or user membership.

select
  ou.id::text as org_unit_id,
  ou.unit_type as org_unit_type,
  ou.code as org_unit_code,
  ou.name as org_unit_name,
  ou.parent_id::text as parent_org_unit_id,
  parent.unit_type as parent_org_unit_type,
  parent.code as parent_org_unit_code,
  parent.name as parent_org_unit_name,
  null::text as company_id_to_be_confirmed,
  null::text as concern_id_to_be_confirmed,
  'UNMAPPED'::text as mapping_status,
  null::text as evidence_reference,
  null::text as mapping_approved_by,
  null::timestamptz as mapping_approved_at,
  null::text as reviewer_notes
from public.org_units as ou
left join public.org_units as parent
  on parent.id = ou.parent_id
order by
  case ou.unit_type
    when 'zone' then 1
    when 'division' then 2
    when 'region' then 3
    when 'asm_area' then 4
    when 'db_point' then 5
    when 'so' then 6
    else 99
  end,
  ou.code,
  ou.id;

-- Expected inventory based on the last read-only audit: 947 rows.
-- Verify the exported row count; do not proceed if it differs.
