# Phase 4 — Migration-by-Migration Reconciliation

**Repository:** `perves90-crypto/Self-Monitoring-Sheet`  
**Supabase project:** `self-monitoring-sheet` (`ezfgtfkdjcfhkblnmsxl`)  
**Review type:** Read-only schema and migration reconciliation  
**Review date:** 2026-12-23  
**Production changes:** None. No migration was applied, no database row was changed, and no application deployment was made.

## 1. Executive finding

The statement “33 repository migration files but only 3 live migration-ledger entries” is true, but it does **not** mean that only three migrations' effects exist in the database.

The live schema contains substantial effects described by repository migrations 0001–0022, including the core organization hierarchy, team directory, sales-entry workflow, role permissions, target/achievement workflow, and related triggers and RLS policies. These numbered files are not represented in the current live Supabase migration ledger. This indicates migration-history drift or out-of-band SQL application; the available evidence does not establish exactly how or when those effects were installed.

Only one of the three live ledger versions has a matching SQL file in the repository:
- `20261222133624_monthly_target_require_so_and_add_db_point_master` — matching repository file exists.
- `20261222132235_allow_non_so_rollback_corrections_anytime` — ledger entry exists, but matching repository file is absent.
- `20261223063635_dashboard_target_reporting_access` — ledger entry exists, but matching repository file is absent. Its SQL effect is represented by repository file `0032_dashboard_target_reporting_access.sql`, but the version/name differs.

**Therefore: do not replay the 33 files, do not reset the migration ledger, and do not attempt to “catch up” by blindly applying missing versions.** The correct next action is a reviewed, forward-only reconciliation plan based on actual live objects and data.

## 2. Repository inventory

The migrations directory contains 33 SQL files. It has two files numbered `0012`, no `0028` file, and one timestamped migration file. The duplicate number and missing number are repository-history issues; filenames alone cannot be used as an authoritative migration sequence.

| Repository file | Observed live status | Reconciliation note |
|---|---|---|
| `0001_initial_schema.sql` | Core effects present | Core tables, indexes, helper functions, RLS and policies exist. |
| `0002_db_point_integrity_and_snapshots.sql` | Effects present | DB Point protection and hierarchy snapshot triggers/functions exist. |
| `0003_scope_and_history_hardening.sql` | Effects present | Scope helper and submitted-sales owner protection exist. |
| `0004_role_scope_alignment.sql` | Effects present | Scope constraints, validation helper and revised scope policies exist. |
| `0005_admin_team_directory.sql` | Effects present | `team_directory`, indexes, audit trigger and admin upsert function exist. |
| `0006_team_common_password.sql` | Table present | `team_login_security` exists with RLS enabled. |
| `0007_pending_db_point_login.sql` | Function present | `is_my_pending_db_point_assignment()` exists. |
| `0008_central_sales_entry_workflow.sql` | Effects present | Sales calendar, unlock, report, line and workflow-event tables; workflow RPCs, view, policies and grants exist. |
| `0009_sales_entry_region_manager_role_compat.sql` | Effects present | Sales actor-role and SO-action scope helpers exist. |
| `0010_rollback_auto_unlock_correction.sql` | Effect present | Current rollback RPC exists; its exact live body includes later correction behavior. |
| `0011_division_zone_hierarchy.sql` | Effects present | Zone/Division hierarchy values and hierarchy validation are live. |
| `0012_deduplicate_org_directory_units.sql` | Partial/effect not fully attributable | Current hierarchy data and uniqueness controls exist; cannot attribute exact seed/deduplication history from catalogs alone. |
| `0012_designation_role_account_management.sql` | Effects present | Role/scope constraints and team-admin helpers exist. |
| `0013_allow_division_org_unit.sql` | Effect present | Live unit-type constraint includes `division`. |
| `0014_central_sku_master_sync.sql` | Function present | `sales_entry_admin_sync_skus(jsonb)` exists. |
| `0015_fix_sales_entry_division_hierarchy.sql` | Function present | Sales hierarchy snapshot function exists. |
| `0016_single_approval_asm_rsm_division.sql` | Functions present | Sales approval and actor-scope functions exist. |
| `0017_central_role_permissions.sql` | Table/policies present | `role_permissions` exists with RLS and policies. |
| `0018_enforce_sales_entry_action_permissions.sql` | Effects present | Role permission helpers, sales action enforcement trigger and edit RPC exist. Live edit RPC includes a later correction recorded in the timestamped ledger. |
| `0019_enforce_work_calendar_permissions.sql` | Effects present | Calendar/unlock RPCs and permissioned unlock-read policy exist. |
| `0020_target_achievement_central_workflow.sql` | Effects present | Target save/delete/report workflow, hierarchy trigger and scoped policy exist. |
| `0021_target_achievement_scoped_reporting.sql` | Functions present | Target owner options and scoped reporting functions exist. |
| `0022_central_organization_hierarchy.sql` | Effects present | Central hierarchy provisioning/sync functions and team-directory scope policy exist. |
| `0023_central_sku_stock_backend.sql` | **Absent** | `sku_stock_documents`, stock access/edit helpers and associated policies are absent. SKU master has only its existing nine core columns; stock-specific additions described by this migration are not present. |
| `0024_sku_stock_scope_and_atomic_transfer.sql` | **Absent/blocked by missing base** | Stock transfer RPC and stock-document policy changes are absent; migration also changes team-directory/SO provisioning behavior and must be reviewed as a whole. |
| `0025_atomic_db_stock_transfer_commit.sql` | **Absent** | Atomic stock transfer commit RPC is absent. |
| `0026_atomic_db_stock_snapshot_save.sql` | **Absent** | DB stock snapshot save RPC is absent. |
| `0027_central_stock_transaction_ledger.sql` | **Absent** | `sku_stock_ledger`, ledger trigger/function and ledger policies are absent. |
| `0028` | **No repository file** | Numbering gap; no SQL file was found in the migration directory. |
| `0029_supply_chain_demand_workflow.sql` | **Absent** | Supply-chain locations, role assignments, demand headers/lines/events, RPCs, sequence and policies are absent. |
| `0030_admin_distribution_setup.sql` | **Absent** | Distributor master table, setup RPC and related indexes/policies are absent. |
| `0031_distributor_auto_code_common_password.sql` | **Absent** | Distributor code configuration table and code/password RPCs are absent; its distributor-table alterations cannot be applied safely before the missing base table is reconciled. |
| `0032_dashboard_target_reporting_access.sql` | Effect present under ledger version | Current target report function exists and the live ledger has a timestamped Dashboard reporting-access migration with the corresponding purpose. |
| `20261222133624_monthly_target_require_so_and_add_db_point_master.sql` | Ledger-confirmed | Exact matching version is present in the live ledger; DB Point creation and SO-owner enforcement effects exist. |

## 3. Live database facts

Read-only catalog inspection found:

- 18 public base tables and one public view (`sales_entry_approved_report`); all 18 base tables have RLS enabled.
- The view is configured as a security-invoker view, so its data access depends on the underlying table permissions and RLS.
- `org_units`: 112 rows.
- `team_directory`: 501 rows.
- `sku_items`: 60 rows.
- `sales_entry_reports`: 1 row.
- The existing organization unit-type constraint accepts Zone, Division, Region, ASM Area, DB Point and SO.
- Live function and trigger catalogs confirm that the main sales, target, role-permission, organization-hierarchy and team-directory workflow objects are installed.
- The three ledger records store SQL statements, not just version labels. Their statements confirm the two timestamped changes that do not have matching source filenames and the one matching repository timestamped migration.

### Missing module objects confirmed

The following nine relations are absent from the live public schema:

- SKU & Stock: `sku_stock_documents`, `sku_stock_ledger`.
- Supply Chain: `supply_chain_locations`, `supply_chain_role_assignments`, `supply_chain_demands`, `supply_chain_demand_lines`, `supply_chain_demand_events`.
- Distributor: `supply_chain_distributors`, `supply_chain_distributor_code_config`.

Representative expected functions are also absent, including stock save/transfer/ledger functions, supply-chain demand submit/edit/forward/rollback functions, and distributor setup/code-allocation functions. These features must not be described as fully database-backed on the basis of frontend menu presence alone.

## 4. Safety and security observations

1. **Migration history is not trustworthy as a replay sequence yet.** Numbered migration effects exist without corresponding ledger entries, while two live ledger versions have no matching source files. Replaying files could replace live function bodies or constraints with older definitions.
2. **The stock and supply-chain migrations are not a simple “missing table” patch.** They introduce privileged RPCs, triggers, policies, sequences, grants and changes to employee/organization provisioning. They require dependency and authorization review before any DDL.
3. **Tenant isolation does not yet exist in the schema.** The audited public schema has no `company_id`, `concern_id` or `tenant_id` columns and no Company/Concern master tables. Do not add tenant identifiers to business tables piecemeal before defining a single tenant model and a consistent RLS strategy.
4. **Some current read policies are intentionally broad in the single-organization design.** For example, reporting cycles, the sales calendar and active SKU master are readable by authenticated users. These need a tenant-aware redesign when multi-company support is introduced; simply adding tenant columns without replacing policies would be unsafe.
5. **Global role names are not equivalent to platform authority.** Existing `admin`, `system_admin`, `national_admin`, `mis` and `it` roles must not be upgraded to cross-company Platform Super Admin authority.
6. **Existing production data must be preserved.** Current directory, SKU and sales records are live. No Company/Concern mapping should be guessed or automatically assigned without a reviewed mapping plan.
7. **Market Return remains out of scope.** No return tables, stock restoration, return approval or history behavior should be implemented until the user separately approves the intended workflow.

## 5. Required forward-only plan

The next safe work sequence is:

1. Preserve this audit as a baseline and export/record a fresh schema snapshot before any production DDL.
2. Recover and version-control the exact SQL for the two ledger-only migrations, with provenance notes. Do not fabricate source from filenames; the live ledger statements are the authoritative evidence for what ran.
3. Create a reconciliation manifest for all 33 repository files, recording source SHA, dependencies, live object evidence, data impact, and whether each is historical, live-equivalent, missing, superseded or unsafe to replay.
4. Audit frontend and Edge Function calls for SKU & Stock, Supply Chain and Distributor modules. Establish which screens currently expect missing tables/RPCs and whether users can reach them.
5. Design one normalized Company/Concern tenant model and map every table, view, RPC, trigger, Edge Function and RLS policy to it. Keep Platform Super Admin separate from tenant Admin.
6. Prepare new, uniquely versioned, forward-only migrations. Use additive changes, backfill in controlled batches, validate counts/references, and only then enforce NOT NULL/constraints and tenant RLS. No old migration replay.
7. Apply first to a non-production/staging environment if available; run regression tests for login, user scope, sales entry, approval, rollback, targets, calendar, exports and SKU behavior.
8. Before production execution, take a recoverable backup and define rollback/restore steps. Apply in small reviewed batches and verify after each batch.
9. Only after tenant foundations are secure, implement Platform Super Admin, Company Admin, Concern Admin, persisted Company Setup and tenant-aware imports/reports.

## 6. Explicit no-change confirmation

This Phase 4 review was read-only. It did not:
- execute any migration or DDL against Supabase;
- modify, delete, or backfill any production data;
- change RLS policies, grants, functions, triggers or Edge Functions;
- change application source code or user access;
- merge a runtime feature or deploy the app.

**Phase 4 conclusion:** the live database is materially ahead of its migration ledger for the core application, while the repository's later stock/supply-chain/distributor migrations are genuinely absent from the live schema. The safe path is a source-and-schema reconciliation followed by new forward-only migrations—not replay of the existing migration folder.
