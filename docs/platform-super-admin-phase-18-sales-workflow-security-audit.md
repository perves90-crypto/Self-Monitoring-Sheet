# Phase 18 — Sales Entry, Approval, Rollback, Calendar and Audit Security Audit

**Review type:** Static source/migration audit  
**Base:** `main` after Phase 17 merge  
**Production impact:** None. No database, Auth, RLS, Edge Function, secret, or deployment was changed.  
**Cost:** Free-only; no paid services or infrastructure used.

## Scope and evidence

Reviewed the repository migration sources:

- `0008_central_sales_entry_workflow.sql`
- `0009_sales_entry_region_manager_role_compat.sql`
- `0010_rollback_auto_unlock_correction.sql`
- `0016_single_approval_asm_rsm_division.sql`
- `0018_enforce_sales_entry_action_permissions.sql`
- `0019_enforce_work_calendar_permissions.sql`

This is a source-level review only. It does not certify that every migration is present in, or matches, the live Supabase database. Earlier reconciliation found a mismatch between repository migrations and the live migration ledger. Do not replay these files against production as a batch.

## Executive findings

### F18-01 — Sales workflow authorization is hierarchy-scoped, not tenant-scoped
**Severity: Critical for multi-tenant rollout**

The central workflow uses `sales_entry_can_act_for_so()` and `org_unit_is_descendant()` to scope SO, ASM, RSM and later Division Manager access. Report, line and workflow-event SELECT policies rely on this helper, with an additional `sales_entry_is_admin()` override.

The reviewed tables and predicates do not carry Company/Concern ownership keys. The current hierarchy check therefore cannot establish a Company boundary. The admin override delegates to the global `is_team_admin()` helper. This is not sufficient for a multi-company deployment.

**Required remediation:** add canonical Company/Concern ownership to report, line, calendar, unlock and event records; enforce matching tenant ownership in every RPC, trigger, view and RLS predicate. Replace global admin bypasses with explicit Platform Super Admin / Company Admin / Concern Admin checks, without promoting legacy `admin` or `system_admin` roles.

### F18-02 — Work Calendar is globally readable to authenticated users
**Severity: High**

Migration 0008 creates the `sales calendar readable to authenticated` policy with `USING (true)`. This exposes every row in the shared `sales_work_calendar` table to every authenticated user. Migration 0019 changes date-unlock read access to a permission check, but does not replace the global calendar read policy.

**Required remediation:** scope calendar rows to Company/Concern and the relevant reporting scope. Keep only intentionally shared, non-sensitive calendar metadata globally readable within the same tenant. Add cross-company and cross-concern negative tests.

### F18-03 — Action matrix and workflow RPC eligibility are not fully aligned
**Severity: High**

Migration 0018's default action matrix grants Sales Officer `delete`, while the central `sales_entry_delete()` RPC in migration 0008 permits only assigned ASM/RSM (and is not expanded in the reviewed role-compatibility migration). The matrix also includes `zone_manager` in the manager action group, but the reviewed approval RPC's role allow-list is ASM/RSM/Division Manager. The matrix exposes a `return` action, but the reviewed central workflow schema/statuses and RPC set do not define a distinct return-to-SO transition.

**Required remediation:** define one canonical server-side action contract. For every role/action pair, prove the UI matrix, RPC allow-list, trigger checks and resulting status transition agree. Either implement a fully audited return transition or remove/disable the unsupported action. Do not rely on UI hiding.

### F18-04 — Admin rollback is coupled to a global admin helper
**Severity: High**

Migration 0010 makes rollback change an approved report to `pending_correction` and enables `edit_existing_unlocked` for that report date while preserving the separate new-entry switch. This is a useful correction workflow, but authorization still relies on `sales_entry_is_admin()`, which delegates to global `is_team_admin()`. In a tenant model, a Company Admin must not roll back another Company's report.

**Required remediation:** require tenant ownership plus an explicit scoped rollback capability. Preserve the independent New Entry/Edit Existing switches, mandatory reason, before/after event, and approved-only reporting behavior.

### F18-05 — SECURITY DEFINER RPCs require a catalog-level hardening pass
**Severity: High**

The workflow migrations define multiple SECURITY DEFINER functions with `SET search_path = public`, including hierarchy snapshot, role/scope checks, submission, edit, approval, delete, rollback, calendar and audit functions. The source review cannot establish live function owners, effective EXECUTE ACLs, trigger owners, or whether the live definitions match these files.

**Required remediation:** inspect live `pg_proc`, `pg_namespace`, `pg_roles`, trigger catalog and ACLs. Use a deliberate safe search path (with trusted schemas only and temporary schema excluded/last), schema-qualified object references, least-privilege ownership and explicit EXECUTE grants. Test direct RPC invocation as anon, ordinary authenticated users and out-of-scope tenant roles.

### F18-06 — Workflow audit records have useful history but need tenant and immutability verification
**Severity: High**

The workflow event writer records actor user ID, employee code, role, note and before/after JSON, and also writes to `audit_log`. The event table is granted SELECT to authenticated users and the reviewed migration does not grant direct table writes to authenticated users; inserts are performed through a SECURITY DEFINER writer. This is a positive baseline, but the source alone does not prove append-only behavior against all privileged paths, nor tenant ownership of event rows.

**Required remediation:** add tenant ownership inherited/validated from the report; reject event mutation/deletion for all application roles; verify writer ownership and grants live; test that event history cannot be forged or altered through direct table/RPC access.

### F18-07 — Date-window logic needs explicit edge-case tests
**Severity: Medium**

The source uses Bangladesh local time, starts new-entry eligibility at 1:00 PM on the report date, and closes it at 9:00 AM on the next configured working day. Future dates are rejected even when unlocked. Existing-entry edits use a separate unlock switch. This is consistent with the stated operating rule, but needs automated tests for boundary instants, month/year transitions, long runs of off-days, and the 31-day search limit in `sales_entry_next_workday()`.

**Required remediation:** test 12:59:59 PM / 1:00:00 PM, 8:59:59 AM / 9:00:00 AM, weekends only when explicitly configured, consecutive holidays/off-days, missing calendar rows, and no next working day within the search window. Keep “no sales” distinct from an off-day.

## Positive controls observed

- One report per SO per date is enforced by a unique constraint.
- Report and line writes are routed through SECURITY DEFINER RPCs; direct table writes are not granted to authenticated users in the reviewed migration.
- Submission validates the actor's SO scope, reporting window, JSON array shape, non-empty lines and active SKU IDs.
- Approval uses row locking and a conditional status update to prevent two successful approvals.
- Edit, delete and rollback require reasons and write before/after workflow events.
- The approved reporting view is declared with `security_invoker = true` and filters to approved records.
- Rollback preserves the independent New Entry switch while enabling correction of an existing report.

## Required negative test matrix before production tenant rollout

1. Company A SO/ASM/RSM cannot read, edit, approve, delete, roll back or infer Company B reports, lines or events.
2. Concern Admin can act only within assigned Concern(s); Company Admin only within their Company.
3. Platform Super Admin is determined only by a separately verified platform identity/authority—not legacy `admin`, `system_admin`, `national_admin` or `mis` role names.
4. SO can access only own SO reports; ASM assigned Area; RSM assigned Region; Division Manager/Zone Manager only if explicitly included in the approved scope matrix.
5. MIS/PM/Head of Sales reporting visibility does not grant create/edit/approve/delete/rollback, calendar administration or tenant administration.
6. A denied action remains denied through direct RPC calls and direct REST/PostgREST requests, not only through the UI.
7. Duplicate employee, SO, report and calendar identifiers across separate Companies cannot collide or leak.
8. Approval race: two eligible approvers cannot both succeed; rollback and edit races preserve one valid state and a complete audit trail.
9. Every failed multi-line submit/edit leaves no partial report or line changes.
10. Event rows cannot be updated/deleted or forged by authenticated application users.

## Phase 18 decision

**Do not apply production SQL from this audit.** First reconcile the exact live function/policy/trigger definitions and ACLs, resolve the action-matrix inconsistencies, obtain the pending Company/Concern authority decisions, and implement the tenant-aware version in the free PostgreSQL test harness. Preserve all existing T.K. Food records and keep Market Return paused.
