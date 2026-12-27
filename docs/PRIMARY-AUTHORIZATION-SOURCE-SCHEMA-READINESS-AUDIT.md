# Primary Authorization Source Schema Readiness Audit

Date: 2026-12-26  
Branch: \`feature/ims-reminder-voice-alert\`  
Status: REPOSITORY-SOURCE REVIEW ONLY — GLOBAL READINESS: REVIEW REQUIRED

## 1. Purpose

Establish whether the existing shared Distributor, tenant membership, employee role/scope and organization hierarchy sources are sufficiently defined to implement the Primary Order Submit authorization helper safely.

This audit reads repository migrations and existing Primary design artifacts. It does not query a live Supabase project, establish which migrations are applied, inspect live rows, repair records, or authorize a schema change.

## 2. Executive result

The repository establishes useful canonical source candidates, but it does **not** yet establish a safe end-to-end authorization source contract for the Submit RPC.

| Source | Repository evidence | Readiness |
|---|---|---|
| Company / Concern | Tenant migration defines active Company, Concern and composite Concern/Company identity | Schema candidate present; live application and row integrity unknown |
| Distributor / Location | Distributor master points to a canonical Location; tenant columns are proposed by Phase 31B | Blocked: Phase 31B is a guarded candidate and current provisioning is incompatible |
| Distributor tenant membership | \`user_concern_memberships\` exists and is the intended tenant membership source | Blocked: Distributor provisioning path does not establish membership in reviewed function |
| Distributor operational scope | Distributor DB Point fields and \`user_scope_assignments\` are created by provisioning | Review required: must prove exact active scope and avoid confusing tenant membership with job role |
| Employee operational roles | \`user_scope_assignments.role\` has known aliases in migration 0030 | Partial: alias list known, active cardinality and canonical hierarchy semantics not proven |
| Supply Chain role assignment | Phase 31B adds tenant-bound role assignment semantics | Not a substitute for Primary operational role authorization; rollout blocked |
| Org hierarchy | Division → Region → ASM Area → DB Point parent checks are present in provisioning | Partial: live ancestry, uniqueness and all existing row consistency unknown |
| Assigned Depot | Distributor stores assigned Depot Location ID | Blocked until tenant-bound Location identity is valid and Depot active/eligible |
| Primary permission grants | Primary-owned registry design exists without seeded grants | Not deployed; no executable authorization API |

**Decision:** Do not implement or activate the Submit RPC authorization helper yet. Continue only with repository documentation and read-only, disposable-environment preparation until the shared tenant/provisioning blockers are resolved.

## 3. Canonical source contract

The future Primary helper must resolve, not accept from the client:

1. Actor: \`auth.uid()\`.
2. Target Distributor: \`supply_chain_distributors.id\`.
3. Canonical Distributor Location: \`supply_chain_distributors.location_id\` → \`supply_chain_locations.id\`.
4. Tenant pair: Company and Concern from that canonical Location, checked against active Company and Concern records.
5. Membership: exact active \`user_concern_memberships\` row for actor + Company + Concern.
6. Distributor identity: actor must equal the active Distributor's \`user_id\`.
7. Employee identity: active \`user_scope_assignments\` rows and verified role alias/scope; role must not be inferred from membership \`role_key\`.
8. Hierarchy: canonical DB Point and its active Area, Region and Division ancestry.
9. Depot: active Depot Location in the same Company/Concern as the Distributor Location.
10. Permission: explicit active \`primary.order.submit\` grant whose subject and scope contain the target Distributor.

No client-provided actor, role, Company, Concern, DB Point, Location, Depot, or permission value may override these sources.

## 4. Confirmed repository findings

### 4.1 Tenant directory

Migration \`20261223100000_concern_tenant_and_password_isolation.sql\` defines:
- \`companies\` with \`is_active\`;
- \`concerns\` with \`company_id\`, \`is_active\`, and unique \`(id, company_id)\`;
- \`user_concern_memberships\` with \`user_id\`, \`company_id\`, \`concern_id\`, \`role_key\`, \`is_primary\`, \`is_active\`, and unique \`(user_id, concern_id)\`.

Membership role keys are tenant-membership labels: \`platform_super_admin\`, \`company_admin\`, \`concern_admin\`, \`member\`. They are not SO/ASM/RSM operational roles.

### 4.2 Operational employee role aliases

Migration \`0030_admin_distribution_setup.sql\` expands \`user_scope_assignments.role\` to include:
- \`so\`, \`sales_officer\`;
- \`asm\`;
- \`rsm\`, \`region_manager\`;
- \`zone_manager\`, \`division_manager\`, \`national_admin\`, \`mis\`, \`system_admin\`, \`it\`, \`admin_department\`, \`admin\`, \`distributor\`.

This is evidence of accepted strings in that migration, not proof that every alias is in use, equivalent, unique, or safe to map to the same Primary permission. Before implementation, inspect the exact table DDL, indexes, active rows, assignment lifecycle and scope cardinality. Establish an explicit, approved Primary alias mapping. Unknown or conflicting active assignments must fail closed.

### 4.3 Distributor provisioning mismatch

Migration \`0030_admin_distribution_setup.sql\` creates Distributor Location and Distributor rows and provisions operational scope/role records.

Migration \`0031_distributor_auto_code_common_password.sql\` replaces \`admin_create_distributor_setup\`; the reviewed replacement still inserts into \`supply_chain_locations\` without \`company_id\` and \`concern_id\`, and the reviewed provisioning path does not create an active \`user_concern_memberships\` row.

Phase 31B migration \`20261224211500_phase31b_supply_chain_tenant_enforcement.sql\` adds \`NOT NULL\` Company/Concern columns to Supply Chain Location, role assignment and demand tables. It also explicitly aborts if existing Supply Chain rows are present, requiring explicit mapping first.

Consequences:
- If Phase 31B is applied as written, the existing Distributor provisioning function is incompatible with the new mandatory Location tenant fields unless a later approved replacement supplies them.
- Even if a Distributor record exists, the Primary membership gate will deny it until an authorized process creates the exact active Company/Concern membership.
- A Primary-only workaround must not invent or duplicate the canonical shared tenant identity.
- Existing Supply Chain provisioning must not be changed implicitly as part of Primary implementation.

This is a hard blocker requiring a separately reviewed shared provisioning and legacy tenant-mapping plan.

### 4.4 Hierarchy and Depot

The Distributor provisioning function validates selected Division → Region → ASM Area → DB Point parent relationships and checks that the assigned Depot is an active Depot Location. However, the reviewed provisioning checks do not establish the full tenant pair relationship for every entity, and live records have not been inspected.

The Primary readiness dry-run draft checks additional hierarchy, tenant, membership, operational scope, Supply Chain role and Depot consistency. It assumes Phase 31B columns exist and must not be run until the actual target schema and migration history are confirmed.

## 5. Blocker register

| ID | Blocker | Required evidence / resolution | Gate |
|---|---|---|---|
| AUTH-01 | Live migration state unknown | Read-only migration history and catalog snapshot from explicitly selected target | Must close before schema-bound SQL |
| AUTH-02 | Phase 31B legacy-row guard | Count and map all legacy Locations, role assignments, demands, demand lines/events, Depot batches/ledger; approved tenant mapping | Must close before tenant enforcement |
| AUTH-03 | Distributor provisioning omits tenant pair | Separately approved shared provisioning revision that derives Company/Concern from trusted admin context and writes canonical tenant identity atomically | Must close before new Distributor provisioning |
| AUTH-04 | Distributor provisioning omits membership | Approved idempotent process to create exact active tenant membership and audit event | Must close before Distributor Submit |
| AUTH-05 | Employee role aliases not canonicalized | Explicit Primary mapping of accepted aliases; inspect actual active assignment cardinality and scope | Must close before employee Submit |
| AUTH-06 | Operational scope integrity unknown | Verify SO DB Point, ASM Area, RSM Region ancestry and active assignment uniqueness against canonical org tree | Must close before employee Submit |
| AUTH-07 | Admin/Finance semantics unresolved | Verify existing Admin permission sources; do not grant blanket Submit from role label | Must close before any Admin Submit grant |
| AUTH-08 | Depot tenant eligibility unknown | Verify active Depot Location, same Company/Concern, ownership/assignment policy and canonical DB Point mapping | Must close before Submit readiness |
| AUTH-09 | Primary grants are design-only | Implement reviewed Primary permission registry and trusted grant lifecycle after authorization source gates | Must close before RPC activation |
| AUTH-10 | Live row-level readiness unknown | Run the approved read-only schema preflight and Distributor readiness audit under a read-only role in an authorized non-Production target | Must close before per-account readiness |

## 6. Safe next actions

Permitted without changing Production:
1. Inspect repository migrations and functions further; document exact provisioning call graph and role aliases.
2. Prepare a SELECT-only live schema/migration preflight for an explicitly authorized non-Production target, after its connection and read-only identity are confirmed.
3. Prepare a sanitized fixture manifest for local disposable PostgreSQL tests.
4. Draft a separate shared Distributor tenant-provisioning remediation proposal for user review; do not edit Supply Chain provisioning code until explicitly approved.

Not permitted under this audit:
- applying Phase 31B or any other migration;
- backfilling Company/Concern or membership values by guess;
- modifying Distributor provisioning Edge Functions/RPCs;
- creating memberships, grants, permissions or roles in a live database;
- implementing a SECURITY DEFINER authorization helper against unverified live schema;
- enabling Primary Order submission or changing Production.

## 7. Release decision

**Global authorization source readiness: REVIEW REQUIRED.**

The Submit RPC remains blocked. A Distributor or employee must not be labelled Primary-ready based only on a repository design or an unexecuted dry-run query. Readiness must be demonstrated against the exact target migration state and actual canonical records, with every blocker resolved and evidence retained.

## 8. Evidence and limitations

Reviewed repository sources:
- \`20261223100000_concern_tenant_and_password_isolation.sql\`
- \`0030_admin_distribution_setup.sql\`
- \`0031_distributor_auto_code_common_password.sql\`
- \`20261224211500_phase31b_supply_chain_tenant_enforcement.sql\`
- \`supabase/drafts/primary-distributor-tenant-schema-preflight.sql\`
- \`supabase/drafts/primary-distributor-tenant-readiness-dry-run.sql\`
- \`docs/PRIMARY-DISTRIBUTOR-TENANT-READINESS-AUDIT.md\`
- \`docs/PRIMARY-ROLE-PERMISSION-MATRIX.md\`
- \`docs/PRIMARY-PERMISSION-DATABASE-AND-AUTHORIZATION-CONTRACT.md\`

No live Supabase query, PostgreSQL execution, migration, data repair, membership creation, grant, role, RLS change, RPC implementation, test execution or deployment was performed. Repository evidence does not establish the current Production database state.


## 9. Live Supabase read-only preflight (2026-12-27)

Target project: `self-monitoring-sheet` (`ezfgtfkdjcfhkblnmsxl`, eu-west-1). This section records schema metadata, migration history and aggregate counts only. No user names, account credentials, payment records or individual Distributor records were read. No write statement was executed.

### 9.1 Confirmed live migration state

The live migration history includes:
- `20261223123420 phase24_concern_tenant_password_isolation`
- `20261224155541 phase31b_supply_chain_tenant_enforcement`
- `20261224160424 phase31c_tenant_bound_demand_rpcs`
- `20261224163406 phase31d_supply_chain_frontend_support`
- `20261224164708 phase33_secure_supply_chain_master_import`
- `20261225102350 founder_supply_chain_workflow_access`
- `20261225102500 founder_depot_inventory_read_access`

Thus the earlier repository-only assumption that Phase 31B/31C were not live is superseded for this target: those migrations are recorded as applied. The live catalog confirms tenant columns and composite Concern/Company constraints on Supply Chain locations and role assignments.

### 9.2 Live catalog facts

| Table | Live state |
|---|---|
| `org_units` | 947 rows; RLS enabled; no `company_id` or `concern_id` columns |
| `user_scope_assignments` | 506 rows; RLS enabled; role + org_unit scope, no tenant columns |
| `companies` | 1 row; RLS enabled |
| `concerns` | 1 row; RLS enabled |
| `user_concern_memberships` | 502 rows; RLS enabled; exact user/Company/Concern membership |
| `supply_chain_locations` | 0 rows; RLS enabled; Company/Concern NOT NULL and composite Concern/Company FK |
| `supply_chain_role_assignments` | 0 rows; RLS enabled; tenant pair and role/location fields |
| `supply_chain_depot_inventory_batches` | 0 rows; RLS enabled |
| `supply_chain_depot_inventory_ledger` | 0 rows; RLS enabled |
| `supply_chain_distributors` | Not present in the live public schema |
| `primary_orders`, `primary_order_lines`, `primary_order_idempotency` | Not present in the live public schema |

The live `user_scope_assignments.role` constraint accepts: `so`, `asm`, `rsm`, `zone_manager`, `division_manager`, `national_admin`, `system_admin`, `admin`, `mis`, `it`. The membership `role_key` constraint is limited to `platform_super_admin`, `company_admin`, `concern_admin`, and `member`. These remain separate concepts.

### 9.3 Aggregate live row counts

- Organization units: 3 Zone, 11 Division, 21 Region, 75 ASM Area, 419 DB Point, 418 SO.
- Active employee operational assignments: 418 SO, 59 ASM, 15 RSM, 1 Zone Manager, 1 Division Manager, 1 National Admin, 6 Admin, 1 System Admin, 1 MIS. One inactive ASM and one inactive RSM assignment also exist.
- Active Concern memberships: 501 `member`, 1 `concern_admin`.
- Supply Chain role assignments, locations, Depot batches and Depot ledger rows: zero.

These are aggregate counts only. They do not prove that individual role assignments have valid ancestry or that memberships are operationally compatible.

### 9.4 Updated readiness decision

The live target confirms Phase 31B/31C are applied, but the canonical Distributor/Location/Depot population is empty and the Distributor master table is absent. The Organization hierarchy remains unowned by Company/Concern in the live schema. Therefore:

1. Do not deploy the read endpoint or enable Distributor Submit.
2. Do not infer the tenant ownership of the 947 existing organization units from the single Company/Concern row or from labels, codes, current membership or geography.
3. A separately approved owner mapping register is still required before any Model B hierarchy migration/backfill.
4. A new canonical Distributor master/provisioning design must be reviewed against the already-applied Phase 31B/31C schema; the old pre-31B migration assumptions must not be reused.
5. Depot stock cannot be treated as available because the live batch and ledger tables are empty.
6. Continue only with code-level contracts, sanitized disposable tests and reviewed design until mapping, Distributor identity, assignment, Location and Depot sources are established.

This live preflight supersedes only the "live state unknown" statements above. It does not close AUTH-02 through AUTH-10, authorize a migration, or authorize Production writes.


## 10. Live organization hierarchy integrity preflight (2026-12-27)

A second SELECT-only aggregate check was run against `public.org_units`. It checked parent existence, parent/child type sequence, root count, global duplicate codes and effective-date consistency.

| Check | Result |
|---|---:|
| Root Zone rows | 3 |
| Orphan parent references | 0 |
| Parent/child type mismatches | 0 |
| Duplicate code groups (global) | 0 |
| Active rows with expired effective_to | 0 |
| effective_to earlier than effective_from | 0 |

Observed parent relations:
- 11 Division → Zone
- 21 Region → Division
- 75 ASM Area → Region
- 419 DB Point → ASM Area
- 418 SO → DB Point

This establishes that the currently stored parent-type chain is structurally consistent for the checked rules. It does **not** establish Company/Concern ownership, semantic correctness of any branch, or that the three Zone roots belong to the one live Concern. The absence of duplicate codes globally also does not authorize using codes as tenant ownership evidence.

### Mapping gate

Any future Model B mapping must be supplied by an authorized business owner as an explicit, reviewable mapping register keyed by immutable `org_units.id`, with the exact `company_id` and `concern_id` for each unit. Before any backfill, a disposable validation must reject:
- missing or duplicate org-unit mappings;
- inactive or mismatched Company/Concern pairs;
- child and parent units assigned to different tenant pairs;
- mappings that do not cover all 947 rows;
- any attempt to infer tenant ownership from names, codes, geographic labels, or the current user's membership.

No mapping register was supplied or created in this preflight. No org_units row was updated.
