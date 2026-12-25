# Tenant Role & Ownership — Migration / Backend Work Plan

Status: planning artifact only; deliberately non-executable. This file is not a Supabase migration.

## Phase A — Inventory and invariants
- Enumerate all public tables and their foreign keys, RLS enablement/policies, grants, triggers, views, RPC signatures, Edge Functions, Storage policies, and scheduled jobs.
- Classify each object as platform-global, Company-owned, Concern-owned, or org-scope-owned.
- Identify all existing Company/Concern IDs and map WEST/EAST/HEAD OFFICE roots and descendants to the same existing Company + Concern.
- Reconcile all active/inactive profiles, memberships, and scope assignments. Report exceptions without auto-correcting them.

Exit criteria: signed-off object inventory; zero unresolved tenant ownership ambiguity for any table selected for migration.

## Phase B — Data model proposal
- Keep `companies` as the tenant root and `concerns.company_id` as the parent relationship.
- Reuse `user_concern_memberships`; do not create a duplicate membership system.
- Propose an explicit Company Owner assignment relation (separate from operational role assignments) with audit history and a minimum-one-active-owner invariant.
- Add Company + Concern scope to `org_units` and `user_scope_assignments` only after confirming all dependent code paths and safe backfill mappings.
- Review every tenant-owned business table for Company/Concern composite reference integrity.
- Propose domain mapping, branding overrides, and licensing metadata as separate additive capabilities; none should grant access by themselves.

Exit criteria: ERD/data dictionary and exact column/constraint/RLS diff reviewed.

## Phase C — Backend security
- Introduce or normalize shared helpers for active Company + Concern membership and tenant-bound org-unit ancestry.
- Update RLS and SECURITY DEFINER functions with explicit search_path, authenticated actor checks, ACL revocation from PUBLIC/anon, and least-privilege grants.
- Ensure ownership administration can affect only its own Company; Concern admins remain Concern-bound.
- Preserve the verified Founder check and keep Founder access tenant-bound for tenant-owned data.
- Ensure generic `system_admin` never becomes Company Owner or Founder implicitly.

Exit criteria: tests prove cross-tenant access denied for SELECT/INSERT/UPDATE/DELETE and RPCs; revocation takes effect immediately.

## Phase D — Migration and rollback design
- Additive-first migrations; no destructive renames or table rebuilds.
- Backfill from an explicit reviewed mapping table/script; do not guess tenant IDs from org-unit names.
- Validate nulls, duplicate ownership, cross-tenant references, row counts, and existing RLS behavior before enforcing constraints.
- Prepare a compensating rollback plan for each phase; preserve audit history and avoid dropping columns or data during rollback.
- Run exact migration files against disposable PostgreSQL 17 fixtures representing the real current schema and legacy data.

Exit criteria: CI runtime harness passes; migration is idempotency-reviewed; rollback/forward-recovery steps documented.

## Phase E — UI / deployment (separate approval)
- Add tenant context/owner settings only after backend contracts are stable.
- Keep tenant switching unavailable when membership is missing/inactive.
- Add Company Owner and Concern Admin screens with explicit confirmation and audit display.
- Do not deploy until production migration is separately approved and verified.

## Approval boundaries
- This plan and branch documentation are not approval to alter Production.
- Each Production migration/data backfill, merge, deployment, or paid infrastructure action requires the user's explicit approval at that step.
