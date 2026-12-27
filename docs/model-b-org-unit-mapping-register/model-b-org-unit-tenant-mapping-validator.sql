-- Model B Organization Unit Tenant Mapping Validator
-- SAFE: temporary staging only; no persistent table writes or updates.
-- Run in Supabase SQL Editor in ONE session. Populate the INSERT section from
-- an owner-approved mapping register. Never infer tenant ownership from names,
-- codes, geography, hierarchy, or current-user membership.

begin;

create temporary table model_b_mapping_stage (
  org_unit_id uuid,
  company_id uuid,
  concern_id uuid,
  evidence_reference text,
  approved_by text,
  approved_at timestamptz
) on commit drop;

-- Paste only authoritative, owner-approved mappings here. Example shape:
-- insert into model_b_mapping_stage
--   (org_unit_id, company_id, concern_id, evidence_reference, approved_by, approved_at)
-- values
--   ('<org-unit-uuid>', '<company-uuid>', '<concern-uuid>',
--    '<document/ticket/reference>', '<approver name or ID>', '<timestamp>');

-- 1) Summary: current org-unit inventory versus supplied mapping rows.
select
  (select count(*) from public.org_units) as live_org_unit_count,
  (select count(distinct org_unit_id) from model_b_mapping_stage) as distinct_mapped_units,
  (select count(*) from model_b_mapping_stage) as submitted_mapping_rows,
  (select count(*) from public.org_units u
    where not exists (
      select 1 from model_b_mapping_stage m where m.org_unit_id = u.id
    )) as unmapped_live_units;

-- 2) Duplicate mapping rows for the same Organization Unit.
select org_unit_id, count(*) as mapping_rows
from model_b_mapping_stage
group by org_unit_id
having count(*) > 1;

-- 3) Invalid or inactive Company / Concern references, missing evidence or approval.
select
  m.org_unit_id,
  m.company_id,
  m.concern_id,
  case
    when u.id is null then 'ORG_UNIT_NOT_FOUND'
    when c.id is null then 'COMPANY_NOT_FOUND'
    when c.id is not null and not c.is_active then 'COMPANY_INACTIVE'
    when n.id is null then 'CONCERN_NOT_FOUND'
    when n.id is not null and not n.is_active then 'CONCERN_INACTIVE'
    when n.id is not null and n.company_id is distinct from m.company_id then 'CONCERN_COMPANY_MISMATCH'
    when nullif(btrim(m.evidence_reference), '') is null then 'MISSING_EVIDENCE'
    when nullif(btrim(m.approved_by), '') is null or m.approved_at is null then 'MISSING_APPROVAL'
  end as issue
from model_b_mapping_stage m
left join public.org_units u on u.id = m.org_unit_id
left join public.companies c on c.id = m.company_id
left join public.concerns n on n.id = m.concern_id
where u.id is null
   or c.id is null
   or (c.id is not null and not c.is_active)
   or n.id is null
   or (n.id is not null and not n.is_active)
   or (n.id is not null and n.company_id is distinct from m.company_id)
   or nullif(btrim(m.evidence_reference), '') is null
   or nullif(btrim(m.approved_by), '') is null
   or m.approved_at is null;

-- 4) Every live Organization Unit must have exactly one mapping row.
select
  u.id as org_unit_id,
  u.code,
  u.name,
  u.unit_type,
  count(m.org_unit_id) as mapping_rows
from public.org_units u
left join model_b_mapping_stage m on m.org_unit_id = u.id
group by u.id, u.code, u.name, u.unit_type
having count(m.org_unit_id) <> 1
order by u.unit_type, u.code;

-- 5) Parent/child tenant consistency. Every mapped child and its direct parent
-- must resolve to the exact same Company + Concern pair.
select
  child.id as child_org_unit_id,
  child.code as child_code,
  parent.id as parent_org_unit_id,
  cm.company_id as child_company_id,
  pm.company_id as parent_company_id,
  cm.concern_id as child_concern_id,
  pm.concern_id as parent_concern_id
from public.org_units child
join public.org_units parent on parent.id = child.parent_id
left join model_b_mapping_stage cm on cm.org_unit_id = child.id
left join model_b_mapping_stage pm on pm.org_unit_id = parent.id
where cm.org_unit_id is null
   or pm.org_unit_id is null
   or cm.company_id is distinct from pm.company_id
   or cm.concern_id is distinct from pm.concern_id
order by child.unit_type, child.code;

-- 6) Expected inventory count guard. A difference is a stop condition, not
-- permission to invent missing mapping rows.
select
  count(*) as live_org_unit_count,
  (count(*) = 947) as matches_audit_baseline_947
from public.org_units;

-- Read results above. Any row returned by checks 2-5, any missing unit in
-- check 1/4, or a false count guard means STOP. This script intentionally
-- does not write the mapping into org_units or any production table.

rollback;
