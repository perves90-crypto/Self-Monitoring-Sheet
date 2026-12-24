# Phase 30B — SECURITY DEFINER Function Dependency Map

**Scope:** read-only production catalog inspection, documented remediation proposal only.  
**Project:** `ezfgtfkdjcfhkblnmsxl`  
**Repository:** `perves90-crypto/Self-Monitoring-Sheet`

## Executive summary

A live catalog query identified 11 public-schema SECURITY DEFINER functions for which `anon` currently has EXECUTE. Each of the 11 also has a PUBLIC EXECUTE ACL entry (`=X`). The same ACL snapshot shows explicit grants to `authenticated` and `service_role`. All 11 are owned by `postgres`.

This is not a recommendation to blanket-revoke function access. The functions fall into two groups with materially different dependency requirements:

- Seven are trigger/event-trigger functions. They are invoked by PostgreSQL trigger machinery, not as ordinary client RPCs.
- Four are authorization helpers used by RLS policies and/or application RPCs. Authenticated execution must be preserved where required; anonymous execution is not required for the current documented use cases.

All 11 have a function-level `search_path` setting. Ten set it to `public`; `rls_auto_enable()` sets it to `pg_catalog`. This review does not conclude that the separate Security Advisor mutable-search-path finding belongs to one of these 11; that finding must be independently mapped to its exact function before remediation.

## Live ACL and dependency classification

| Function | Current relevant dependencies | Proposed client ACL posture (not applied) |
|---|---|---|
| `audit_team_directory_change()` | AFTER/row trigger `trg_audit_team_directory` on `public.team_directory`; writes audit_log | Remove EXECUTE from PUBLIC, anon and authenticated; preserve owner/service administration as operationally required |
| `fill_sales_hierarchy_snapshot()` | Triggers on `daily_sales_entries` and `work_calendar_days`; populates hierarchy snapshots | Remove EXECUTE from PUBLIC, anon and authenticated |
| `provision_team_directory_so_unit()` | Trigger `trg_provision_team_directory_so_unit` on `team_directory`; may upsert SO org unit | Remove EXECUTE from PUBLIC, anon and authenticated |
| `rls_auto_enable()` | Event trigger `ensure_rls`, event `ddl_command_end`, tags CREATE TABLE / CREATE TABLE AS / SELECT INTO; search_path is `pg_catalog` | Remove EXECUTE from PUBLIC, anon and authenticated; preserve event-trigger behavior |
| `sales_entry_snapshot_hierarchy()` | Trigger `trg_sales_entry_snapshot_hierarchy` on `sales_entry_reports` | Remove EXECUTE from PUBLIC, anon and authenticated |
| `sync_team_directory_hierarchy()` | Trigger `trg_sync_team_directory_hierarchy` on `team_directory`; calls `provision_team_directory_hierarchy(...)` | Remove EXECUTE from PUBLIC, anon and authenticated |
| `validate_user_scope_assignment()` | Trigger `trg_validate_user_scope_assignment` on `user_scope_assignments`; validates role/org-unit pairing | Remove EXECUTE from PUBLIC, anon and authenticated |
| `can_access_org_unit(uuid)` | Seven RLS policies; called by SKU Stock access and Target & Achievement RPCs | Revoke PUBLIC and anon; retain explicit authenticated EXECUTE pending tenant-aware replacement |
| `is_global_admin()` | RLS policy on `user_scope_assignments`; called by team-directory, SKU Stock and Supply Chain access helpers | Revoke PUBLIC and anon; retain explicit authenticated EXECUTE pending tenant-aware replacement |
| `is_team_admin()` | RLS policies on monthly_targets, role_permissions and team_directory; called by team-directory, role permission, Sales Entry, SKU Stock, Supply Chain and Target & Achievement RPCs | Revoke PUBLIC and anon; retain explicit authenticated EXECUTE pending tenant-aware replacement |
| `org_unit_is_descendant(uuid,uuid)` | Called by `can_access_org_unit`, Sales Entry, notification and Supply Chain functions | Revoke PUBLIC and anon; retain explicit authenticated EXECUTE pending tenant-aware replacement |

### RLS policy dependencies found

- `can_access_org_unit`: approval_events, daily_sales_entries, monthly_targets, org_units, user_profiles, user_scope_assignments, work_calendar_days.
- `is_global_admin`: user_scope_assignments.
- `is_team_admin`: monthly_targets, role_permissions (two policies), team_directory.

### Function-to-function dependencies found

- `can_access_org_unit`: `sku_stock_can_access_db_code`, and Target & Achievement area options, DB Point creation, delete, owner options, report and save RPCs.
- `is_global_admin`: `can_read_team_directory_row`, `sku_stock_can_access_db_code`, `supply_chain_can_view_depot_inventory`.
- `is_team_admin`: team-directory import/upsert and visibility, role-panel/permission helpers, Sales Entry admin helper, SKU Stock access/edit, Supply Chain inventory visibility, and Target & Achievement RPCs.
- `org_unit_is_descendant`: notification dispatch/recipient/follow-up, Sales Entry authorization, Supply Chain demand visibility/submit/forward/rollback/recipient listing, and `can_access_org_unit`.

The dependency scan inspected function source text and policy expressions. PostgreSQL does not provide complete dependency edges for every dynamic SQL or text-resolved call, so this inventory is a strong static map, not proof that no indirect dependency exists.

## Security interpretation

1. The PUBLIC ACL entry means the grant is inherited by every role unless separately revoked. The explicit `anon` grant is redundant while PUBLIC EXECUTE remains, but should also be removed for a clear least-privilege ACL.
2. The trigger-only functions do not need to be exposed as client RPCs. Their trigger/event-trigger bindings must remain enabled and unchanged.
3. The four helper functions are part of current authenticated policy/RPC execution paths. Do not revoke authenticated EXECUTE until replacement helpers and all consumers are migrated and regression-tested.
4. `org_unit_is_descendant` is particularly important to restrict from anonymous calls because it accepts arbitrary UUID arguments and returns a relationship result. Authenticated internal use remains required by current code.
5. `can_access_org_unit` currently grants broad bypass to active roles `system_admin`, `national_admin`, `admin`, `mis`, and `it`. This is a separate authorization-design risk; do not silently rewrite it in an ACL-only change.
6. The six active primary assignments with null org_unit_id (five `admin`, one `mis`) remain unclassified. This does not block this read-only review, but continues to block tenant identity/backfill and any assumption that these accounts are platform admins.

## Recommended implementation sequence — approval required before production changes

### Change set A: client ACL hardening for trigger-only functions

For each of the seven trigger/event-trigger functions, propose revoking EXECUTE from `PUBLIC`, `anon`, and `authenticated`. Preserve function ownership and trigger/event-trigger definitions. Confirm PostgreSQL trigger invocation continues to work in a disposable test database first. Do not drop, disable or recreate triggers as part of an ACL-only change.

### Change set B: helper ACL hardening

For the four authorization helpers, propose:
- revoke EXECUTE from `PUBLIC` and `anon`;
- explicitly grant EXECUTE to `authenticated`;
- retain service-role/owner operation as required;
- verify policy evaluation and every listed SECURITY DEFINER caller in integration tests.

Do not change function bodies or their current role semantics in this ACL-only phase.

### Change set C: tenant-aware authorization migration

Only after the tenant-aware helper design and migration gates are complete:
- introduce new tenant-aware helpers alongside legacy helpers;
- migrate policies and RPC callers in small batches;
- test cross-tenant denial and existing same-tenant role workflows;
- retire legacy helper access only after zero remaining consumers are verified.

### Separate search_path remediation

Re-run the Security Advisor/catalog mapping to identify the exact function behind the single mutable-search-path warning. Set a safe, explicit search_path and schema-qualify references only after reviewing the function body and its dependencies. Do not assume that the 11-function list contains the flagged function.

## Required regression gates

- PostgreSQL trigger and event-trigger execution for all seven trigger-only functions.
- Team directory insert/update/delete audit behavior and hierarchy provisioning.
- Sales hierarchy snapshot creation and immutability across later approval/edit operations.
- User-scope assignment role/unit validation.
- RLS reads for SO, ASM, RSM, Admin, and global-admin operational cases.
- Team directory import/upsert and role permission workflows.
- Sales Entry submit/approve/rollback and Target & Achievement report/save/delete.
- SKU Stock access and transfer authorization.
- Supply Chain demand workflow and Depot Inventory visibility.
- Notification recipient/folder scoping.
- Synthetic two-tenant isolation harness from Phase 28.

## Explicit non-actions

This review and document do not change production grants/revokes, function definitions, triggers, RLS policies, Auth settings, tenant assignments, employee data, stock, migrations or deployments. Any production ACL or function change requires a separate, explicit approval after its exact impact and rollback plan are presented.
