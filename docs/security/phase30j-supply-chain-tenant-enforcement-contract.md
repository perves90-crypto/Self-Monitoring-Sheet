# Phase 30J — Supply Chain tenant enforcement implementation contract

**Prepared:** 2026-12-24  
**Basis:** Phase 30I read-only inspection of the live Production Supabase schema and RPC bodies.  
**Scope:** Supply Chain locations, role assignments, demand workflow RPCs, and regression coverage.

## Current live facts

The Production schema currently contains:

- `user_concern_memberships` with `user_id`, `company_id`, `concern_id`, `is_active`, and `is_primary`.
- `companies` and `concerns` master tables; each concern belongs to a company.
- `supply_chain_locations` has no company/concern key.
- `supply_chain_role_assignments` has no company/concern key.
- `supply_chain_demands` has no company/concern key.
- The live Supply Chain actor/role helpers and forward/rollback/edit RPCs do not enforce active company/concern membership.

A read-only aggregate on 2026-12-24 returned 498 active memberships, exactly one distinct active company and one distinct active concern, and zero active Supply Chain locations, assignments, or demands. The observed active tenant pair was company `4fcc2164-984e-4359-8558-2696b99ea7dc` / concern `68706138-bc9b-4286-a73a-d39be8295ae6`. These identifiers are recorded as audit evidence only; application logic and migrations must not hard-code them.

The WEST, EAST, and HEAD OFFICE roots remain part of this same company/concern. They are not separate tenants.

## Canonical tenant key

Use the explicit `(company_id, concern_id)` pair as the tenant boundary for Supply Chain records. It must be stored on:

1. `supply_chain_locations`
2. `supply_chain_role_assignments`
3. `supply_chain_demands`

Enforce that each pair is valid against `concerns` and that `concerns.company_id = company_id`. Prefer a composite unique key on `concerns(company_id, id)` plus composite foreign keys from Supply Chain tables. Do not infer tenant identity from location names, codes, WEST/EAST/HEAD OFFICE labels, or a user's current primary membership.

The tenant pair on a demand must match its Distributor location and, when present, its Depot location. A role assignment must match the tenant pair of the demand it is acting on. New inserts must provide the tenant pair explicitly; do not silently default it from `auth.uid()` because users may eventually have more than one active concern membership.

## Fail-closed authorization contract

Implement a narrow helper such as:

```sql
supply_chain_has_active_concern_membership(
  p_user_id uuid,
  p_company_id uuid,
  p_concern_id uuid
) returns boolean
```

It must return true only when an active row exists in `user_concern_memberships` for the exact user/company/concern tuple and the company/concern relationship is valid. Missing, inactive, mismatched, or ambiguous context must return false.

Tenant-scope the Supply Chain role lookup. The actor's role must be obtained for the demand's exact tenant, not from a global active-primary role lookup. Recipient role checks must require the exact same tenant pair. Do not rely on a user's primary membership to choose the tenant.

For each of `supply_chain_demand_forward`, `supply_chain_demand_rollback`, and `supply_chain_demand_edit`, validate before mutation:

- authenticated actor has active membership in the demand's company/concern;
- actor has the active Supply Chain role assignment for that exact company/concern;
- recipient has active membership in the same company/concern;
- recipient has the required active Supply Chain role assignment in that same company/concern;
- Distributor location and optional Depot location belong to the demand's exact company/concern.

Retain all existing controls: row locking, current-assignee enforcement, approval-stage order, role transition, Distributor hierarchy check, exact Depot assignment, required reasons, final-handoff closure, finance verification reset, and workflow event/audit writes. Preserve transaction atomicity.

Do not change the legacy `can_access_org_unit` helper as part of this work. The six active legacy primary assignments with NULL `org_unit_id` (five `admin`, one `mis`) remain a separate unresolved platform-vs-tenant classification issue.

## RPC compatibility and dependency gate

Before changing helper signatures or function bodies:

1. Inventory every SQL, trigger, policy, RPC, and application caller of `supply_chain_actor_role()` and `supply_chain_has_role(uuid,text)`.
2. Determine whether any non-workflow consumer relies on their current global semantics.
3. Prefer new tenant-scoped helper names or overloads, migrate every consumer, and only then retire legacy signatures if safe.
4. Preserve SECURITY DEFINER ownership, fixed search_path, and the current authenticated/service_role grants. Do not broaden EXECUTE to anon or PUBLIC.
5. Re-audit dynamic SQL and indirect references; a text-only dependency scan is not sufficient by itself.

## Required real PostgreSQL integration matrix

The next test phase must execute the exact migration-defined helper and RPC bodies in a disposable PostgreSQL 17 database, rather than only a hand-written approximation. It must include:

| Scenario | Expected |
|---|---|
| Same-tenant active actor + same-tenant recipient | Accept valid forward |
| Actor has no membership | Reject before mutation |
| Actor membership inactive | Reject before mutation |
| Recipient has no membership | Reject |
| Recipient belongs to another concern | Reject even with same role |
| Recipient role exists only in another concern | Reject |
| Demand Distributor belongs to another concern | Reject |
| Demand Depot belongs to another concern | Reject |
| Correct tenant but wrong Distributor hierarchy | Reject |
| Correct tenant but wrong Depot assignment | Reject |
| Same-tenant valid rollback recipient | Accept |
| Cross-tenant rollback recipient | Reject |
| Same-tenant edit | Accept and require finance reverification |
| Cross-tenant edit actor | Reject without modifying demand or lines |
| Successful transitions | Preserve event/audit row and before/after snapshots |
| Rejected transitions | No partial demand, line, finance, or event mutation |

Use two synthetic companies and at least three concerns (two concerns under one company and one under another) so tests prove that company equality alone is insufficient and that a same-role user in another concern is rejected. Include a user with multiple active memberships to prove tenant context is demand-scoped, not primary-membership inferred.

## Migration and rollout safety

- The current production Supply Chain tables have zero rows, so a future migration can be designed without backfilling current Supply Chain business records. Still, run a read-only preflight immediately before any production migration and abort if any rows have appeared or if existing data cannot be mapped unambiguously.
- Do not create a paid Supabase branch or other paid infrastructure for tests.
- Do not apply a production migration, mutate production data, alter RLS/grants, or deploy from this design document. Obtain explicit user approval for each production-impacting step.
- Keep UI writes disabled until the tenant-boundary migration and RPC tests have passed.
- After migration, verify constraints, RPC definitions, ACLs, RLS, and exact tenant isolation with read-only production queries.

## Phase 30J completion criteria

Phase 30J is not complete merely because a synthetic test passes. Completion requires: reviewed dependency inventory; explicit tenant columns and constraints; tenant-aware helper/RPC definitions; real migration-derived PostgreSQL integration tests; CI green; and a separately approved, preflighted production migration followed by read-only verification.
