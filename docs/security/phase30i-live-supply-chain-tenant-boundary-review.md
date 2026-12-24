# Phase 30I — Live Supply Chain RPC Tenant-Boundary Review

**Review date:** 2026-12-24  
**Environment:** Production Supabase, read-only inspection  
**Project:** `ezfgtfkdjcfhkblnmsxl`  
**Scope:** `supply_chain_demand_forward`, `supply_chain_demand_rollback`, `supply_chain_demand_edit`, `supply_chain_actor_role`, and `supply_chain_has_role`.

## Executive summary

The Phase 30H synthetic workflow contract is useful regression coverage, but it is not execution of the live production RPC definitions. This phase records a read-only inspection of the actual live function bodies and current data readiness.

**No production data, grants, policies, functions, migrations, or application code were changed during this review.**

## Live data snapshot

The read-only production query returned:

| Object | Current count |
|---|---:|
| Active Supply Chain role assignments | 0 |
| Active Supply Chain locations | 0 |
| Supply Chain demands | 0 |
| Active user concern memberships | 498 |
| Active memberships missing company or concern | 0 |

The zero Supply Chain counts mean the reviewed workflow has no active Supply Chain assignments, locations, or demand records at the time of inspection. This reduces immediate exposure from this module, but does not remove the need to close the tenant boundary before onboarding Supply Chain data.

## Live RPC observations

All five reviewed functions are SECURITY DEFINER, have a fixed `search_path=public`, deny EXECUTE to `anon`, and retain EXECUTE for `authenticated`.

### `supply_chain_actor_role()`

- Reads the caller's active primary role from `supply_chain_role_assignments`.
- It does not join to or validate `user_concern_memberships`.
- It has no company/concern argument or tenant context.

### `supply_chain_has_role(user_id, role)`

- Checks whether the target user has an active primary assignment for the requested role.
- It does not validate that the target user belongs to the same active company/concern as the demand or acting user.

### `supply_chain_demand_forward(...)`

- Checks the current assigned user and role, requires a forward note, enforces the stage-to-role transition, and validates next-stage role.
- For non-Depot roles, it checks Distributor org-unit ancestry.
- For Depot handoff, it checks exact Depot location assignment.
- Neither path explicitly validates active company/concern membership for the actor and recipient.
- The function depends on the non-tenant-scoped role helper above.

### `supply_chain_demand_rollback(...)`

- Checks current assignee, requires a reason, limits rollback to earlier approval roles, checks Distributor org-unit ancestry, resets finance verification, and writes a workflow event.
- It does not explicitly validate active company/concern membership for the actor or rollback recipient.

### `supply_chain_demand_edit(...)`

- Checks authentication, current assignee, required reason, closed workflow states, bank deposit details, and active SKU lines.
- It resets finance verification and records an edit event.
- It does not explicitly validate active company/concern membership for the actor.

## Findings and severity

### 1. Supply Chain role assignments are not tenant-bound — architectural blocker

The live role helper functions use active primary role assignments without joining to tenant membership. The reviewed RPCs therefore rely on role and org/location scope without an explicit company/concern boundary.

**Required before Supply Chain onboarding:** add a stable company/concern relationship to Supply Chain role assignments and business locations (or an equivalent authoritative tenant mapping), then enforce active membership for actor, recipient, demand, Distributor, and Depot within the same concern.

### 2. Distributor hierarchy scope and Depot location scope are not a substitute for tenant membership

Org-unit ancestry and exact Depot assignment are useful local authorization checks, but neither proves that the acting and receiving users belong to the same company/concern.

### 3. Existing RPC protections must be preserved

Do not weaken or remove:
- current-assignee enforcement;
- approval-stage order and role checks;
- Distributor org-unit ancestry;
- exact Depot location assignment;
- required forward/rollback/edit reason;
- final-handoff closure;
- finance verification reset on rollback/edit;
- workflow event/audit writes;
- transaction atomicity and row locking.

## Required Phase 30J implementation/test sequence

1. Finalize the authoritative tenant key for each Supply Chain location and assignment. Do not infer tenant identity from WEST/EAST/HEAD OFFICE root labels; they are one company/concern as already confirmed.
2. Design tenant-aware helpers that fail closed for missing or inactive membership.
3. Add real PostgreSQL integration coverage that executes the actual RPC definitions and proves:
   - same-concern actor and recipient accepted;
   - cross-concern actor rejected;
   - cross-concern next-stage recipient rejected;
   - cross-concern rollback recipient rejected;
   - same role in a different concern is insufficient;
   - Distributor hierarchy and exact Depot checks still work;
   - audit/event and finance reset behavior remain intact.
4. Review RLS, table grants, RPC ACLs, and trigger dependencies.
5. Prepare a minimal migration and read-only preflight. Obtain explicit production approval before applying any production migration or data change.

## Explicit blockers outside this module

The broader tenant migration remains blocked by six active primary legacy assignments with NULL `org_unit_id` (five `admin`, one `mis`) whose platform-vs-tenant classification has not been supplied. Do not classify these automatically and do not change the legacy `can_access_org_unit` helper in place.

## Safety statement

This is a documentation-only review. It makes no production changes and does not claim that Phase 30H's synthetic contract executes the live RPC bodies.
