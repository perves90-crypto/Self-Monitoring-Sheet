# Phase 25 — Live Supply Chain schema and security audit

Date: 2026-12-24
Environment: production Supabase, read-only catalog queries only
Project: `ezfgtfkdjcfhkblnmsxl`

## Scope and safety

This audit inspected live PostgreSQL table columns, constraints, RLS policies, triggers, and function definitions. It performed no DDL, DML, migration, employee lookup, stock change, or deployment. The synthetic PostgreSQL 17 contract suite from Phase 24 passed, but it models a target contract; it does not prove the production schema already meets that contract.

## Live schema observed

Supply Chain tables currently present:
- `supply_chain_locations`
- `supply_chain_role_assignments`
- `supply_chain_demands`
- `supply_chain_demand_lines`
- `supply_chain_demand_events`
- `supply_chain_depot_inventory_batches`
- `supply_chain_depot_inventory_ledger`

The central `sku_items` master is reused by demand lines and Depot inventory. No separate SKU master should be introduced.

### Critical role/location mismatch

The role check constraint currently permits the `factory` role key, but the assignment-shape constraint only allows a non-null `location_id` for `depot` (and `distributor`). All other roles, including `factory`, require `location_id IS NULL`.

Consequently, a Factory employee cannot currently be assigned to a specific Factory location. Phase 24's synthetic test demonstrates the desired role/location consistency rule, but the production constraint must be redesigned before Factory assignments can be used.

### Tenant boundary is not represented in Supply Chain schema

- `supply_chain_locations` has no `tenant_id` / company identifier.
- `supply_chain_role_assignments` has no tenant membership identifier.
- Factory and Depot location codes are unique by `(location_type, location_code)`, globally within this table, not tenant-scoped.
- Location rows link to `org_units`, but the three organizational roots WEST, EAST, and HEAD OFFICE are all zone nodes and have not been proven to represent legal companies/tenants.
- Six active, primary org-unit-less user assignments (five `admin`, one `mis`) remain unclassified. Do not invent org units or infer tenant ownership for these accounts.

No tenant ID should be backfilled from zone names, employee labels, or assumed company boundaries. Before a tenant migration, obtain an approved mapping of legal company/concern → org units/locations and an explicit classification for each org-unit-less admin/MIS account.

## RLS and function findings

### Location visibility is currently broad

The authenticated SELECT policy on `supply_chain_locations` uses only `is_active`. It does not constrain rows by user assignment, org scope, or tenant. Active locations can therefore be visible to authenticated users beyond their assigned scope.

### Depot inventory helper is not tenant-scoped

`supply_chain_can_view_depot_inventory(uuid)` currently grants visibility when:
- the user's primary active Depot assignment matches the requested Depot; OR
- the user has `admin_department` or `distribution_manager` role; OR
- `is_team_admin()` or `is_global_admin()` returns true.

The management/global branches do not compare a tenant/company membership because no such boundary exists in this schema. Do not treat this helper as safe for future multi-tenant SaaS isolation without replacing it with a tenant-aware, tested scope check.

### Existing demand workflow dependencies

Demand read and workflow RPCs rely on role assignments, Distributor location `org_unit_id`, `org_unit_is_descendant`, and in some paths global/null org-unit behavior. The current workflow must be preserved and regression-tested during any tenant/RLS redesign.

Demand functions use row locks, idempotency keys, event history, and audit_log writes. Existing AI notification triggers are attached to demand and demand-line changes. Preserve these behaviors and verify them in the future migration test suite.

### Existing Depot ledger integrity

The production Depot ledger already has a BEFORE UPDATE OR DELETE trigger that raises an exception, and an event-key uniqueness constraint. Keep this append-only source of truth. Do not create a second Depot ledger.

## Recommended implementation sequence

1. Confirm legal company/concern boundaries and map each org unit and Supply Chain location to the approved tenant.
2. Classify the six org-unit-less admin/MIS assignments as tenant admin, platform admin, or another explicitly approved system scope.
3. Design tenant membership separately from global `user_profiles`; support one auth identity belonging to multiple tenants if required.
4. Add tenant-aware location and role assignment relations, including composite foreign keys that prevent cross-tenant location assignment.
5. Correct the role/location constraint so `factory` assignments require a Factory location and `depot` assignments require a Depot location.
6. Introduce a tested tenant-aware authorization helper. Inventory every policy, view, trigger, RPC, and application use of current helpers before switching policies.
7. Replace the broad `supply_chain_locations` active-only policy and harden Depot inventory/demand helpers only after tenant fixtures and regression tests pass.
8. Add real migration tests for same-tenant hierarchy, sibling location denial, cross-tenant denial, multi-tenant membership, disabled membership, admin/MIS classification, role/location mismatch, self-approval denial, demand workflow continuity, AI notification continuity, and immutable Depot ledger.
9. Apply any production migration only after an explicit user approval at that step.

## Explicit non-goals

- No production schema or data changes in this audit.
- No modification of existing DB Point stock.
- No implementation of Market Return.
- No implementation of Notification Read Tracking.
- No paid Supabase branch or infrastructure provisioning.

## Phase 25 acceptance

- [x] Live catalog inspection completed read-only.
- [x] Current Factory assignment constraint gap identified.
- [x] Location and Depot inventory RLS breadth documented.
- [x] Tenant mapping ambiguity and six unclassified org-unit-less assignments retained as decision gates.
- [x] Existing demand workflow, notification triggers, and Depot ledger preservation requirements documented.
- [ ] Approved legal-company / org-unit mapping received.
- [ ] Approved classification of six org-unit-less admin/MIS assignments received.
- [ ] Tenant-aware production migration designed and independently tested.
