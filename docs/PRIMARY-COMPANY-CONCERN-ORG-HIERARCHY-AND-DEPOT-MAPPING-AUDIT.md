# Primary Company–Concern–Organization Hierarchy–Depot Mapping Audit

Date: 2026-12-26  
Branch: \`feature/ims-reminder-voice-alert\`  
Status: REPOSITORY MIGRATION REVIEW ONLY — GLOBAL READINESS: REVIEW REQUIRED

## 1. Purpose and conclusion

This audit checks whether repository-defined relationships are sufficient to prove that a Distributor's Company, Concern, Division, Region, Area, DB Point, Distributor Location and assigned Depot belong to one authorized organizational/tenant context.

**Conclusion:** The repository defines a parent-child organization hierarchy and a proposed Company/Concern tenant pair on Supply Chain Locations. It does not yet establish a complete, enforceable tenant ownership chain from Company/Concern through Division, Region, Area and DB Point. The existing Distributor master stores several independent organization IDs and a Location ID, but the reviewed DDL does not enforce that all these values agree through composite constraints. Depot tenant equality is enforced for Supply Chain Demand only after the Phase 31B candidate migration; the Distributor-to-Depot assignment itself is not shown with a composite tenant FK.

Therefore Primary authorization must remain blocked until the authoritative hierarchy-to-tenant mapping rule is confirmed and validated against the actual target database.

## 2. Source evidence

Reviewed repository sources:
- \`supabase/migrations/20261223100000_concern_tenant_and_password_isolation.sql\`
- \`supabase/migrations/0030_admin_distribution_setup.sql\`
- \`supabase/migrations/0031_distributor_auto_code_common_password.sql\`
- \`supabase/migrations/20261224211500_phase31b_supply_chain_tenant_enforcement.sql\`
- \`supabase/migrations/20261224170000_depot_inventory_foundation.sql\`
- \`docs/PRIMARY-TENANT-MAPPING-AND-AUTHORIZATION-REVIEW.md\`
- \`docs/PRIMARY-SHARED-DISTRIBUTOR-TENANT-PROVISIONING-IMPLEMENTATION-PLAN.md\`

This is source repository inspection only. It does not establish applied migrations, live schema, actual records or external provisioning behavior.

## 3. Relationship findings

### 3.1 Company and Concern

The tenant-directory migration defines:
- \`companies(id, is_active, ...)\`;
- \`concerns(id, company_id, is_active, ...)\`;
- unique \`concerns(id, company_id)\`;
- \`user_concern_memberships(user_id, company_id, concern_id, is_active, ...)\`;
- a composite membership FK \`(concern_id, company_id)\` → \`concerns(id, company_id)\`.

This is a sound Company–Concern pair at the tenant-directory level. It does not, by itself, map any organization unit to a Company or Concern.

### 3.2 Organization hierarchy

The reviewed Distributor provisioning function validates the following immediate parent chain:
- Division: \`org_units.unit_type='division'\`;
- Region: \`unit_type='region'\` and \`parent_id=Division.id\`;
- Area: \`unit_type='asm_area'\` and \`parent_id=Region.id\`;
- DB Point: \`unit_type='db_point'\` and \`parent_id=Area.id\`;
- all selected units must be active.

This verifies a parent-child chain at provisioning time, assuming the rows and function definition match the target schema. The reviewed provisioning DDL does not attach Company/Concern IDs to these \`org_units\` rows or enforce a tenant ownership relationship for them.

The repository evidence reviewed here therefore supports a hierarchy, but not the proposition that a given Division/Region/Area/DB Point is owned by one particular Company/Concern. Do not infer that relationship from a region name, code, user profile or Depot assignment.

### 3.3 Distributor Location and Distributor master

The Distributor master has:
- \`user_id\` unique;
- \`location_id\` unique and FK to \`supply_chain_locations(id)\`;
- separate Division, Region, Area and DB Point UUID references;
- \`assigned_depot_location_id\` FK to \`supply_chain_locations(id)\`;
- active flag.

The reviewed schema does not add composite FKs from the Distributor's four organization IDs to prove their parent chain, nor a composite FK that proves its Location's \`org_unit_id\` equals \`db_point_area_unit_id\`.

The provisioning function checks the parent chain and writes the chosen IDs, but a write-time check in one function is not a durable relational constraint against later edits, imports or other privileged writers. Primary must re-check canonical consistency at transaction time and the shared master owner should consider appropriate relational constraints in a separately approved change.

### 3.4 Tenant-bound Supply Chain Location and role assignment

The Phase 31B candidate adds \`company_id\` and \`concern_id\` to \`supply_chain_locations\` and \`supply_chain_role_assignments\`, with composite FKs to the Concern directory.

It adds a unique key on \`supply_chain_locations(company_id, concern_id, id)\` and a composite role-assignment FK to its Location, ensuring a role assignment's tenant pair matches the linked Location.

It does **not** add Company/Concern columns to \`org_units\` or enforce a direct FK from the Distributor's stored Division/Region/Area/DB Point IDs to a tenant-bound organization hierarchy. Thus tenant identity on a Location does not automatically prove that its DB Point or the Distributor's other organization IDs belong to that tenant.

### 3.5 Assigned Depot

The Distributor stores \`assigned_depot_location_id\` as a plain FK to a Location ID. The reviewed provisioning function checks that the selected row is an active Depot Location, but does not compare its Company/Concern to the Distributor Location because the reviewed function predates the tenant columns.

Phase 31B adds a composite tenant FK for Supply Chain Demand's Distributor Location and Depot Location. This is useful for Demand rows once the migration is safely applied, but it does not create a composite FK directly on \`supply_chain_distributors(tenant, assigned_depot_location_id)\`, because that Distributor table has no tenant pair in the reviewed DDL.

The Primary server must resolve both Distributor and Depot through their canonical Location rows and compare the exact Company/Concern pair. The business owner must confirm whether cross-Concern Depot fulfillment is ever allowed. Until that rule is approved, safest default is to reject a cross-tenant assigned Depot.

### 3.6 Depot inventory batches

The Depot inventory foundation references \`depot_location_id\` to \`supply_chain_locations(id)\` and stores SKU and batch quantities. It was designed as a read-only stock foundation in the reviewed migration. Phase 31B's candidate migration adds a fail-closed legacy-row guard and requires explicit tenant mapping before adding tenant columns to Locations and related Supply Chain records.

Do not assume Depot batch records are tenant-clean merely because the parent Location is later tenant-bound. Live parent/child integrity and actual migration state remain unknown.

## 4. Main gaps and risk

| ID | Finding | Risk | Required resolution |
|---|---|---|---|
| MAP-01 | No verified Company/Concern ownership mapping on \`org_units\` | Cannot prove an organizational unit belongs to the Distributor tenant | Owner confirms global hierarchy or supplies authoritative tenant mapping |
| MAP-02 | Distributor stores four independent hierarchy IDs | IDs may disagree despite individual FKs | Validate exact parent chain and consider approved composite/trigger constraints |
| MAP-03 | Distributor Location DB Point vs Distributor DB Point not relationally tied | Location and Distributor may disagree | Enforce equality in provisioning and server-side Submit; consider shared-master constraint |
| MAP-04 | Assigned Depot FK is ID-only in reviewed Distributor DDL | Cross-tenant Depot can be assigned | Validate exact Location tenant pair; approve cross-tenant policy |
| MAP-05 | Phase 31B is a candidate with empty-table guard | Migration may abort on existing rows | Read-only inventory and approved row-by-row mapping plan |
| MAP-06 | Current provisioning omits tenant pair and membership | New Distributor cannot satisfy tenant enforcement/Primary gate | Separately approved shared provisioning correction |
| MAP-07 | No live schema/row inspection | Source code may differ from target | Authorized read-only target preflight |
| MAP-08 | Existing privileged writers/imports not exhaustively proven | Later writes may bypass one-time validation | Inventory every writer and coordinate shared constraints |

## 5. Required authoritative mapping decision

The data owner must explicitly choose one of these models:

**Model A — Global organization hierarchy:** Division → Region → Area → DB Point are global and are not owned by a Company/Concern. If so, document this as a deliberate business invariant, define whether one Distributor may be associated with any tenant-independent org unit, and validate scope using the global hierarchy plus tenant membership separately.

**Model B — Tenant-owned hierarchy:** Each org unit belongs to exactly one Company/Concern or to a defined ancestor tenant. Identify the authoritative mapping table/columns, uniqueness rules, parent inheritance behavior, cross-tenant parent prohibition and migration/backfill evidence.

**Model C — Explicit mapping bridge:** Keep existing \`org_units\` unchanged and introduce a separately owned mapping relation between Company/Concern and permitted Division/Region/Area/DB Point IDs. Define lifecycle, effective dates, uniqueness, audit, RLS, write ownership and how org moves affect existing Distributor records.

No model is approved by this audit. Do not create a bridge table or add columns until the owner selects and approves a model.

## 6. Required read-only live audit

After an authorized target and read-only credential are explicitly selected, inspect:
1. Applied migration history and actual table/constraint/index definitions.
2. Every Company and Concern active/inactive state.
3. Every Distributor with its canonical Location and tenant pair.
4. Location type, active state, org_unit_id and tenant pair.
5. Distributor's Division/Region/Area/DB Point IDs and the full parent chain.
6. Whether Location.org_unit_id exactly equals Distributor.db_point_area_unit_id.
7. Assigned Depot Location type, active state and Company/Concern pair.
8. Tenant memberships for Distributor Auth users.
9. Duplicate/conflicting active memberships and operational assignments.
10. Depot inventory batches/ledger rows whose parent Depot or tenant mapping is missing/inconsistent.
11. Every provisioning/import/update function or Edge Function that writes any of these relations.

Report stable IDs and counts. Do not repair or infer missing values during the audit. If the target schema lacks a field referenced by a dry-run query, stop and prepare a version-specific read-only query rather than altering the schema.

## 7. Primary runtime authorization contract

Until the mapping model is approved and live evidence passes, Primary Submit must fail closed.

For each Submit transaction, the server must:
- derive actor from \`auth.uid()\`;
- resolve Distributor by immutable Distributor ID;
- resolve active linked Distributor Location;
- derive Company/Concern only from that canonical Location;
- verify active Company and Concern and exact active membership;
- verify Distributor user identity or the employee's separately approved operational role/scope;
- validate all four Distributor org IDs against the actual active parent chain;
- require Location.org_unit_id to equal the Distributor DB Point;
- resolve the assigned Depot from its canonical Location and compare Company/Concern according to the approved Depot policy;
- derive all values server-side; ignore client actor, tenant, org hierarchy and Depot authority claims;
- record a snapshot of the canonical mapping on the Primary order for audit.

No client-selected tenant, Depot or hierarchy value may override canonical master data.

## 8. Release gates

- [ ] Owner approves Model A, B or C.
- [ ] Owner approves cross-Concern Depot policy.
- [ ] Live migration state and target schema are confirmed read-only.
- [ ] Legacy rows have approved mapping evidence; unresolved records remain blocked.
- [ ] Distributor Location and master hierarchy consistency is proven.
- [ ] Distributor provisioning is separately corrected and tested.
- [ ] All writers/imports that can mutate mapping fields are inventoried.
- [ ] Primary authorization contract and security tests reflect the approved model.
- [ ] Financial and Depot stock release gates are separately closed.
- [ ] Explicit staging and Production approvals are obtained.

## 9. Status and boundaries

**Global status: REVIEW REQUIRED. Primary Submit remains blocked.**

This audit is a repository-source design review only. No live Supabase query, PostgreSQL execution, migration, data repair, mapping bridge, constraint, RPC, role, grant, membership, RLS change, deployment or Supply Chain workflow change was performed. No test is claimed to have passed.
