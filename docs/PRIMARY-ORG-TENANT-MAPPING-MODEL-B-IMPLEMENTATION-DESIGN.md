# Primary Organization Mapping — Model B Tenant-Owned Hierarchy Design

Date: 2026-12-27
Status: APPROVED MODEL / TECHNICAL DESIGN ONLY — NOT A MIGRATION
Decision: Model B — every organization unit belongs to exactly one Company/Concern.
Branch: `feature/ims-reminder-voice-alert`

## 1. Confirmed business rule

The organization hierarchy is tenant-owned, not global:

**Company → Concern → National/Zone → Division → Region → Area → DB Point → SO**

For the existing organization tree, Zone is the root. Company/Concern is the ownership boundary above the Zone; it is not another selectable organization filter. Each Zone and every descendant must belong to exactly the same Company/Concern pair.

A unit must never be visible to, assigned to, or selected by a user who lacks both:
1. active membership in the exact Company/Concern; and
2. an active operational scope that includes the requested unit.

A Concern belongs to one Company under the existing `concerns(company_id, id)` relationship. A Company may contain multiple Concerns; each organization unit belongs to one exact Concern and therefore one Company.

## 2. Existing repository facts

- `org_units` currently has `parent_id`, `unit_type`, `code`, `name`, `is_active`, effective dates; it has no Company/Concern ownership columns.
- Migration 0013 establishes Zone → Division → Region → ASM Area → DB Point → SO. Zone is the root.
- `user_concern_memberships` already stores exact user / Company / Concern membership and constrains the Concern to the selected Company.
- `user_scope_assignments` currently points to an org unit and stores an operational role, but has no explicit Company/Concern columns.
- Distributor setup stores Division, Region, Area and DB Point IDs; the Distributor Location is a separate record. Existing provisioning does not create the canonical Company/Concern membership and does not tenant-bind the Location.
- Phase 31B is a candidate migration with an empty-table guard for Supply Chain relations. It is not a safe legacy backfill plan and must not be applied as a shortcut.
- Repository files do not prove which migrations or rows exist in the live Supabase project.

## 3. Proposed schema contract (design; not executable migration)

### 3.1 Organization ownership

Add non-null `company_id` and `concern_id` ownership to `org_units`, with:
- composite FK `(concern_id, company_id) → concerns(id, company_id)`;
- unique key `(id, company_id, concern_id)`;
- composite self-parent FK `(parent_id, company_id, concern_id) → org_units(id, company_id, concern_id)`;
- a Zone root must have no parent; all non-root nodes must have a parent;
- parent and child must have the exact same Company/Concern pair;
- unit type parent rules remain Zone → Division → Region → ASM Area → DB Point → SO;
- cycle prevention remains enforced;
- active/effective-date validation is server-side.

Do not add a default Company/Concern. Do not backfill by names, codes, geography or current user membership.

### 3.2 Operational assignments

An active `user_scope_assignments` row is valid only when:
- the user has active membership in the exact Company/Concern owning the assigned org unit;
- the role is valid for the unit type (the exact role matrix must be approved and reconciled with existing role aliases);
- the selected scope is active and effective;
- primary-assignment cardinality follows the approved rule.

The preferred minimal model is to derive Company/Concern from the referenced org unit rather than duplicate ownership columns on `user_scope_assignments`. If a direct tenant key is later needed for query performance or historical snapshots, it must be composite-FK constrained and transactionally consistent.

Tenant membership is not an operational role. A `member` membership does not automatically grant RSM, ASM, SO or Primary permissions.

### 3.3 Distributor relationship

Each Distributor must satisfy all of the following:
- Distributor's Division, Region, Area and DB Point all exist, are active, and form the exact parent chain.
- All four units have one identical Company/Concern pair.
- The Distributor's canonical Location points to that exact DB Point.
- Location, Distributor, operational scope and active membership resolve to the same tenant.
- Assigned Depot must be active and tenant-matched under the current fail-closed policy. Cross-tenant fulfillment remains prohibited unless separately approved.
- Distributor user must have active exact Concern membership and exactly the approved Distributor operational assignment.
- Primary Submit permission remains a separate grant; membership or Distributor provisioning alone does not grant it.

### 3.4 Employee relationship

Every SO / ASM / RSM / Zone / Division / National scope assignment must point to a unit owned by the user's active Concern. A user with memberships in multiple Concerns must not gain cross-Concern visibility from a scope assignment in only one Concern.

The role-to-scope compatibility matrix and multiple-active-assignment policy must be explicitly reconciled before enforcing constraints. Do not silently normalize role aliases or disable existing accounts.

## 4. National-to-DB secure read behavior

The server, not the browser, resolves:
1. authenticated actor from verified bearer token;
2. active Company/Concern memberships;
3. active operational scope assignments;
4. exact tenant-owned organization tree;
5. Distributor records whose canonical DB Point and Location match that tree and tenant;
6. assigned Depot only after same-tenant and active checks.

The cascade returns only descendants within the same exact Company/Concern and within the actor's authorized scope. The browser may submit a selected unit ID as a filter, but the server revalidates the full ancestry, tenant pair, active state and actor scope on every request.

Never trust client-supplied Company ID, Concern ID, role, DB Point, Distributor ID, Depot ID or balance. A mismatch returns a generic authorization error and creates an audit event without leaking other tenant records.

## 5. Legacy mapping and migration order

This is the required order; no schema change should precede the evidence inventory.

### Phase 1 — Read-only target verification
- Verify the exact Supabase project and environment under an authorized read-only account.
- Compare remote migration history and actual catalog with repository migrations.
- Inventory every org unit, parent chain, active scope assignment, Distributor, Location, Depot and membership.
- Report counts and stable IDs; flag missing, conflicting, inactive, orphaned and duplicate relationships.
- Do not update any row.

### Phase 2 — Owner-approved mapping register
For every existing Zone root, record:
- org unit ID, code and name;
- proposed Company ID and Concern ID;
- authoritative source evidence;
- business approver and approval timestamp;
- conflict status and remediation reference.

Every descendant inherits the exact ownership of its parent and must independently validate. Conflicting evidence is blocked for owner review. No mapping may be inferred from a label or Depot.

### Phase 3 — Shared Distributor provisioning redesign
Revise the secured provisioning operation so it receives a trusted authorized tenant context and atomically creates/links:
- tenant-owned Location;
- Distributor master and validated hierarchy references;
- user profile;
- operational Distributor scope;
- tenant-bound Distributor role assignment;
- exact active Concern membership;
- audit and idempotency operation record.

Auth user creation is external to the PostgreSQL transaction; preserve durable retry and safe compensation. Do not treat service-role execution or client-supplied actor ID as proof of Admin authorization.

### Phase 4 — Disposable database verification
Use synthetic tenants and hierarchy. Test:
- same-tenant parent/child success;
- cross-tenant parent/child rejection;
- wrong Company/Concern pair rejection;
- cycle and invalid parent type rejection;
- missing/inactive membership rejection;
- scope outside tenant rejection;
- Distributor hierarchy/Location mismatch;
- cross-tenant Depot rejection;
- multi-Concern user isolation;
- RLS, SECURITY DEFINER ownership, search_path and EXECUTE grants;
- provisioning idempotency, concurrent code allocation and Auth compensation.

### Phase 5 — Staging rollout
Only after separate approval: apply additive migration and matching secured provisioning/API versions to isolated staging, backfill only approved mappings, run full regression and verify the Primary cascade.

### Phase 6 — Production
Requires separate explicit approval for exact migration IDs, backfill manifest, function versions, deployment window, rollback/recovery and data repair. No automatic production rollout.

## 6. Acceptance tests

| ID | Scenario | Expected |
|---|---|---|
| ORG-B-01 | Zone root has valid active tenant | Accepted |
| ORG-B-02 | Child unit has same tenant as parent | Accepted |
| ORG-B-03 | Child unit tenant differs from parent | Rejected |
| ORG-B-04 | Concern does not belong to Company | Rejected by FK |
| ORG-B-05 | Invalid hierarchy parent type | Rejected |
| ORG-B-06 | Hierarchy cycle attempted | Rejected |
| ORG-B-07 | User has membership but no operational scope | No operational hierarchy returned |
| ORG-B-08 | Scope exists but membership is inactive/missing | Denied |
| ORG-B-09 | User belongs to Concern A and has scope in Concern B only | No Concern B data |
| ORG-B-10 | Distributor DB Point differs from Location DB Point | Rejected / blocked |
| ORG-B-11 | Distributor and assigned Depot tenant differ | Rejected / blocked |
| ORG-B-12 | Browser substitutes another tenant or DB ID | Server ignores or rejects; no data leak |
| ORG-B-13 | SO scope is one DB Point | Only that DB Point's permitted data |
| ORG-B-14 | RSM scope is a Region | Only descendants of that Region in that Concern |
| ORG-B-15 | Provisioning retry after response loss | Same committed Distributor; no duplicate |
| ORG-B-16 | Existing legacy unit lacks approved mapping | Remains blocked; no guessed default |

## 7. Open owner confirmations (not implied by Model B)

Model B is selected, but these details are not automatically decided by that selection:
- Can a Company/Concern contain multiple Zone roots?
- Is each Zone root assigned directly to one Concern, with all descendants inheriting it? (Recommended and assumed by this design.)
- Confirm same-tenant-only Depot assignment (current fail-closed default).
- Confirm role-to-unit compatibility, multiple active assignments and SO scope semantics.
- Identify the authorized business owner who approves legacy Zone-to-Concern mapping.

## 8. Current status

- Model B has been selected by the product owner.
- This file is a technical design only.
- No migration, SQL execution, data backfill, RLS change, permission grant, Edge Function, provisioning change or deployment was performed.
- Live Supabase schema and records remain unverified.
- Primary live data access and Submit remain gated until the read-only inventory, owner mapping register, security review and tests pass.


## 9. Repository implementation gap found during next-step review (2026-12-27)

The reviewed source migrations expose concrete blockers to Model B:

1. Base `org_units` (0001 + 0013) has no `company_id` or `concern_id`. The current Zone → Division → Region → ASM Area → DB Point → SO tree is structurally hierarchical but not tenant-owned.
2. The Distributor provisioning RPC in 0030/0031 inserts a Distributor Location without Company/Concern identity, creates a Distributor operational scope, and creates a Supply Chain Distributor role assignment. It does not create `user_concern_memberships`.
3. The same provisioning RPC checks each Division/Region/Area/DB Point parent relationship, but it does not verify a single Company/Concern owner for the full chain.
4. It validates that the assigned Depot is an active Depot, but does not establish same-tenant ownership.
5. Phase 31B adds Company/Concern fields to selected Supply Chain tables only. It does not add tenant ownership to `org_units` or bind existing `user_scope_assignments` to an exact Concern. It is explicitly a candidate migration and aborts when existing Supply Chain rows exist.

### Required consequence

Do not treat Model B as implemented merely because Company/Concern membership tables exist. The organization tree and Distributor provisioning still need a separately reviewed, additive tenant-ownership design and evidence-based legacy mapping.

A SELECT-only schema and hierarchy preflight was added at:
`supabase/drafts/primary-model-b-readonly-schema-and-org-inventory.sql`.

It inventories actual public columns and constraints, checks the base hierarchy's root/orphan structure, and deliberately stops short of tenant readiness. It must be run only by an authorized read-only operator after the target environment is confirmed. It has not been executed against any database.

### Current status

- Repository source review: completed for the cited migrations.
- Live Supabase schema/data verification: not performed.
- Legacy Zone-to-Concern ownership register: not created; source evidence and business owner approval are required.
- Model B tenant schema migration: design work only; not implemented or applied.
- Distributor provisioning tenant binding: not implemented.
- Production/staging data and permissions: unchanged.
