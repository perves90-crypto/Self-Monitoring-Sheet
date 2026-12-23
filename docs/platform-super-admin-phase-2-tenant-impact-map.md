# Platform Super Admin — Phase 2 Tenant Impact Map

**Date:** 2026-12-23  
**Branch:** `feature/platform-super-admin-foundation`  
**Scope:** Read-only mapping of the live Supabase schema, policies, functions, Edge Functions, and repository migrations.  
**Production changes:** None.

## 1. Executive result

The current system is a single-company business application with organization-unit scoping. It is not yet a multi-company SaaS platform. Company and Concern identities are absent from the live public schema, and no live table has a `company_id`, `concern_id`, or `tenant_id` column.

The correct implementation must introduce tenant ownership as a database-level foundation. A Platform Super Admin is a separate platform authority; it must not be equated with existing `admin`, `system_admin`, or `national_admin` business roles.

## 2. Live schema inventory and proposed ownership

The live project currently exposes 18 public base tables. All 18 have RLS enabled. Proposed ownership is a design classification, not a claim that the tenant fields already exist.

| Current table | Proposed ownership | Required treatment |
|---|---|---|
| `approval_events` | Company + Concern; reference record | Add tenant context or derive it safely from the referenced record; enforce same-tenant reference integrity. |
| `audit_log` | Company + Concern; plus separate platform audit stream | Tenant-stamp business events; Platform Super Admin actions require a platform-level audit trail. |
| `daily_sales_entries` | Company + Concern + org scope | Tenant stamp; retain SO/ASM/RSM hierarchy checks and snapshots. |
| `monthly_targets` | Company + Concern + org scope | Tenant stamp; keep reporting-cycle and SKU references in same tenant. |
| `org_units` | Company + Concern | Add company/concern ownership; ensure parent and child units belong to same tenant and concern. |
| `reporting_cycles` | Company + Concern (or company if shared across concerns by explicit rule) | Replace current global year/month uniqueness with tenant-aware uniqueness. |
| `role_permissions` | Company + Concern configuration; global role catalogue separate | Separate global role definitions from tenant-specific module/action permissions. |
| `sales_entry_approved_report` (view) | Derived from tenant-owned source records | Verify view security/invoker semantics and tenant filters. |
| `sales_entry_date_unlocks` | Company + Concern | Tenant-scope date exceptions and permission checks. |
| `sales_entry_lines` | Inherit Company + Concern from parent report | Enforce same-tenant parent report and SKU. |
| `sales_entry_reports` | Company + Concern + org scope | Tenant stamp; all workflow actions must validate report tenant. |
| `sales_entry_workflow_events` | Inherit Company + Concern from parent report | Enforce same-tenant parent report; preserve actor and role snapshots. |
| `sales_work_calendar` | Company + Concern | Replace current globally readable calendar with tenant-aware visibility. |
| `sku_items` | Company-owned by default; optional platform catalogue later | Existing 60 SKU records need explicit assignment to the initial company. |
| `team_directory` | Company + Concern + org scope | Employee IDs become tenant-unique; imports and account provisioning must validate tenant. |
| `team_login_security` | Company + Concern or replace with per-user credential policy | A single shared common password record must not be shared across customer tenants. |
| `user_profiles` | Global auth identity + company membership/profile | Keep Supabase Auth identity global; add tenant memberships rather than duplicating login identity. |
| `user_scope_assignments` | Company + Concern + role + org scope | Bind every assignment to tenant and constrain roles by tenant membership. |
| `work_calendar_days` | Company + Concern + org scope | Tenant-scope SO/DB Point calendar rows and updates. |

**Important:** the live table list includes 17 base tables plus the `sales_entry_approved_report` view. The inventory query counted the view alongside the tables in the compact output; the 18-table/RLS snapshot from the initial audit is the baseline observation. Confirm base-table versus view counts in the final migration preflight.

## 3. New platform and tenant entities

Recommended normalized foundation:

- `platform_operators`: links an authenticated user to the Platform Owner authority; not assigned through an ordinary company role.
- `companies`: stable Company ID, legal/display name, full address, status, created/updated metadata.
- `concerns`: stable Concern ID, Company ID, name/code, status; unique within a Company.
- `company_memberships`: user-to-company relationship and company-level role (including Company Admin).
- `concern_memberships` or tenant-bound `user_scope_assignments`: concern-level authority and scope.
- `platform_audit_log`: records company creation, Company Admin assignment, tenant suspension, global configuration, and other platform operations.

Avoid putting Perves IT Farm in the customer `companies` table as a hard-coded tenant. Perves IT Farm is the platform owner. It may separately use the product as a customer only if explicitly configured as a customer tenant.

## 4. Existing role model and key compatibility constraints

Live `user_scope_assignments.role` currently allows:
`so`, `asm`, `rsm`, `zone_manager`, `division_manager`, `national_admin`, `system_admin`, `admin`, `mis`, `it`.

The role-scope constraint currently requires global roles to have a null `org_unit_id`; field roles require a valid org unit. Existing helpers treat `system_admin`, `national_admin`, `admin`, `mis`, and `it` as broad organization-scope roles in parts of the application. These roles must not silently become cross-company authorities.

Proposed separation:
- Platform Super Admin: global platform authority, stored and checked separately from company assignments.
- Company Admin: can administer only its own Company.
- Concern Admin: can administer only its assigned Concern(s).
- Existing business roles: retain existing reporting and approval scope within their assigned tenant.

Do not add `platform_super_admin` to the current role check constraint as a quick fix. Platform authorization should be independently modelled and enforced server-side.

## 5. RLS and database function impact

The live policy inventory shows read policies on the business tables, with many write operations mediated through `SECURITY DEFINER` functions. RLS being enabled is not sufficient by itself if a definer function does not explicitly validate tenant ownership.

Key helpers/functions requiring tenant-aware review:
- `can_access_org_unit`, `org_unit_is_descendant`, `is_global_admin`, `is_team_admin`
- `current_role_permission_key`, `has_role_panel_access`, `has_role_permission`
- `validate_user_scope_assignment`, `ensure_org_unit`, `provision_team_directory_hierarchy`
- `admin_upsert_team_directory`, `sync_team_directory_hierarchy`
- `sales_entry_* ` functions for submit/edit/approve/delete/rollback/date unlock/calendar
- `target_achievement_* ` functions for options/report/save/delete/DB Point creation

Required rule: every function must establish the caller's active Company and Concern membership from trusted database records, validate every referenced row belongs to that same tenant, and reject cross-tenant IDs. Never trust a caller-supplied `company_id` as proof of access.

Current policy concerns to address:
- `reporting_cycles` and `sales_work_calendar` currently have SELECT policies with `USING (true)`.
- `sku_items` currently allows every authenticated user to read active SKUs.
- `team_login_security` represents a single shared common-password record; this must be tenant-aware or redesigned.
- Existing business-scope policies must be retained and composed with tenant checks, not replaced by broad company-only access.

## 6. Edge Function impact

Four live Edge Functions were found:
- `employee-login` (verify_jwt=false): pre-authentication login flow; uses service-role access to locate the profile and issue a session. It needs a safe tenant-aware login identifier strategy when users can belong to multiple companies.
- `team-auth-admin` (verify_jwt=false): validates a bearer token inside the function and currently checks the active primary `admin` role. It must be restricted to Company Admin or explicitly authorized platform support actions; it must not infer Platform Super Admin from the current admin role.
- `team-create-account` (verify_jwt=true): validates the caller and checks active primary `admin`; account creation/deactivation and org-unit lookups must be tenant-bound.
- `team-account-preflight` (verify_jwt=true): preflight checks must operate only within the authorized Company/Concern and must not reveal cross-tenant account state.

For every Edge Function: authenticate the caller, resolve trusted membership and tenant context, authorize the specific operation, constrain all service-role queries to that tenant, and audit sensitive changes. A valid JWT alone is not authorization.

## 7. Repository migration drift — release blocker

The live Supabase migration history currently reports only three timestamped migrations:
- `20261222132235_allow_non_so_rollback_corrections_anytime`
- `20261222133624_monthly_target_require_so_and_add_db_point_master`
- `20261223063635_dashboard_target_reporting_access`

The GitHub repository contains a much larger numbered migration history (files numbered from 0001 through 0032, with gaps in the directory listing, plus additional timestamped SQL files). This is a significant repository-versus-live migration history discrepancy that must be reconciled before any new production DDL. Do not assume all repository migrations have been applied, and do not blindly replay old migrations. Build a migration ledger comparison and schema diff first.

## 8. Required migration architecture

1. Create the tenant identity layer (companies, concerns, memberships, platform operators, platform audit) without changing existing business rows.
2. Establish an explicitly approved initial Company and Concern mapping for the existing T.K Food data.
3. Add nullable tenant keys to tenant-owned business tables and populate them with deterministic, verified mappings.
4. Add composite constraints/foreign keys or validation triggers to prevent cross-tenant references.
5. Update RLS policies to require both tenant membership and existing organization-scope authorization.
6. Update every SECURITY DEFINER RPC and Edge Function to validate tenant ownership.
7. Add tenant-aware unique indexes and constraints.
8. Run cross-tenant denial tests, existing-role regression tests, import/account provisioning tests, and export/context tests.
9. Only after validation, enforce NOT NULL tenant ownership where appropriate and release through a reviewed migration.

Prefer staged, additive migrations with backfill verification and explicit rollback/forward-repair plans. Do not disable RLS during rollout.

## 9. Phase 2 completion gate

This impact map is a design baseline, not a production-ready migration. Before implementation begins, complete:
- Full source inventory for every current module/table, including SKU & Stock and Supply Chain migrations present in the repository but not reflected in the live public table inventory.
- Repository migration ledger reconciliation with the live project.
- Exact initial Company and Concern mapping for existing records.
- Per-table tenant ownership and reference integrity decisions.
- Test matrix for Platform Super Admin, Company Admin, Concern Admin, SO, ASM, RSM, AGM/Zone, PM/Head of Sales/MIS, and IT Admin.

No production database, Edge Function, or deployment changes were made in Phase 2.
