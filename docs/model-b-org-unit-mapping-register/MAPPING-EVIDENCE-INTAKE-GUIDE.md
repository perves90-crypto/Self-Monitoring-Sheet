# Model B — Organization Unit Mapping Evidence Intake

## Purpose
Collect authoritative Company/Concern ownership evidence for every existing Organization Unit before enabling tenant isolation for Primary Demand and Distributor operations.

## Scope
The current read-only inventory baseline is 947 Organization Units:
- Zone: 3
- Division: 11
- Region: 21
- ASM Area: 75
- DB Point: 419
- SO: 418

Re-run the read-only inventory query and validator before using this template. The 947 count is a historical baseline, not a guarantee that the live inventory is unchanged.

## Required handling
1. Export the current Organization Unit IDs, codes, names, unit types and parent IDs from the live system. Keep those fields unchanged; do not create or rename units in this exercise.
2. The authorized business owner must identify the actual Company and Concern for each unit using an authoritative company/concern assignment source.
3. Record a traceable evidence reference for each mapping (approved organization chart, signed assignment register, formal instruction, or controlled internal record).
4. Record the approving person's identity/role and approval timestamp. A preparer is not automatically the approver.
5. Have the owner confirm whether the Company/Concern catalog is complete. The current catalog snapshot showed one active Company and one active Concern, but that alone does not prove all 947 units belong to them.
6. Check that every parent and child has the exact same Company + Concern pair. Any genuine cross-tenant hierarchy must be escalated for an explicit architecture decision; do not silently override the rule.
7. Run the safe validator SQL after the evidence-backed register is completed. Resolve every error before requesting implementation approval.

## Field definitions
- `org_unit_id`: immutable UUID from `public.org_units.id`.
- `org_unit_code`, `org_unit_name`, `unit_type`, `parent_org_unit_id`: exported reference fields; do not infer tenant ownership from them.
- `company_id`, `concern_id`: exact UUIDs from the verified live Company and Concern catalogs.
- `evidence_reference`: controlled document/ticket/register ID or secure reference; do not paste confidential document contents into Git.
- `evidence_date`: date of the source evidence.
- `approved_by`, `approver_role`, `approved_at`: accountable approval record.
- `notes`: exception explanation only; notes do not replace evidence or approval.

## Stop conditions
- Missing, duplicate, inactive, or unknown Company/Concern.
- Missing evidence or approver.
- Parent/child Company or Concern mismatch.
- Organization Unit inventory changed and has not been reconciled.
- Business owner cannot confirm catalog completeness.
- Any proposed mapping relies only on code, name, geography, hierarchy, Depot, or current user membership.

## Security and privacy
The CSV is a blank template. Do not commit real employee, distributor, or internal ownership data to a public repository. Keep completed mapping registers in an approved restricted business location and share only the minimum necessary evidence references. This document and template do not authorize any production database change.

## Files
- `model-b-org-unit-mapping-register-template.csv`: blank intake structure.
- `model-b-org-unit-tenant-mapping-validator.sql`: temporary-table-only validation script; run in one SQL Editor session after populating its staging insert section.
- `tenant-reference-catalog.csv`: environment-specific reference snapshot; re-verify before use in another environment.
