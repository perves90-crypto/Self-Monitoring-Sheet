# Phase 19 — Live Supabase Sales Workflow Security Catalog Audit

**Review type:** Read-only inspection of the connected production database catalogs  
**Project:** `self-monitoring-sheet` (`ezfgtfkdjcfhkblnmsxl`)  
**Database:** PostgreSQL 17.12, `eu-west-1`, project status `ACTIVE_HEALTHY`  
**Production impact:** SELECT/catalog queries only. No DDL, DML, Auth, RLS, function, grant, secret, or deployment changes.  
**Cost:** Free-only; no branch or additional project created.

## Scope and method

Inspected live PostgreSQL catalogs for:

- SECURITY DEFINER functions, owners, `proconfig`, and effective EXECUTE privileges for `anon`, `authenticated`, and `service_role`.
- RLS state and policies on sales, calendar, unlock and audit tables.
- Relation ACLs for relevant tables and the approved-report view.
- Trigger inventory and selected function definitions.
- Approved-report view options and definition.

This is a point-in-time catalog audit, not an adversarial penetration test. No application user impersonation, direct REST exploit attempt, data modification, or business-record read was performed. The earlier repository/live migration-ledger mismatch remains important: this report describes the live catalog as queried, not a claim that the repository migration files were all applied in order.

## Findings

### L19-01 — SECURITY DEFINER routines use `search_path=public`
**Severity: High hardening priority**

The inspected workflow functions are owned by `postgres` and SECURITY DEFINER. Their live `proconfig` is `search_path=public`, including submit, edit, approve, delete, rollback, date-unlock, calendar update, audit writer and role/scope helpers.

**Impact:** This is not proof of an exploitable object-shadowing path in the current schema. It is nevertheless weaker than a deliberately restricted trusted search path. A SECURITY DEFINER function executes with its owner's privileges, so its object-resolution environment must be hardened.

**Required remediation:** qualify sensitive object references; use a deliberate trusted search path with untrusted schemas excluded; review function owners and ACLs; and test all callers with direct RPC access. Do not change these live functions until a tested, reviewed migration and rollback plan exist.

### L19-02 — Two SECURITY DEFINER trigger functions retain PUBLIC/anon EXECUTE ACL entries
**Severity: Medium hardening priority**

The live ACL for `audit_team_directory_change()` and `sales_entry_snapshot_hierarchy()` includes PUBLIC and `anon` EXECUTE, as well as authenticated and service_role. Both are trigger functions in the inspected trigger inventory.

**Important qualification:** PostgreSQL trigger functions cannot be invoked as ordinary SQL functions; they are intended to run through triggers. The ACL result alone does not demonstrate that anonymous users can execute their trigger bodies directly or bypass RLS. It does show that their ACLs retain the default broad execute grant and should be cleaned up for least privilege.

**Required remediation:** revoke PUBLIC/anon/authenticated execution where not required, retain only the privileges needed for trigger execution/administration, and verify trigger operation after the change in an isolated free PostgreSQL test harness.

### L19-03 — The legacy calendar table is globally readable to authenticated users
**Severity: High**

Live policy `sales calendar readable to authenticated` on `sales_work_calendar` targets `authenticated` and has `USING (true)`. The relation has RLS enabled, and authenticated has SELECT. Therefore any authenticated user can read every row in this shared calendar table.

**Required remediation:** scope calendar data to Company/Concern where appropriate. If a calendar is intentionally shared, make that a documented tenant-level rule rather than an unqualified global policy.

### L19-04 — Broad table ACLs exist on legacy sales/calendar/audit relations
**Severity: Medium hardening priority**

Live relation ACLs grant `anon` and/or `authenticated` broad table privileges (including INSERT/UPDATE/DELETE/TRUNCATE) on `audit_log`, `daily_sales_entries` and `work_calendar_days`. RLS is enabled on these tables. The inspected policies are SELECT-only and target authenticated users; no anon write policy or authenticated write policy appeared in the inspected policy inventory.

**Important qualification:** The broad ACLs do not by themselves prove that an ordinary API role can modify rows, because RLS remains an additional gate and the inspected policy set contains no matching write policy. This is still unnecessary privilege exposure and makes future policy mistakes more consequential.

**Required remediation:** reduce table grants to the minimum needed (typically SELECT only for read paths, with writes through narrowly authorized RPCs); retain RLS; test direct REST/PostgREST and SQL role behavior before and after.

### L19-05 — Audit log has a narrow read policy, but no tenant ownership
**Severity: High for multi-tenant rollout**

Live `audit_log` has RLS enabled and a SELECT policy for authenticated users with active `system_admin` or `national_admin` assignments. The policy has no Company/Concern predicate. No other audit_log policy appeared in the catalog query.

**Impact:** The current model is globally role-based, not Company/Concern isolated. This does not establish that a user can read the audit log today without one of those roles; it establishes that the authorization model cannot safely separate customer companies as currently designed.

**Required remediation:** attach canonical Company/Concern ownership to audit events, scope read access by tenant and assigned role, and keep Platform Super Admin authority distinct from legacy system/national admin roles.

### L19-06 — Legacy daily-sales and work-calendar policies are hierarchy-only
**Severity: High for multi-tenant rollout**

Live `daily_sales_entries` SELECT policy calls `can_access_org_unit(so_unit_id)`; `work_calendar_days` SELECT policy does the same. These rows have no verified Company/Concern boundary in the inspected policy expression. Both relations also have broad ACL entries for anon/authenticated, though RLS still gates row access.

**Required remediation:** add tenant ownership and enforce it in canonical org-unit lookup, RLS, RPCs and triggers. Ensure legacy role bypasses cannot cross tenant boundaries.

### L19-07 — SECURITY INVOKER approved-report view is a positive control
**Severity: Informational / positive**

The live `sales_entry_approved_report` view has `security_invoker=true`, selects only rows with report status `approved`, and joins the report and line tables. This is the desired view-security mode for preserving caller permissions on supported PostgreSQL versions.

**Remaining check:** its base-table RLS must become tenant-aware before multi-tenant rollout. The view's relation ACL is broad, but its security-invoker behavior means base-table permissions and RLS still matter.

## Live function privilege observations

- Core user workflow RPCs such as `sales_entry_submit`, `sales_entry_edit`, `sales_entry_approve`, `sales_entry_delete`, `sales_entry_admin_rollback`, `sales_entry_admin_set_calendar_day` and `sales_entry_admin_set_date_unlock` have authenticated EXECUTE and contain internal identity/role/permission checks in the inspected definitions.
- Internal helpers including `sales_entry_actor_role`, `sales_entry_date_is_open`, `sales_entry_next_workday` and `sales_entry_write_audit` do not have authenticated EXECUTE in their live ACLs; they are callable by the owner/service role as observed.
- `sales_entry_snapshot_hierarchy()` and `audit_team_directory_change()` are trigger functions and have PUBLIC/anon entries, as described in L19-02.
- This review did not invoke any privileged RPC as an application user and therefore does not certify every internal authorization branch.

## Required remediation order

1. Preserve a catalog snapshot and compare it with repository migrations; do not replay old migrations.
2. In the free PostgreSQL test harness, reproduce the live schema and test each affected role.
3. Add Company/Concern ownership to sales reports, lines, events, calendar/unlock and audit records with composite tenant-safe relationships.
4. Replace global calendar and hierarchy-only policies with tenant-aware predicates.
5. Reduce broad table ACLs and remove unnecessary PUBLIC/anon EXECUTE grants.
6. Harden SECURITY DEFINER search paths and verify ownership, triggers and EXECUTE ACLs.
7. Test cross-company read/write denial, MIS/PM/Head Sales report-only access, scoped AGM/ASM/RSM/SO access, direct RPC denial, audit immutability and approval/rollback concurrency.
8. Only after all tests and owner decisions are complete, prepare a separately reviewed production migration with explicit rollback steps.

## Phase 19 decision

**No production changes were made. Do not apply remediation SQL directly from this document.** The findings require a tested, tenant-aware design. Existing T.K. Food data must remain untouched and must not be assigned to a guessed Company/Concern. Market Return remains paused.
