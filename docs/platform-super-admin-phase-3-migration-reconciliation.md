# Platform Super Admin — Phase 3 Application and Migration Reconciliation

**Date:** 2026-12-23  
**Scope:** Read-only source-module inventory and live-vs-repository database migration reconciliation.  
**Production changes:** None.

## 1. Executive finding

Phase 3 confirms a second critical blocker: the repository contains database migrations for SKU & Stock, Supply Chain, and Distributor Management objects that are not present in the live Supabase public schema. The live migration ledger contains only three timestamped entries, while the repository contains 33 migration SQL files. This must be reconciled before building the new multi-tenant foundation or applying any historical migration.

## 2. Application source inventory

The current application shell is `src/App.tsx`. The following operational modules are present in source:

| Area | Source files | Multi-tenant impact |
|---|---|---|
| Main application and navigation | `App.tsx`, `main.tsx` | Add Platform Super Admin route separately from Company/Concern business roles; ensure menu visibility is not the security boundary. |
| Company initial setup | `CompanySetupWizard.tsx` | Current component is a local form that exports an Excel workbook; it does not save Company data to Supabase. It is not imported by the current `App.tsx` shell. It is not a functioning Company Admin or Platform Super Admin console. |
| Settings and user profile | `Settings.tsx` | Company/Concern identity and tenant-level preferences must be introduced without mixing platform-wide and company settings. |
| Team and role administration | `TeamManagement.tsx` | Employee directory, user profiles, role assignments, account creation, and deactivation must be tenant-bound. |
| SKU and stock | `SKUStock.tsx`, `CentralSkuSync.tsx` | SKU master, stock documents, ledger, locations, and transfers need tenant ownership. |
| Supply chain | `SupplyChainManagement.tsx`, `SupplyChainMasterDataImport.tsx` | Locations, roles, demands, lines, events, import jobs, and workflow functions need tenant enforcement. |
| Distribution | `DistributionSetup.tsx` | Distributor and DB setup must be company/concern-scoped; distributor identity must be tenant-unique. |
| Trade promotion | `TradePromotion.tsx` | Promotion setup, activation, stock and performance records need explicit tenant ownership. |
| Reporting and analytics | `Reports.tsx`, `DailySalesReport.tsx`, `CentralDailySalesReport.tsx`, `SelfMonitoringAnalysis.tsx`, `AIBusinessIntelligence.tsx`, `TargetAchievement.tsx` | Every query, aggregate, export, and AI context must carry the active Company/Concern and retain existing role/org scope. |
| Audit and calendar | `AuditTrail.tsx`, `WorkCalendar.tsx` | Business audit and work-calendar data must be tenant-aware; platform operations require a separate platform audit trail. |

The current navigation has an `Admin & System Control` menu with User Access Control, Distribution Setup, Audit Logs, Data Rollback & Restore, System Configuration, and Data Management. It does not yet provide a Platform Super Admin console for global Company lifecycle and Platform Operator management.

## 3. Company setup component is not a live backend setup

`src/CompanySetupWizard.tsx` collects company display name, legal name, address, contact details, currency, timezone, financial year, logo filename, and tax/registration ID. Its submit action creates and downloads `Company_Initial_Setup.xlsx`. It does not persist to Supabase, does not create a Company ID, does not create or manage Concerns, and does not establish a tenant context. The current App shell does not import this component.

Therefore, this existing component must not be treated as completed Company Setup. It may later be adapted into an import/template workflow, while actual Company creation belongs in the Platform Super Admin backend and console.

## 4. Migration inventory reconciliation

### Repository

The repository contains 33 SQL migration files in `supabase/migrations`, including:
- `0001` through `0032` numbered migrations (with gaps and two distinct files numbered `0012`).
- A timestamped migration `20261222133624_monthly_target_require_so_and_add_db_point_master.sql`.

### Live Supabase migration ledger

The live `supabase_migrations.schema_migrations` table contains exactly three entries:
- `20261222132235_allow_non_so_rollback_corrections_anytime`
- `20261222133624_monthly_target_require_so_and_add_db_point_master`
- `20261223063635_dashboard_target_reporting_access`

The repository directory does not currently contain matching SQL files for the first and third timestamped live entries, while the live ledger does not show the numbered migrations that are present in the repository. The reason for this discrepancy is not yet established.

**Do not apply the missing numbered migrations blindly.** First compare the SQL effects against the live schema, policies, functions, triggers, and data. Some changes may have been applied outside the tracked migration sequence, superseded, or only exist in source.

## 5. Confirmed missing live objects from repository migrations

The following objects are created or referenced by repository migrations but were not found in the live public relation inventory:

| Repository migration | Expected objects absent from live public schema |
|---|---|
| `0023_central_sku_stock_backend.sql` | `sku_stock_documents` |
| `0027_central_stock_transaction_ledger.sql` | `sku_stock_ledger` |
| `0029_supply_chain_demand_workflow.sql` | `supply_chain_locations`, `supply_chain_role_assignments`, `supply_chain_demands`, `supply_chain_demand_lines`, `supply_chain_demand_events` |
| `0030_admin_distribution_setup.sql` | `supply_chain_distributors` |
| `0031_distributor_auto_code_common_password.sql` | `supply_chain_distributor_code_config` |

This means source-level modules and live database capability are not fully aligned. The app may show menus or code paths whose backend tables are not deployed in the inspected Supabase project. Verify runtime behavior and migration history before claiming these modules are live.

## 6. Approved sales view security

The live `sales_entry_approved_report` is a view, not a base table. It has `security_invoker=true` and selects from `sales_entry_reports` joined to `sales_entry_lines`, filtering approved reports. It has no independent RLS setting; its tenant protection must be inherited from the underlying base-table policies. During tenant rollout, verify that the view continues to use invoker security and that the underlying RLS policies enforce both tenant membership and the existing business scope.

## 7. Implications for Platform Super Admin design

1. Do not build the Company Setup wizard as a standalone export-only modal and call it complete.
2. Platform Super Admin must create Companies and manage Company Admin identities through trusted server-side operations.
3. Company Admin must manage only its own Company profile, Concerns, departments, organization, and company users.
4. Existing modules must resolve a selected Company/Concern context from authenticated membership, not from editable local storage or arbitrary request parameters.
5. Existing business roles and all current SO/ASM/RSM/Zone/Division/National/MIS scope rules must remain in force within each tenant.
6. The current migration ledger discrepancy and missing live backend objects are release blockers for multi-tenant DDL.

## 8. Phase 3 completion and next gate

The source-module inventory and first-pass migration reconciliation are documented. Before the first tenant migration is authored, complete a migration-by-migration effect comparison for all 33 SQL files, inspect triggers and every relevant RPC definition, determine why the live migration ledger differs, and produce a safe forward-only migration plan with explicit data backfill and rollback/repair checks.

No production schema, RLS policy, Edge Function, source runtime, or deployment was changed in this phase.
