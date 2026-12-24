# Phase 31A — Supply Chain tenant-boundary dependency audit

**Prepared:** 2026-12-24  
**Scope:** Read-only Production catalog audit after Phase 30J contract merge.  
**Production impact:** None. No schema, data, RLS, ACL, or deployment changes.

## Verified live baseline

The Production Supabase project was inspected read-only. Current row counts:

| Table | Rows |
|---|---:|
| supply_chain_locations | 0 |
| supply_chain_role_assignments | 0 |
| supply_chain_demands | 0 |
| supply_chain_demand_lines | 0 |
| supply_chain_demand_events | 0 |
| supply_chain_depot_inventory_batches | 0 |
| supply_chain_depot_inventory_ledger | 0 |

The three tenant-bearing tables named in Phase 30J still have no `company_id` or `concern_id` columns. No tenant migration has been applied.

The Phase 30J tenant pair remains explicit and must never be inferred from WEST/EAST/HEAD OFFICE labels or a user's primary membership. Those three roots are the same company/concern.

## Actual live routine inventory

The following routines were read from `pg_get_functiondef` on Production:

| Routine | Current behavior / dependency |
|---|---|
| `supply_chain_actor_role()` | Selects the user's globally active primary Supply Chain role; no demand tenant argument. |
| `supply_chain_has_role(uuid,text)` | Checks a global active primary role; no tenant argument. |
| `supply_chain_demand_submit(...)` | Uses the actor's global primary assignment; validates Distributor/Depot and initial ASM without company/concern membership. Inserts demand without tenant keys. |
| `supply_chain_demand_forward(uuid,uuid,text)` | Uses global actor/recipient role helpers; performs Distributor hierarchy and exact Depot checks but no concern membership. |
| `supply_chain_demand_rollback(uuid,uuid,text)` | Uses global actor role and global primary recipient role; no concern membership. |
| `supply_chain_demand_edit(...)` | Uses global actor role; no concern membership. |
| `supply_chain_list_demand_recipients(uuid,text)` | Uses global actor role and returns recipients based on global role assignments plus hierarchy/location filters. |
| `supply_chain_can_view_demand(uuid)` | RLS helper; grants visibility by submitter/assignee or globally assigned management roles and org hierarchy. It is tenant-unaware. |
| `supply_chain_can_view_depot_inventory(uuid)` | RLS helper; checks depot assignment or global admin/manager helpers; tenant-unaware. |
| `supply_chain_write_event(...)` | Writes demand event and audit_log; must preserve atomic history. |
| `supply_chain_depot_inventory_ledger_immutable()` | Append-only ledger trigger function; must remain intact. |

## Catalog-discovered dependency graph

- `supply_chain_demand_forward`, `supply_chain_demand_rollback`, `supply_chain_demand_edit`, and `supply_chain_list_demand_recipients` call `supply_chain_actor_role()`.
- `supply_chain_demand_forward` calls `supply_chain_has_role(uuid,text)`.
- Demand read policies call `supply_chain_can_view_demand(uuid)` on:
  - `supply_chain_demands`
  - `supply_chain_demand_lines`
  - `supply_chain_demand_events`
- Depot inventory read policies call `supply_chain_can_view_depot_inventory(uuid)` on:
  - `supply_chain_depot_inventory_batches`
  - `supply_chain_depot_inventory_ledger`
- `supply_chain_demands` and `supply_chain_demand_lines` have AI notification triggers. Preserve both.
- `supply_chain_depot_inventory_ledger` has an immutable-ledger trigger. Preserve it.
- `supply_chain_write_event` writes both workflow event history and `audit_log`; preserve both writes in the same transaction.

The catalog scan found no additional policy or trigger text directly naming `supply_chain_actor_role` or `supply_chain_has_role`. This is not proof that no dynamic SQL or application-side caller exists.

## Important gaps before implementation

1. The app/source repository call sites for every RPC and helper must be enumerated from the full source tree before changing signatures or return contracts. A GitHub code-search result was not available during this audit; do not treat that as an empty caller set.
2. `supply_chain_demand_submit` must be tenant-aware too. Restricting only forward/rollback/edit would still allow a cross-concern demand to enter the workflow.
3. `supply_chain_list_demand_recipients` must filter both actor and returned recipients by the demand's exact tenant membership and role assignment.
4. `supply_chain_can_view_demand` and `supply_chain_can_view_depot_inventory` must be included in the tenant/RLS plan. A tenant-aware workflow RPC alone does not prevent cross-tenant reads.
5. Existing location, assignment, demand, depot batch, and depot ledger relations must be reviewed together. Depot inventory rows inherit tenant through their depot location, and must not be left readable through a global role check.
6. The existing role-assignment CHECK constraint requires a separate safe revision for `factory` location assignments; it currently requires location_id NULL for every role other than distributor/depot. Do not silently widen it without a reviewed factory assignment rule.
7. Do not modify legacy `can_access_org_unit` or classify the six active legacy NULL-org assignments (five `admin`, one `mis`) as part of this phase.

## Required implementation sequence

1. Enumerate application callers and all SQL dependencies, including dynamic/indirect references.
2. Add tenant-scoped helper functions with exact active `user_concern_memberships(user_id, company_id, concern_id)` checks and fail-closed behavior.
3. Add explicit tenant keys and composite integrity constraints to locations, role assignments, and demands; validate Distributor/Depot tenant equality.
4. Replace or version the submit, forward, rollback, edit, recipient-list, demand-read, and depot-inventory-read routines as a coordinated compatibility change.
5. Preserve SECURITY DEFINER ownership, fixed search_path, and current authenticated/service_role ACLs; do not grant anon/PUBLIC.
6. Build disposable PostgreSQL 17 tests that execute the exact migration-defined SQL bodies. Include two companies, three concerns, multi-membership users, positive and negative workflow cases, RLS read isolation, unchanged event/audit behavior, and no partial writes on rejection.
7. Run CI and static dependency checks. Keep frontend writes disabled until the database design and integration tests are green.
8. Perform a fresh read-only production preflight immediately before any separately approved production migration. Abort if rows appear or tenant mapping is ambiguous.

## Explicit non-actions

- No production migration or SQL write was run.
- No production data was inserted, updated, or deleted.
- No RLS policy, grant, ACL, or SECURITY DEFINER function was changed.
- No Supabase branch or paid infrastructure was created.
- No frontend feature or write path was enabled.
