# Model B — Additive Migration and Secure Provisioning Blueprint

Date: 2026-12-27
Status: IMPLEMENTATION BLUEPRINT ONLY — NOT AN EXECUTABLE MIGRATION
Decision basis: Product owner selected Model B (tenant-owned hierarchy).
Branch: `feature/ims-reminder-voice-alert`

## 1. Scope and safety boundary

This blueprint translates the approved Model B decision into a staged implementation contract. It is not SQL to run and does not authorize a staging or Production change.

No live database was queried. No migration was applied. No existing row, membership, scope, Distributor, Location, Depot or permission was changed.

The implementation must be additive and fail closed. Legacy rows remain usable by existing modules according to their current behavior until a separately approved migration and rollout. Primary Demand access remains disabled for any unresolved tenant mapping.

## 2. Exact ownership model

- `companies` owns one or more `concerns`.
- Every `org_units` row must eventually own exactly one `company_id` and `concern_id`.
- Every Zone is a root. A Zone and all descendants (Division → Region → ASM Area → DB Point → SO) share the exact same Company/Concern pair.
- A Concern must belong to the same Company stored on the organization unit.
- An operational assignment obtains its tenant from its referenced organization unit; active membership in that exact Company/Concern is independently required.
- Distributor canonical Location, hierarchy references, operational scope, role assignment, active membership and assigned Depot must resolve to the same tenant.
- A user may hold memberships in multiple Concerns only where each operational scope independently matches that Concern. Membership does not grant operational scope or Primary Order permission.

No tenant identity may be inferred from organization names, codes, geographic labels, DB names, current user membership, existing Depot mapping or row order.

## 3. Migration stages — separate reviewed migration files

### Stage B1 — Add nullable ownership columns and integrity keys

Candidate changes to `org_units`:
- Add nullable `company_id uuid` and `concern_id uuid`.
- Add composite FK `(concern_id, company_id) → concerns(id, company_id)`.
- Add unique key `(id, company_id, concern_id)` for tenant-safe self references.
- Add composite self-parent FK `(parent_id, company_id, concern_id) → org_units(id, company_id, concern_id)`.
- Keep the existing Zone-root and unit-type rules. The composite self-FK uses a NULL parent for Zone roots; test PostgreSQL MATCH behavior explicitly.
- Add indexes for Company/Concern traversal and parent lookups.
- Do not set a default tenant and do not make the columns NOT NULL yet.

Why nullable first: existing rows have no authoritative tenant mapping. A NOT NULL change would either fail or encourage an unsafe default.

### Stage B2 — Owner-approved legacy mapping register

Create a controlled mapping register, not an automatic inference:
- One approved row per Zone root: `org_unit_id`, `company_id`, `concern_id`, evidence reference, approver identity, approval timestamp, decision status and audit reference.
- Enforce one mapping per Zone root and valid Concern/Company pairing.
- Only explicitly approved mappings can be applied.
- Descendants receive the same pair only through a deterministic recursive traversal from an approved Zone root; abort a root's backfill if any descendant is orphaned, crosses a root, has invalid parent type, forms a cycle, or is already assigned a conflicting pair.
- Record before/after values in a durable audit artifact. Never overwrite a non-null conflicting tenant pair automatically.
- No approval evidence means no backfill for that tree.

The mapping register is not populated by this blueprint.

### Stage B3 — Validate and enforce organization ownership

After all rows are mapped and independently reconciled:
- Add a NOT VALID check requiring both ownership columns to be non-null, then validate it.
- Validate the composite Concern/Company FK and same-tenant parent FK.
- Keep the Zone root with null parent; all non-root units require a parent.
- Add a trigger or equivalent secured validation for allowed parent unit types, effective dates, active-parent policy and cycle prevention.
- Ensure UPDATE of a parent cannot create a cycle or change only one tenant key in a subtree.
- Decide how a Zone tenant transfer is handled. Default safe behavior: prohibit tenant transfer while descendants, active scopes, Distributor links or business records exist; require a separately audited migration plan.

### Stage B4 — Secure operational scope validation

The existing `user_scope_assignments` table need not duplicate tenant columns if the referenced `org_units` row is authoritative. Add server-side validation so:
- `org_unit_id` resolves to an owned, active, effective unit;
- the user has an active `user_concern_memberships` row for that exact `company_id, concern_id`;
- role is compatible with the unit type under an owner-approved role matrix;
- primary-assignment cardinality follows an approved policy;
- system/platform administrator exceptions are explicit and cannot silently bypass tenant isolation for ordinary users.

The present repository has role aliases (e.g. `asm` / `region_manager`, `rsm` / `region_manager`, legacy `national_admin`, and Distributor roles). Do not normalize them or add a guessed role matrix in the migration. First inventory current active assignments and approve the mapping.

Cross-table membership cannot be guaranteed by a simple FK to the organization unit. Use a narrowly scoped trigger/transactional service function and test race conditions. Client INSERT/UPDATE remains revoked unless an exact secure write path is approved.

### Stage B5 — Distributor provisioning v2

Replace the current provisioning operation only after the tenant-aware schema is deployed in an isolated test environment.

The trusted server flow must:
1. Verify the caller's bearer token and derive the actor identity; ignore any client-supplied actor ID as proof of authorization.
2. Verify the actor has the required active platform/admin permission in an explicitly selected Company/Concern.
3. Verify that Company and Concern are active and the Concern belongs to that Company.
4. Verify Division → Region → Area → DB Point is a complete active parent chain and all units have the exact same Company/Concern.
5. Verify the assigned Depot is an active Depot in that same Company/Concern.
6. Create or link the Auth user through the existing secured account service; Auth user creation is external to the SQL transaction.
7. In one database transaction, create the Distributor Location with tenant keys, Distributor master links, profile, exact membership, operational Distributor scope, tenant-bound role assignment, audit record and idempotency record.
8. Verify the canonical Location points to the exact selected DB Point.
9. Return only the created Distributor's safe identifiers and status.

Idempotency:
- Require a stable request/idempotency key.
- Enforce uniqueness at the database layer.
- On retry after a lost response, return the same committed result; never create a second Location, membership or scope.
- Handle Auth-user creation failure/DB transaction failure with an explicit retry/compensation state. Do not delete an existing Auth user unless ownership and safe compensation are proven.

Do not use the current 0030/0031 provisioning RPC unchanged: it lacks tenant ownership and membership binding.

### Stage B6 — Read isolation and permissions

For every hierarchy, Distributor and Primary read:
- derive `auth.uid()` from the verified session;
- require active Company/Concern membership;
- require active operational scope;
- constrain recursive descendants to the exact same tenant;
- revalidate selected IDs and full ancestry server-side;
- deny stale/inactive/effective-ended units;
- avoid returning other-tenant names, IDs, counts or existence hints.

SECURITY DEFINER functions must have a fixed safe `search_path`, explicit ownership, revoked default EXECUTE, narrowly granted execution and tests for caller identity. RLS policies must not rely on client-supplied tenant IDs.

## 4. Migration and backfill release gates

A migration cannot advance to staging until all are true:
- Exact Supabase project/environment is confirmed.
- Read-only catalog and migration-history inventory is complete.
- Legacy org tree and active scopes are inventoried with stable IDs.
- Every Zone root has an approved mapping register row or is explicitly excluded/blocked.
- All descendants pass structural and tenant consistency checks.
- Distributor/Location/Depot records are reconciled and have approved tenant ownership.
- Role compatibility and multi-membership policies are approved.
- Disposable PostgreSQL tests pass, including concurrent writes and rollback.
- RLS, function grants, SECURITY DEFINER ownership and search_path are independently reviewed.

Production requires a separate explicit approval for exact migration IDs, mapping manifest checksum, function versions, deployment window, rollback and recovery plan.

## 5. Required test cases

| ID | Test | Expected |
|---|---|---|
| B-MIG-01 | Add nullable tenant columns to a populated synthetic legacy tree | No legacy row rewritten |
| B-MIG-02 | Approved Zone mapping | Zone receives exact approved pair |
| B-MIG-03 | Recursive descendant backfill | Every descendant inherits the root's exact pair |
| B-MIG-04 | Missing/ambiguous root mapping | Entire tree remains unmapped and blocked |
| B-MIG-05 | Child has conflicting pre-existing tenant | Backfill aborts; no overwrite |
| B-MIG-06 | Parent/child cross-tenant pair | Composite FK rejects |
| B-MIG-07 | Invalid Concern/Company pair | Composite FK rejects |
| B-MIG-08 | Non-root with null parent | Rejected |
| B-MIG-09 | Zone with parent | Rejected |
| B-MIG-10 | Invalid parent unit type or cycle | Rejected |
| B-MIG-11 | Active scope without exact active membership | Rejected/denied |
| B-MIG-12 | Membership without operational scope | No operational data returned |
| B-MIG-13 | Multi-Concern user, scope only in Concern A | Concern B excluded |
| B-MIG-14 | Distributor chain crosses tenant | Provisioning rejected |
| B-MIG-15 | Location DB Point differs from Distributor DB Point | Provisioning rejected |
| B-MIG-16 | Assigned Depot inactive or cross-tenant | Provisioning rejected |
| B-MIG-17 | Provisioning retry after response loss | Same result; no duplicates |
| B-MIG-18 | Concurrent duplicate idempotency key | One transaction commits |
| B-MIG-19 | Caller substitutes actor/tenant/unit IDs | Server derives actor; rejects unauthorized selection |
| B-MIG-20 | RLS / SECURITY DEFINER / grants | No cross-tenant read or unauthorized function call |

## 6. Explicit unresolved decisions

These are not silently decided by Model B:
- Whether one Concern may have multiple Zone roots (the schema supports this; business confirmation is still needed).
- Exact role-to-unit compatibility matrix and role alias treatment.
- Whether a user may have multiple active operational assignments in one Concern and which one is primary.
- SO scope semantics and whether SO's scope is always exactly one DB Point.
- Authorized business approver for each legacy Zone-to-Concern mapping.
- Whether assigned Depot must always be same Concern (current fail-closed design says yes; confirm before enabling Distributor operations).

## 7. Current status

- Model B ownership decision: approved by product owner.
- This blueprint: prepared from repository migrations and current design.
- Executable migration: not created or applied.
- Legacy mapping register: not populated.
- Distributor provisioning v2: not implemented.
- Live Supabase schema/data: not inspected.
- Staging/Production: unchanged.
- Primary operational access: remains gated.
