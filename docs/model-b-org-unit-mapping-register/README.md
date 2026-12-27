# Model B — Organization Unit Tenant Mapping Register

This is a controlled, evidence-based register for assigning each existing Organization Unit to exactly one Company and one Concern.

## Files
- `model-b-org-unit-mapping-register.sql`: read-only export query. It lists the existing org unit and direct parent metadata, with Company/Concern fields deliberately blank.
- `model-b-org-unit-mapping-register-template.csv`: blank header template for review and approval.

## Required controls
1. Export the current `public.org_units` inventory using the SQL query.
2. Confirm the export contains the expected 947 rows. If the count differs, stop and investigate.
3. Fill Company and Concern IDs only from an authoritative, approved organizational source.
4. Record an evidence reference and the approving authority for every mapping.
5. Every unit must map to exactly one Company/Concern pair.
6. Every parent and child must have the same Company/Concern pair.
7. A Concern must belong to one Company. A Company may have multiple Concerns.
8. Do not infer ownership from unit names, codes, geography, current user membership, or nearby units.
9. Leave uncertain records as `UNMAPPED`; do not guess.
10. This register is a review artifact only. It does not apply schema changes or update Production data.

## Mapping status vocabulary
- `UNMAPPED` — no authoritative mapping supplied.
- `DRAFT` — proposed, not approved.
- `APPROVED` — evidence and authorized approval recorded.
- `REJECTED` — proposed mapping rejected; explain in reviewer notes.

## Required approval evidence
For each `APPROVED` row, retain the authoritative source/reference, approver identity, and approval timestamp. Do not mark a row approved based only on a verbal assumption.

## Current live-schema limitation
The live `org_units` table has no Company/Concern columns. This register does not add them. A separately reviewed Model B migration and provisioning design will be required after the complete mapping is approved and validated.
