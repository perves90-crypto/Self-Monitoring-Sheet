# Supply Chain Management — Migration, RLS & Data Operations Blueprint

**Status:** Design document only. No SQL in this document is approved for production execution.  
**Baseline:** repository main at `62787b6efcc2d2c7e8d86f0faab4200a3d26f5e7` (Depot Inventory foundation PR #280).  
**Supabase project:** `ezfgtfkdjcfhkblnmsxl`.

## 1. Verified baseline and constraints

The live database audit found these existing Supply Chain tables:

- `supply_chain_locations`
- `supply_chain_role_assignments`
- `supply_chain_demands`
- `supply_chain_demand_lines`
- `supply_chain_demand_events`
- `supply_chain_depot_inventory_batches`
- `supply_chain_depot_inventory_ledger`

The existing SKU master is `sku_items`; reuse it. Do not create a parallel SKU master.

The current Depot foundation migration creates batch inventory and an append-only Depot ledger. Authenticated users currently have read access only; stock writes are intentionally reserved for secure server-side RPCs. Keep this model.

The live audit previously found zero rows in Supply Chain locations, role assignments, demand records, and Depot inventory tables at audit time. Re-check counts immediately before any future migration; do not rely on this historical zero-count observation.

Known schema issue: the role assignment CHECK currently requires `location_id IS NULL` for most roles, including `factory`. Factory users therefore cannot be assigned to a Factory location. Correct this in a dedicated compatibility migration, while validating role/location type consistency.

Additional live policy findings from the read-only audit:
- `supply_chain_locations` currently has a SELECT policy using only `is_active`; this is broader than a future tenant-isolated policy and must be replaced only after a tested tenant/location access function exists.
- `supply_chain_role_assignments` currently allows users to read their own assignments only. Future admin/team assignment views must add explicit scoped manager policies rather than broad directory access.
- Existing demand tables expose SELECT through `supply_chain_can_view_demand(...)`; preserve that workflow and extend its checks with tenant identity when the tenant migration is designed.
- Existing Depot batches and ledger expose SELECT through `supply_chain_can_view_depot_inventory(...)`. The current function allows `admin_department` and `distribution_manager` across all Depot locations; future scope must be explicitly defined and tested before tightening or broadening it.
- Existing demand tables, location tables, and role assignments do not currently carry `tenant_id`. `org_units`, `user_profiles`, and `user_scope_assignments` also lack a tenant key in the inspected schema. SaaS tenancy therefore requires a deliberate identity/membership mapping layer; do not simply add a nullable tenant_id and assume it is correctly populated.
- Follow-up count audit: `org_units` has 947 rows (3 roots); `user_profiles` has 498; `user_scope_assignments` has 500; `auth.users` has 498. Six scope assignments have no `org_unit_id`; all non-null org_unit references resolve, and every profile has at least one active scope assignment. These six rows need explicit tenant/system-scope classification before a tenant_id NOT NULL constraint can be considered.
- Supply Chain operational tables remain empty at this count check: 0 locations, 0 Supply Chain role assignments, 0 demands, 0 Depot batches, and 0 Depot ledger rows. This does not mean the existing 947 org units or employee directory can be safely bulk-assigned without a reviewed tenant mapping.
- Preferred identity model for SaaS: keep `user_profiles` as a global identity directory; introduce tenant membership records that can associate one auth user with one or more tenants; add tenant scope to `org_units` and scoped assignments with a reviewed backfill. Preserve the six org_unit-less assignments as explicit system/tenant memberships rather than inventing an org unit. The three org-unit roots must be reviewed to confirm whether they represent one tenant or multiple business roots before assigning tenant ownership.

- Existing triggers on demand headers/lines notify the AI notification system. Preserve and regression-test them when extending demand tables.


The existing demand workflow is already implemented. Extend it; do not create another demand master/workflow.

## 2. Architectural invariants

1. Support both distribution paths: Factory → Distributor/DB Point and Factory → Depot → Distributor/DB Point.
2. Support multiple factories and multiple depots in one tenant.
3. Keep Factory raw material, Factory finished goods, Transit, Depot stock, and Distributor/DB Point stock as distinct stock locations/balances.
4. Reuse `supply_chain_locations`, `supply_chain_demands`, `sku_items`, and the existing Depot batch/ledger tables where their semantics fit.
5. Every stock-changing operation must execute in one database transaction and write an immutable ledger event.
6. Posted stock/financial transactions are never hard-deleted. Correct by reversal/adjustment linked to the original transaction.
7. No self-approval for controlled transactions. Separate submit, review, approve, dispatch, receive, and reconcile permissions.
8. Tenant isolation and location assignment are enforced in database RLS and security-definer RPCs, not only in UI.
9. Never modify legacy DB Point stock as a side effect of Factory/Depot initialization or receipt.
10. Preserve existing data, features, and migration history. Never edit an already-applied migration.

## 3. Target data model (new objects are proposals)

### 3.1 Tenant, company, location, and assignments

| Object | Purpose | Key fields / constraints |
|---|---|---|
| `supply_chain_tenants` | Stable company/tenant identity | id UUID PK, tenant_code, legal_name, status, created_at |
| `supply_chain_company_settings` | Tenant-level operational settings | tenant_id UNIQUE FK, base_currency, timezone, fiscal settings, distribution mode |
| `supply_chain_factory_profiles` | Factory-specific profile | tenant_id, location_id UNIQUE FK, factory metadata |
| `supply_chain_depot_profiles` | Depot-specific profile | tenant_id, location_id UNIQUE FK, depot metadata |
| `supply_chain_distribution_models` | Enabled route modes | tenant_id, mode in DIRECT/DEPOT/BOTH, effective dates |
| `supply_chain_location_mappings` | Allowed Factory→Depot and Depot→Distributor routes | tenant_id, source_location_id, destination_location_id, effective dates, active |
| existing `supply_chain_locations` | Canonical location directory | add tenant_id; preserve existing id/type/code/name/parent semantics |
| existing `supply_chain_role_assignments` | Multi-role, multi-location membership | add tenant_id; support Factory and Depot location_id; assignment scope and active dates |

Constraints:
- Tenant-scoped unique location code: UNIQUE(tenant_id, location_type, location_code).
- A location's `location_type` must agree with its profile and assignment role.
- `factory` and `depot` assignments require a matching location_id; `distributor` remains location-bound; hierarchy roles use org_unit scope.
- Do not remove existing constraints until replacement constraints and data validation are ready.
- Tenant identity must be explicit and stable. Do not infer tenant membership from a display name.
- Existing org_units integration needs a reviewed mapping strategy before tenant_id becomes NOT NULL.

### 3.2 Raw material and supplier

| Object | Purpose | Core fields |
|---|---|---|
| `sc_raw_material_categories` | Category master | tenant_id, code, name, active |
| `sc_raw_materials` | Material master | tenant_id, code, name, category_id, base_uom, active |
| `sc_suppliers` | Supplier directory | tenant_id, supplier_code, name, contacts, status |
| `sc_material_receipts` | Receipt header | tenant_id, factory_location_id, supplier_id, receipt_no, status, received_at |
| `sc_material_receipt_items` | Receipt lines | receipt_id, material_id, batch_id, qty, uom, unit_cost |
| `sc_material_inspections` | Quality/quantity inspection | receipt_item_id, inspected_qty, accepted_qty, rejected_qty, decision |
| `sc_material_batches` | Batch and expiry | tenant_id, factory_location_id, material_id, batch_no, expiry_date, on_hand, reserved |
| `sc_material_stock_ledger` | Immutable material movements | tenant_id, factory_location_id, material_id, batch_id, event_key UNIQUE, movement_type, qty_delta, reference |

### 3.3 Recipe, production, and finished goods

| Object | Purpose | Core fields |
|---|---|---|
| `sc_product_recipes` | SKU recipe header | tenant_id, sku_id FK to sku_items, factory_location_id, recipe_code, status |
| `sc_product_recipe_items` | Material requirements | recipe_id, material_id, qty_per_output, scrap_pct |
| `sc_recipe_versions` | Version control | recipe_id, version_no, effective_from/to, status |
| `sc_recipe_approvals` | Recipe approval history | recipe_version_id, actor, decision, reason |
| `sc_production_plans` | Production plan header | tenant_id, factory_location_id, plan_no, period, status |
| `sc_production_plan_items` | Planned SKU quantities | plan_id, sku_id, planned_qty |
| `sc_production_entries` | Actual production header | tenant_id, factory_location_id, production_no, recipe_version_id, status |
| `sc_production_consumptions` | Actual material consumption | production_entry_id, material_batch_id, planned_qty, actual_qty |
| `sc_production_batches` | Output batches | production_entry_id, sku_id, batch_no, mfg_date, expiry_date, good_qty, rejected_qty |
| `sc_production_wastage` | Wastage record | production_entry_id, material/sku, qty, reason |
| `sc_production_quality_checks` | Finished product QC | production_batch_id, test, result, decision |
| `sc_finished_goods_ledger` | Immutable Factory FG movement history | tenant_id, factory_location_id, sku_id, batch_id, event_key UNIQUE, qty_delta, reference |
| `sc_finished_goods_reservations` | FG reservation | batch_id, reference, qty, status |

Production approval RPC must lock relevant material batches, verify available quantity, deduct actual consumed material, write material ledger rows, create approved FG batch balances, write FG ledger rows, and transition status atomically. Repeated approval calls must be idempotent.

### 3.4 Dispatch, transit, Depot, and delivery

| Object | Purpose | Core fields |
|---|---|---|
| `sc_dispatch_orders` | Dispatch header | tenant_id, source_location_id, destination_location_id, route_mode, dispatch_no, status |
| `sc_dispatch_order_items` | SKU quantities | dispatch_id, sku_id, requested_qty |
| `sc_dispatch_batches` | Batch allocation | dispatch_item_id, source_batch_id, batch_no, dispatched_qty |
| `sc_dispatch_challans` | Unique challan document | tenant_id, challan_no, dispatch_id UNIQUE |
| `sc_transit_movements` | In-transit custody | dispatch_id, source, destination, sent_qty, status |
| `sc_transit_receipts` | Receiving confirmation | movement_id, received_qty, damaged_qty, short_qty, received_by |
| `sc_dispatch_reconciliations` | Sent/received/delivered reconciliation | movement_id, variance, resolution, approved_by |
| `sc_depot_receipts` | Depot receipt header | tenant_id, depot_location_id, movement_id UNIQUE, receipt_no, status |
| `sc_depot_receipt_items` | Depot receipt lines | receipt_id, sku_id, batch_id, accepted_qty, rejected_qty |
| `sc_depot_inspections` | Depot receiving QC | receipt_item_id, decision, notes |
| `sc_depot_reservations` | Depot batch reservations | existing batch_id, demand_id/order_id, qty, status |
| `sc_demand_allocations` | Approved demand allocation | existing demand_id, depot_id, allocation lines, authorizer |
| `sc_delivery_orders` | Last-mile delivery order | tenant_id, depot_id or direct source, distributor_id, delivery_no, status |
| `sc_delivery_order_items` | Delivery SKU lines | delivery_order_id, sku_id, batch_id, planned_qty |
| `sc_delivery_confirmations` | Proof of delivery | delivery_order_id, delivered_qty, failed_qty, proof metadata |
| `sc_delivery_reconciliations` | Delivery variance | delivery_order_id, shortage, damage, reason, resolution |

Do not create a second Depot on-hand ledger. Continue to use `supply_chain_depot_inventory_batches` and `supply_chain_depot_inventory_ledger` for Depot stock. Extend them only through a separately reviewed migration and secure RPCs.

Factory→Depot dispatch moves Factory stock into Transit. Depot stock increases only after an authorized Depot receipt is inspected and approved. A short/damaged quantity remains a transit exception until resolved. Direct Factory→Distributor dispatch must not create Depot stock movements.

### 3.5 Transport, costing, workflow, and audit

| Object | Purpose |
|---|---|
| `sc_vehicles`, `sc_transporters`, `sc_drivers` | Vehicle, transporter, driver masters |
| `sc_vehicle_trips`, `sc_trip_deliveries` | Trip and delivery tracking |
| `sc_fuel_entries`, `sc_vehicle_maintenance`, `sc_vehicle_documents` | Fuel, repair, documents |
| `sc_cost_centers` | Factory/Depot cost center |
| `sc_expense_categories`, `sc_expenses`, `sc_expense_items` | Expense master and entries |
| `sc_production_costs` | Factory production costing |
| `sc_depot_cost_allocations`, `sc_cost_allocation_details` | Depot cost allocation |
| `sc_budget_plans` | Budget vs actual |
| `sc_financial_transactions` | Operational cost/expense transaction record (not a full General Ledger) |
| `sc_approval_workflows`, `sc_approval_events` | Workflow definitions and immutable decisions |
| `sc_transaction_documents` | Challan, invoice, inspection evidence metadata |
| `sc_audit_events` | Append-only business audit |
| `sc_transaction_reversals` | Reversal links and reason |
| `sc_notification_events` | Workflow notification outbox |

Full accounting ERP (tax/VAT, AP/AR, payroll, bank reconciliation, statutory GL) is outside this phase.

## 4. Stock and ledger rules

- Depot: retain existing batch table and append-only ledger.
- Factory raw material: material batch table + material ledger.
- Factory finished goods: finished-goods batch balance + finished-goods ledger.
- Transit: movement/receipt/reconciliation records; not available stock.
- DB Point stock: do not mutate through these new modules unless a separately approved integration is designed.
- All movement RPCs use `SELECT ... FOR UPDATE` on source batches and balance rows.
- Enforce non-negative available stock for new controlled operations; do not silently rewrite historic negative balances in other modules.
- Every movement has a unique idempotency/event key and source reference.
- Ledger triggers reject UPDATE/DELETE. Corrections use compensating entries referencing original event.
- FEFO for expiry-sensitive dispatch; FIFO where expiry is not relevant, with explicit batch selection audit.
- Reserve quantity cannot exceed available quantity.
- Challan numbers unique within tenant and document type.

## 5. RLS and permission matrix

RLS is tenant-first and scope-second. Every new operational table has `tenant_id`; location-bound tables also have `location_id` (or a clearly named source/destination location). Policies must verify both the current tenant membership and the active role assignment for the exact location or org scope.

| Role | Read | Create/Edit | Submit | Approve | Export | Delete |
|---|---|---|---|---|---|---|
| Super Admin | Authorized tenant-wide | Setup and controlled admin | Yes | Only via explicit elevated approval | Yes | Draft/master only; audited |
| Factory Manager | Assigned Factory | Factory operations | Yes | Factory operational approval, not own submission | Yes | Draft only |
| Production Manager | Assigned Factory production | Plan/entry/consumption draft | Yes | Not own production final approval | Yes | Draft only |
| Factory Store | Assigned Factory material/FG | Receive/issue draft | Yes | No final production approval | Yes | Draft only |
| Quality Officer | Assigned Factory QC | Inspection/QC records | Yes | QC decision only; cannot approve own QC record | Yes | No posted deletion |
| Factory Dispatch | Assigned Factory dispatch | Dispatch draft | Yes | No receipt approval | Yes | Draft only |
| Depot Manager | Assigned Depot | Depot operations | Yes | Depot receipt/delivery approval if not submitter | Yes | Draft only |
| Depot Store | Assigned Depot inventory | Receipt/picking draft | Yes | No own receipt approval | Yes | Draft only |
| Delivery Officer | Assigned delivery scope | Delivery update/proof | Yes | Delivery exception review if assigned | Yes | No posted deletion |
| Transport Manager | Assigned Depot/transport scope | Vehicle/trip/fuel/repair | Yes | Expense approval only if separately assigned | Yes | Draft only |
| Finance Officer | Assigned cost centers | Expense/cost draft | Yes | Financial approval if not submitter | Yes | No posted deletion |
| Distribution Manager | Authorized central scope | Allocation/routing | Yes | Alternate Depot and allocation approval | Yes | Draft only |
| Auditor | Authorized audit/report scope | No business edits | No | No | Yes | No |

Permissions are independent capabilities, not implied by menu visibility. Model them as role-action grants, e.g. `supply_chain_role_permissions(role_key, resource_key, action_key, tenant_id)`, with action keys READ, CREATE, EDIT, SUBMIT, APPROVE, RETURN, CANCEL, EXPORT, DELETE_DRAFT. Resolve user permissions through active assignments. A user must not approve their own submitted transaction.

Global Admin access must be an explicit verified administrative function; never assume a role string alone is sufficient.

### RLS policy patterns (design only)

- Tenant check: row.tenant_id equals tenant_id returned by a trusted `supply_chain_current_tenant_id()` function for `auth.uid()`.
- Location check: `supply_chain_user_has_location_access(auth.uid(), location_id, action_key)`.
- Hierarchy scope: resolve org_unit ancestry using a trusted server-side function; do not trust client-supplied region/area IDs.
- Source/destination dispatch: user must have the required action on source location and destination location; approval role must be separate.
- Ledger: authenticated SELECT through scoped policy only; no authenticated INSERT/UPDATE/DELETE grants. Only audited RPCs/service role can append.
- Audit events: scoped SELECT, append via trusted RPC, no update/delete.
- SECURITY DEFINER functions must set a fixed search_path, validate auth.uid(), tenant, assignment, role, state transition, idempotency key, and row locks. Revoke EXECUTE from PUBLIC/anon; grant only to authenticated roles that need the RPC.
- Views must use invoker security where supported or explicitly enforce tenant/location filters; never use an unscoped definer view as a bypass.

## 6. Import, sample, export, filter, and delete standard

Every applicable master-data and register screen gets a consistent, visible action bar:

1. **Import + Download Sample** — versioned Excel template per entity, with required columns, codes, allowed values, and sample rows.
2. **Export Excel** and **Export PDF** — export respects the active authorized scope, selected filters, date range, and display unit.
3. **Delete** — visible only when the user has the relevant capability. Bulk selection requires confirmation and reports per-row outcomes.

Import pipeline:
- Download sample → upload → parse → validate required fields/types/references → duplicate check → preview → confirm → atomic batch write where feasible → downloadable row-level error report.
- Never import user_id, tenant_id, approval status, ledger balance, or privileged scope as trusted values from a spreadsheet. Derive tenant and actor server-side; resolve codes to IDs within the caller's scope.
- Support dry-run validation and idempotent import batch IDs.
- Do not partially import a batch silently.
- Posted transactions, stock ledgers, approval events, audit events, and financial postings cannot be hard-deleted. Use cancel/reversal with reason and audit.
- Master records referenced by transactions are deactivated/archived, not hard-deleted.
- Draft-only deletion uses a dedicated permission and records actor, time, reason, and affected IDs in audit history.
- Filter panel has a visible Expand/Collapse control; clicking expands the filter area below its header, clicking again collapses it. Preserve filter values when collapsed. The same interaction and placement applies across applicable screens.

## 7. Migration sequence and deliverables

| Phase | Migration group | Scope | Gate before production |
|---|---|---|---|
| 0 | Preflight | Re-introspect live columns, constraints, policies, triggers, grants, FK dependencies, row counts; backup and restore check | Read-only audit report |
| 1 | Tenant foundation | Tenant registry, membership, tenant_id compatibility/backfill, tenant-scoped uniqueness | Explicit tenant mapping and rollback rehearsal |
| 2 | Location and roles | Factory/Depot profiles, role/location constraint repair, assignment permission functions | Role/location consistency tests |
| 3 | Raw materials | Category, material, supplier, receipts, batches, ledger | RLS and atomic receipt tests |
| 4 | Recipe/BOM | Recipe, items, versions, approvals | Versioning and approval tests |
| 5 | Production | Plans, entries, consumption, wastage, QC, FG ledger | Atomic material-to-FG test |
| 6 | Dispatch/Transit | Dispatch, batch allocation, challan, transit, receipt, reconciliation | No stock leakage before receipt |
| 7 | Depot integration | Integrate with existing Depot batches/ledger; no duplicate ledger | Legacy Depot regression tests |
| 8 | Delivery/Transport | Delivery, confirmation, vehicles, trips, fuel, maintenance | Partial/failed delivery tests |
| 9 | Costing | Cost centers, expense, production cost, Depot allocation | No double-counting tests |
| 10 | UI/Reports | Role dashboards, import templates, Excel/PDF, filters, safe delete | Permission-aware UI and export tests |

Each phase ships as a separate migration/PR where practical. Never combine an unreviewed schema rewrite with operational data migration.

## 8. Required indexes and integrity checks

At minimum, add tenant-leading indexes for common filters and FKs:
- `(tenant_id, location_type, location_code)` unique on locations.
- `(tenant_id, user_id, is_active)` on role assignments.
- `(tenant_id, factory_location_id, status, created_at DESC)` on production and receipt headers.
- `(tenant_id, depot_location_id, sku_id, expiry_date)` for Depot batch lookup (review existing indexes before adding).
- `(tenant_id, challan_no)` unique for challans.
- `(tenant_id, event_key)` unique on ledgers.
- `(tenant_id, reference_type, reference_id)` for audit/reconciliation lookup.
- Index all FK columns used in RLS joins and common report filters.

Before adding any index, compare with existing indexes to avoid duplicates. Use partial indexes for active/unposted rows where appropriate.

## 9. Rollback and recovery

- Schema migrations must be forward-compatible and additive wherever possible.
- For constraints: add/validate replacement before dropping old constraint.
- For large tables: add nullable tenant_id, backfill in controlled batches, validate no null/orphan rows, then enforce NOT NULL in a separate migration.
- Do not delete or rewrite existing Depot batches/ledger.
- Reversal migrations may remove only newly added objects that have no production data or dependencies. Once data exists, prefer forward repair over destructive rollback.
- Each production migration requires a tested backup/restore point, preflight counts, post-migration assertions, and explicit user approval.
- On any failed postcondition, stop subsequent migrations and preserve diagnostic evidence.

## 10. Explicitly out of scope for this blueprint

- Full General Ledger, VAT/tax engine, AP/AR, payroll, bank reconciliation.
- Market Return workflow (must be separately explained and approved before implementation).
- Notification Read Tracking & Supervisor Monitoring (saved for later; not to implement now).
- Any modification to existing DB Point stock.
- Production migration execution, merge to main, or deployment.

## 11. Acceptance checklist

- [ ] Both distribution models work without duplicate stock.
- [ ] Multiple Factory and Depot locations work with scoped assignments.
- [ ] Factory and Depot users cannot see other locations or tenants.
- [ ] Transit quantities are not available stock until approved receipt.
- [ ] Production approval atomically consumes materials and creates FG stock.
- [ ] All stock ledgers are append-only; corrections are reversal entries.
- [ ] Existing Depot batch/ledger data and existing demand workflow are preserved.
- [ ] Import templates, preview, validation, duplicate checks, and error reports exist on applicable screens.
- [ ] Excel/PDF exports obey the same filters and RLS as on-screen data.
- [ ] Delete is capability-gated and safe; posted records use reversal/cancellation.
- [ ] Every applicable filter panel has visible Expand/Collapse behavior.
- [ ] Automated tests cover tenant isolation, role scope, self-approval denial, idempotency, concurrency, and rollback.
- [ ] Production rollout is separately approved by the user.


## 1.1 Phase 1 pre-design audit — exact identity and authorization findings

A second read-only schema/function inspection confirmed the exact identity columns:

- `org_units`: `id`, `parent_id`, `unit_type`, `code`, `name`, `is_active`, `effective_from`, `effective_to`, timestamps. It has no tenant/company identifier.
- `user_profiles`: `user_id` (FK to `auth.users`), `display_name`, `employee_code`, `phone`, `is_active`, timestamps. This is suitable to remain the global identity directory; do not turn it into a tenant-owned employee table.
- `user_scope_assignments`: `id`, `user_id`, `role`, nullable `org_unit_id`, `is_primary`, `is_active`, `created_at`. It has no tenant identifier or effective-date columns.

Exact root-unit audit:
- All three root records have `unit_type = 'zone'`, not company/tenant types.
- WEST has 5 immediate children; EAST has 5; HEAD OFFICE has 1.
- The roots are therefore organizational hierarchy roots, not proven legal-company boundaries. Their ownership must be confirmed by an explicit company/tenant mapping exercise. Never derive tenant IDs from root count, root labels, or names alone.

Exact org-unit-less assignment audit:
- Six active, primary assignments have no `org_unit_id`: five `admin` and one `mis`.
- Do not fabricate org units for these users. Classify each assignment as tenant-scoped administrative membership, explicitly authorized cross-tenant/platform membership, or another approved system scope. The classification must be confirmed before a non-null tenant constraint is introduced.
- Existing role check values include `so`, `asm`, `rsm`, `zone_manager`, `division_manager`, `national_admin`, `system_admin`, `admin`, `mis`, and `it`.

Authorization function inspection:
- `is_global_admin()` returns true for active `system_admin` or `national_admin` assignments.
- `is_team_admin()` returns true for an active, primary `admin` assignment.
- `can_access_org_unit(target_unit_id)` is SECURITY DEFINER and currently grants access when an active assignment role is any of `system_admin`, `national_admin`, `admin`, `mis`, or `it`, OR when the target is a descendant of an assigned org unit.
- This means the current `can_access_org_unit` authorization rule is broader than `is_global_admin()`; the two functions must not be treated as equivalent. In particular, do not silently preserve this broad bypass as the future tenant authorization rule.
- Before changing these existing functions, inventory every policy, view, RPC, and application path that calls them. Replace the broad rule only with a tested tenant-aware authorization path, preserving the existing operational access model during rollout.

### Phase 1 implementation design — still not production-approved

1. Add a stable tenant registry and tenant membership table first. Membership must support one auth user belonging to multiple tenants, with explicit membership status and a controlled platform-level scope distinct from tenant membership.
2. Keep `user_profiles` global. Do not add a mandatory tenant_id to this global identity directory.
3. Add a reviewed mapping table that links each existing `org_units.id` to exactly one tenant. Keep the mapping separate from the hierarchy itself so the existing parent/child tree and foreign keys remain unchanged.
4. Add tenant membership linkage to scoped assignments. A scoped assignment must resolve to the same tenant as its mapped org unit. Org-unit-less assignments must be explicitly classified; do not backfill them from employee names, role labels, or assumptions.
5. For Supply Chain locations and role assignments, introduce tenant ownership and enforce location-type/role consistency. Factory and Depot assignments must reference a matching location type; hierarchy roles must resolve to a tenant-mapped org scope.
6. Build new tenant-aware helper functions alongside the existing helpers. Test them against every current policy/RPC consumer before switching any policy. Revoke PUBLIC/anon execution on privileged SECURITY DEFINER helpers and pin their search_path.
7. Roll out in additive stages: create registry/membership and mapping tables; populate only explicitly approved mappings; run orphan/conflict reports; test RLS with representative users from every role and root; only then switch policies and consider NOT NULL/unique constraints.
8. Do not change existing production access policies, org-unit rows, employee assignments, or tenant ownership until the mapping review and automated cross-tenant isolation tests pass.

### Phase 1 blockers before any migration

- Business owner must confirm whether WEST, EAST, and HEAD OFFICE all belong to one legal company/tenant or whether any represent separate companies/concerns.
- The six org-unit-less administrative assignments need an approved scope classification.
- Existing policy/RPC dependencies on `can_access_org_unit`, `is_global_admin`, and `is_team_admin` need a complete inventory.
- A test matrix must verify same-tenant access, cross-tenant denial, scoped manager hierarchy access, multi-tenant membership, disabled membership, and platform-admin exceptions.
- No tenant_id backfill, constraint change, RLS replacement, or production migration is authorized by this design note.


## 1.2 Existing authorization dependency inventory and automated test plan

A read-only policy search found seven current RLS policies that directly call `can_access_org_unit(...)`:

| Table | Policy | Existing dependency |
|---|---|---|
| `work_calendar_days` | scoped calendar read | `can_access_org_unit(so_unit_id)` |
| `daily_sales_entries` | scoped sales read | `can_access_org_unit(so_unit_id)` |
| `approval_events` | scoped approval event read | checks the related sales entry's `so_unit_id` |
| `org_units` | users read organization units in assigned scope | `can_access_org_unit(id)` |
| `user_profiles` | users read own profile or authorized team profiles | checks the target user's active scope assignment |
| `user_scope_assignments` | users read own or authorized team assignments | checks the assignment org unit; global-admin branch separately uses `is_global_admin()` |
| `monthly_targets` | target achievement scoped read | combines `has_role_panel_access(...)`, `is_team_admin()`, and `can_access_org_unit(COALESCE(so_unit_id, db_point_unit_id))` |

The catalog dependency query did not return function-to-function dependencies. This is not proof that no functions call the helper: SQL/PLpgSQL function bodies may not create complete catalog dependency records. Before changing the helper, perform a source-text inventory across all public function definitions, views/materialized views, policies, triggers, and application RPC usage. Preserve the seven identified policies in the migration impact checklist.

### Mandatory automated authorization test matrix

Run these tests against an isolated Supabase test project or disposable database seeded with synthetic users and tenant/org/location fixtures. Never use live employee records as test fixtures.

| Test | Setup | Expected result |
|---|---|---|
| Same-tenant hierarchy | Manager assigned to parent org unit; target is descendant in same tenant | Allowed only for permitted read/action |
| Sibling isolation | Manager assigned to one area; target is sibling area | Denied |
| Cross-tenant denial | User has membership in Tenant A; row belongs to Tenant B | Denied even if org labels/codes match |
| Multi-tenant membership | User has active memberships in A and B and explicitly selects each context | Access only to the selected tenant and active assignments |
| Disabled membership | Membership is inactive/suspended | Denied for that tenant |
| Disabled assignment | Tenant membership active but location/org assignment inactive | Denied for that scope |
| Org-unit-less admin | Admin/MIS scope is explicitly classified as tenant admin or platform admin | Only the approved scope is allowed; no implicit cross-tenant bypass |
| Platform admin | Explicit platform-level membership and approved platform capability | Allowed only through documented platform-admin path and audited |
| Root mapping ambiguity | A root has no approved tenant mapping | Migration preflight fails closed; no inferred mapping |
| Factory location | Factory role assignment points to a Factory location in the same tenant | Allowed for assigned Factory only |
| Depot location | Depot role assignment points to a Depot location in the same tenant | Allowed for assigned Depot only |
| Role/location mismatch | Factory role points to Depot, or vice versa | Constraint/RPC rejects |
| Self-approval | Submitter attempts to approve own transaction | Denied |
| Cross-tenant reference | Tenant A transaction references Tenant B SKU/location/demand where cross-tenant references are prohibited | Rejected by FK/RPC validation |
| RLS bypass attempt | Client supplies another tenant_id/user_id/location_id in request payload | Server derives identity/scope; forged values have no effect |
| Anonymous access | anon role queries tenant data or invokes privileged helper | Denied |
| Ledger immutability | Authenticated client attempts UPDATE/DELETE on ledger | Denied; reversal path remains available |
| Existing workflow regression | Existing SO/ASM/RSM daily sales, calendar, target, approval-event and profile/team reads | Existing authorized behavior preserved without broadening scope |

### Automated test implementation requirements

- Prefer pgTAP for database-level policy, helper, constraint, and RPC tests; use the project's existing test runner for application integration tests.
- Use at least two tenants, two roots, sibling org units, two factories, two depots, and synthetic users for each relevant role.
- Exercise both direct SQL under authenticated JWT claims and the actual authenticated RPC path. Test with anon, authenticated, and service role only where relevant; never treat service-role access as proof of RLS correctness.
- Include negative assertions. A test suite that only proves allowed reads is insufficient.
- Test helper behavior with no JWT, malformed tenant context, inactive memberships, multiple memberships, and conflicting assignments.
- Add concurrency/idempotency tests for stock RPCs separately from tenant foundation tests.
- Capture row counts and representative allowed/denied IDs, but never log credentials, access tokens, or employee personal data.
- The test suite must pass before any production policy switch. Production migration remains a separate approval gate.

