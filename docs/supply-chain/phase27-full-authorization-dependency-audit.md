# Phase 27 — Full Authorization Helper Dependency Audit

Date: 2026-12-24  
Environment: live Supabase project `ezfgtfkdjcfhkblnmsxl`  
Method: read-only catalog inspection only.

## Scope and safety

This audit inspected public PostgreSQL function definitions, public RLS policy expressions, public views, and non-internal triggers for references to:

- `can_access_org_unit`
- `is_team_admin`
- `is_global_admin`
- `supply_chain_can_view_depot_inventory`
- `supply_chain_can_view_demand`

No production DDL/DML, employee assignment changes, stock reads/changes, migration, Supabase branch provisioning, or deployment was performed.

## Live dependency counts

| Object type | Matching objects |
|---|---:|
| Public functions | 19 |
| Public RLS policies | 15 |
| Public views with direct textual references | 0 |
| Non-internal triggers with direct textual references | 0 |

The zero view/trigger result means no direct textual helper call was found in those object definitions. It does not prove there are no indirect dependencies through called functions or application RPCs.

## Function inventory

1. `admin_import_team_directory_v5(jsonb,jsonb)`
2. `admin_upsert_team_directory(jsonb)`
3. `can_access_org_unit(uuid)`
4. `can_read_team_directory_row(text,text,text,text,text)`
5. `has_role_panel_access(text)`
6. `has_role_permission(text,text)`
7. `is_global_admin()`
8. `is_team_admin()`
9. `sales_entry_is_admin()`
10. `sku_stock_can_access_db_code(text)`
11. `sku_stock_can_edit()`
12. `supply_chain_can_view_demand(uuid)`
13. `supply_chain_can_view_depot_inventory(uuid)`
14. `target_achievement_area_options()`
15. `target_achievement_create_db_point(uuid,text)`
16. `target_achievement_delete(uuid,text)`
17. `target_achievement_owner_options()`
18. `target_achievement_report(date,date)`
19. `target_achievement_save(date,uuid,uuid,jsonb,text)`

## RLS policy inventory

| Table | Policy |
|---|---|
| `approval_events` | scoped approval event read |
| `daily_sales_entries` | scoped sales read |
| `monthly_targets` | target achievement scoped read |
| `org_units` | users read organization units in assigned scope |
| `role_permissions` | Head Office Admin manages role permissions |
| `role_permissions` | Users read own role permissions |
| `supply_chain_demand_events` | authorized users read demand events |
| `supply_chain_demand_lines` | authorized users read demand lines |
| `supply_chain_demands` | authorized users read assigned demands |
| `supply_chain_depot_inventory_batches` | authorized roles read depot inventory batches |
| `supply_chain_depot_inventory_ledger` | authorized roles read depot inventory ledger |
| `team_directory` | admin writes team directory |
| `user_profiles` | users read own profile or authorized team profiles |
| `user_scope_assignments` | users read own or authorized team assignments |
| `work_calendar_days` | scoped calendar read |

This is broader than the earlier seven-policy direct `can_access_org_unit` inventory because this pass also counted policies referring to the related role/helper functions and Supply Chain view helpers.

## Security observations requiring design treatment

### 1. Legacy organization access is broader than the global-admin helper

The live `can_access_org_unit(uuid)` helper returns access for any active assignment whose role is one of `system_admin`, `national_admin`, `admin`, `mis`, or `it`, before checking organizational ancestry. In contrast, `is_global_admin()` recognizes only `system_admin` and `national_admin`. These functions are not interchangeable.

Tenant migration must explicitly distinguish:
- platform-wide administration,
- company/tenant administration,
- MIS and IT operational scopes,
- ordinary hierarchy-derived access.

Do not preserve the old broad bypass as an implicit tenant-wide permission.

### 2. Admin helper is primary-role dependent

`is_team_admin()` recognizes an active, primary `admin` assignment. Other functions use this helper as a broad bypass for team directory, SKU & Stock, target management, and role permissions. The six org-unit-less assignments (five `admin`, one `mis`) still need owner-approved classification; do not infer tenant membership or platform privileges from the role string alone.

### 3. Security-definer RPCs are part of the authorization boundary

The dependency set includes SECURITY DEFINER functions that write or return scoped data, including team-directory imports/upserts and Target & Achievement options, save, delete, and report RPCs. A tenant-aware replacement must validate the actor's tenant membership and target row scope inside each write/read RPC, not rely only on frontend filters or table RLS.

### 4. Supply Chain helpers have tenantless manager branches

`supply_chain_can_view_depot_inventory(uuid)` currently allows assigned Depot users for their matching Depot, but also allows `admin_department`, `distribution_manager`, team admin, and global admin branches without a tenant identifier on the relevant Supply Chain assignment/location model. `supply_chain_can_view_demand(uuid)` also treats some manager assignments with null `org_unit_id` as broad scope. Tenant isolation must be added to these branches before adding operational data.

### 5. Supply Chain locations read policy

The live `supply_chain_locations` SELECT policy was previously found to rely only on `is_active`. Replace it only after a tenant-aware location access helper and regression tests exist; otherwise the replacement can either leak location metadata or break legitimate workflows.

### 6. Views and triggers

This pass found no direct textual helper references in public views or non-internal triggers. Preserve and separately regression-test the existing demand event/notification triggers and immutable Depot ledger triggers. Catalog text search is not a substitute for reviewing all trigger-called functions and client RPC call sites.

## Required next steps before any production tenant migration

1. Confirm the six org-unit-less `admin`/`mis` accounts' classification and approved tenant membership.
2. Inventory every caller and grant for the 19 functions, including frontend RPC usage and indirect function calls.
3. Design a tenant-aware authorization contract with explicit platform-admin vs tenant-admin semantics.
4. Build synthetic multi-tenant tests covering Sales, approvals, calendar, Team Management, role permissions, SKU & Stock, Target & Achievement, Supply Chain demand, Factory and Depot.
5. Verify cross-tenant denial, within-tenant hierarchy, multi-tenant user membership if allowed, and no self-approval.
6. Preserve append-only stock ledger, audit history, demand workflow, notification events, and existing operational behavior.
7. Only after tests and user approval, prepare a reviewed migration/backfill plan. Do not apply it automatically.

## Confirmed company mapping

WEST, EAST, and HEAD OFFICE are all roots within the same company/concern and must map to the same tenant. They are organizational roots, not separate tenant boundaries.
