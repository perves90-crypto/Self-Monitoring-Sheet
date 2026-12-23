# Platform Super Admin Foundation — Phase 1 Audit

**Date:** 2026-12-23  
**Branch:** `feature/platform-super-admin-foundation`  
**Audit type:** Read-only inspection. No production data, schema, policies, Edge Functions, or deployment were changed.

## Executive finding

The current application has a single-business administration model. It has role and organization-scope controls, but it does not yet have a platform-level multi-company / multi-concern tenancy foundation. A Platform Super Admin must therefore be introduced as a distinct authority, not by reusing the existing `admin` or `system_admin` role.

## Verified current state

- Repository: `perves90-crypto/Self-Monitoring-Sheet`, default branch `main`.
- Frontend: React + TypeScript + Vite; Supabase JS client.
- Current sign-in loads `user_profiles` and the active primary `user_scope_assignments.role`.
- Frontend recognizes `admin`, `system_admin`, `development_admin_preview`, and business roles. The development preview role is used when Supabase is not configured.
- Current database role check includes `admin` and `system_admin`, but the `role_permissions.role_key` constraint does not include a platform-owner role.
- Current organization hierarchy table is `org_units`; it supports Zone, Division, Region, ASM Area, DB Point, and SO.
- Current public tables observed: 18. All 18 have RLS enabled.
- Existing live data includes 112 `org_units`, 501 `team_directory` records, 60 `sku_items`, 11 `user_profiles`, and 12 `user_scope_assignments`.
- Current live migration history reports three applied migrations.
- Existing Edge Functions: `employee-login`, `team-create-account`, `team-auth-admin`, and `team-account-preflight`.

## Critical gap

A read-only schema inspection found no `company_id`, `concern_id`, or `tenant_id` columns in the current public schema. There are no company or concern master tables in the observed table list. Current RLS policies scope records by user role and `org_units`; they do not isolate multiple customer companies.

**Implication:** adding a visible Company/Concern screen alone would not create secure multi-tenancy. Tenant identity must be established in the database and propagated through authorization, data ownership, records, exports, and every module.

## Existing role model must be preserved and extended

- Existing business roles and their scopes must remain intact.
- `system_admin` currently represents technical/access management in the application; it is not the same as the Platform Owner.
- `admin` currently has broad in-app team and permission-management privileges, but must not automatically become cross-company Platform Super Admin.
- A new, separately enforced platform authority is required (proposed key: `platform_super_admin`).
- A Company Admin and any Concern Admin must be separate scoped roles, with server-side checks.

## Recommended implementation sequence

1. **Tenant foundation design:** map every current table, relationship, RPC, Edge Function, and RLS policy to its tenant ownership model. Decide which records are platform-global, company-owned, concern-owned, or organization-owned.
2. **Platform identity and role:** introduce the distinct Platform Super Admin identity and trusted server-side authorization. Do not grant it based on editable user metadata or frontend state.
3. **Company and Concern master:** create stable Company IDs and Concern IDs, lifecycle/status fields, and Company-to-Concern relationships.
4. **User assignment model:** bind Company Admin and Concern Admin assignments to the relevant Company/Concern; preserve existing business roles and org-unit scope.
5. **Tenant-safe data migration:** backfill the existing T.K Food data to one explicitly identified initial Company and its Concern(s), after confirming the intended company identity. Do not guess or silently reassign records.
6. **RLS and server functions:** update every tenant-owned table, policy, RPC, and Edge Function; test cross-company denial and authorized access.
7. **Admin UI:** build Platform Super Admin Console for company creation and administration; build Company Admin setup for company profile, concerns, departments, and organization structure.
8. **Context propagation:** display the active Company/Concern consistently in navigation, profiles, reports, Excel/PDF/print, and created records.
9. **Regression and release:** run migration checks, build/tests, role matrix tests, cross-tenant isolation tests, and production smoke tests before release.

## Non-negotiable safety gates

- Do not add Company/Concern UI before the database tenant model and authorization design are agreed in code.
- Do not apply a multi-tenant migration directly to production before a complete table/RLS/function impact map and rollback plan exist.
- Do not change existing T.K Food rows until the initial Company and Concern mapping is explicit.
- Do not rely on frontend menu hiding as authorization.
- Do not remove or weaken existing SO/ASM/RSM/Zone/Division/National/MIS visibility rules.
- Do not create a new Supabase project or paid development branch without checking cost and obtaining required confirmation.

## Phase 1 completion

The initial read-only audit confirms that the first engineering task is not merely a new Admin menu. It is a tenant-safe platform identity and data model. The next implementation step is the detailed tenant impact map and migration design, followed by a reviewable pull request. No production changes have been made in this phase.
