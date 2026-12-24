# Phase 32 — Supply Chain Master Data Import (Preview-Only)

## Status

Implementation is limited to workbook generation, client-side schema/content validation, preview, and downloadable validation results. It does not write to Supabase, create locations, create role assignments, create Auth users, or change tenant membership. No production migration is included in this phase.

## Workbook

The sample workbook contains four required sheets:

1. **Central Depots** — the seven approved Central Depot names, editable official Depot Codes, address, and active flag.
2. **Factories** — Factory Code, name, address, and active flag.
3. **Distributor Master** — Division, Region, Area, DB Point Area, Assigned Depot Code, DB ID, DB Name, address, mobile number, Login ID, Distributor Code, and active flag.
4. **Role Assignments** — Employee ID/name/designation, Supply Chain Role, Org Unit Type/Code, Location Code, Primary Assignment, and active flag.

The Instructions sheet states:
- every active Factory may supply every active Central Depot; no restrictive Factory-to-Depot mapping is required;
- each Distributor has exactly one permanent default Depot for normal demand and delivery;
- a different Depot for a specific demand remains a future Distribution Management approval exception, with reason and audit trail, and does not rewrite the permanent default;
- DB Point Area is the Distributor hierarchy label (not TV Point);
- SAMPLE rows are fictional and must be replaced or removed;
- passwords, bank details, deposit slips, NID numbers, and other sensitive information must not be included.

## Preview validation

The browser validates the workbook only:
- all four required worksheets and all required column headers;
- at least one row in each required worksheet;
- all seven approved Central Depot names are present;
- duplicate Depot, Factory, Distributor, DB ID, Login ID, and employee-role-scope keys within the workbook;
- every Distributor has the required hierarchy and identity fields and references a Depot Code present in the workbook;
- role names are restricted to the approved Supply Chain role list;
- Distributor, Depot, and Factory role assignments reference a matching location code in the workbook;
- Primary, ASM, and RSM assignments provide both Org Unit Type and Org Unit Code;
- active and primary flags are YES/NO;
- each employee has exactly one active primary assignment in the workbook;
- SAMPLE rows are reported as warnings;
- an Excel Validation Report can be downloaded.

The preview does **not** claim that a code or employee exists in the live database. It cannot authoritatively verify existing database duplicates, employee/Auth identity, active Company + Concern membership, org-unit ancestry, active role scope, privileged actor permissions, or current rows. These checks must be performed server-side before any future write.

## Required secure-import contract (future separately approved phase)

A future import implementation must:
1. derive Company, Concern, actor, and allowed scope from the authenticated server session and active membership; never trust workbook tenant/user/role/approval columns;
2. validate all referenced org_units, locations, employee profiles, and active tenant memberships against the selected Company + Concern;
3. enforce tenant-scoped unique codes, one active primary role per user/company/concern, role-to-location type matching, and exactly one active default Depot per Distributor;
4. resolve each Distributor's Assigned Depot Code to an active Depot in the same Company + Concern and store that Depot ID in the Distributor location's parent_location_id;
5. ensure all factories remain eligible to supply all Central Depots unless a later explicit routing policy is approved;
6. return a complete row-level preview and errors before any write;
7. apply accepted rows atomically, idempotently, with audit events and server-side RLS/SECURITY DEFINER permission checks;
8. never create Auth accounts or set passwords as a side effect of master-data import;
9. never hard-delete posted/ledger/audit records; master-data deactivation must preserve history and reject unsafe references;
10. provide a dry-run/preflight result and a separately approved commit operation.

## Safety boundary

No production rows or migration are changed by Phase 32 preview code. Merge, deployment, production migration, and any actual master-data import require separate explicit approval.
