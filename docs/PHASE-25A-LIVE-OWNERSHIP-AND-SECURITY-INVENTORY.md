# Phase 25A — Live Production Ownership and Security Inventory (Initial Pass)

**Review type:** Read-only PostgreSQL catalog and aggregate inspection
**Date:** 2026-12-23
**Project:** `ezfgtfkdjcfhkblnmsxl`
**Production changes:** None. No DDL, DML, Auth, grants, policies, functions, secrets, Edge Functions or deployments changed.
**Data handling:** Aggregate row counts and schema/catalog metadata only; no employee names, contacts, password material or sales details copied.

## 1. Scope and limitations

This is the first live ownership inventory pass. It covers public relations, tenant-key coverage, selected constraints, RLS state, policy predicates, function ACL/search-path summaries, triggers, selected view settings, migration ledger and Edge Function inventory.

It is not a penetration test, a full source-vs-live function-definition diff, a row-level ownership determination, or a proof that every API path is safe. It does not authorize Production remediation. All ACL findings must be tested with actual anon/authenticated role behavior because table grants and RLS are separate gates.

## 2. Current live relation inventory

The live public schema contains 23 base tables and one view. All 23 base tables currently have RLS enabled; none of the inspected base tables has FORCE ROW LEVEL SECURITY enabled.

| Relation | Current classification proposal | Tenant key currently present? | Notes |
|---|---|---|---|
| approval_events | Inherit from referenced business record | No | Must prove referenced record and event actor belong to same tenant. |
| audit_log | Company/Concern business audit | No | Keep a separate platform audit stream if platform actions are later introduced. |
| companies | Company master | Company primary identity | Empty at inspection. |
| concerns | Concern master | company_id | Empty at inspection. |
| user_concern_memberships | Concern membership | company_id, concern_id | Empty at inspection; membership is not yet integrated with legacy roles. |
| concern_common_passwords | Concern security secret metadata | concern_id | Server-only relation; no secret readback. |
| concern_password_rotation_audit | Concern security audit | concern_id | Metadata only. |
| team_directory | Company + Concern + org scope | No | 501 rows; global employee_id uniqueness. |
| user_profiles | Global Auth identity + tenant membership/profile | No | 11 rows; employee_code globally unique. |
| user_scope_assignments | Company/Concern role + operational scope | No | 12 rows were recorded in the earlier Phase 1 snapshot; re-count before migration. |
| org_units | Company + Concern hierarchy | No | 112 rows; global (unit_type, code) uniqueness. |
| sku_items | Customer-owned SKU master unless owner approves shared catalogue | No | 60 rows; global sku_code uniqueness. |
| reporting_cycles | Company/Concern reporting calendar | No | Global (cycle_year, cycle_month) uniqueness. |
| monthly_targets | Company + Concern + org scope | No | 6 rows; references global cycle, SKU and org unit. |
| work_calendar_days | Company/Concern + SO/DB scope | No | 0 rows at inspection; references global org units. |
| sales_work_calendar | Company/Concern calendar metadata | No | Legacy authenticated read policy was previously found globally true. |
| daily_sales_entries | Company + Concern + SO + SKU | No | 0 rows at inspection; global SO/SKU/date uniqueness. |
| sales_entry_reports | Company + Concern + SO + workflow | No | 1 row at inspection. |
| sales_entry_lines | Inherit Company/Concern from report; SKU must match tenant | No | 2 rows at inspection. |
| sales_entry_workflow_events | Inherit from parent report | No | Parent and actor tenant must be verified. |
| sales_entry_date_unlocks | Company/Concern calendar control | No | Date and actor scope must be tenant-bound. |
| role_permissions | Global role catalogue + tenant permission configuration (decision needed) | No | Do not mix platform role catalogue with customer permission grants. |
| team_login_security | Legacy global security setting; retire or replace safely | No | Must not become a cross-Company/Concern credential fallback. |
| sales_entry_approved_report (view) | Derived from tenant-owned sales report and lines | No | `security_invoker=true`; anon and authenticated have SELECT grant on the view, while underlying RLS still applies. Verify API behavior under anon and authenticated before rollout. |

**Important:** classifications above are proposals for review, not permission to backfill. The user/owner must approve ambiguous global-vs-tenant ownership, especially SKU catalogue, reporting cycles, audit, and role permissions.

## 3. Aggregate row-count baseline

| Table | Rows |
|---|---:|
| companies | 0 |
| concerns | 0 |
| user_concern_memberships | 0 |
| team_directory | 501 |
| user_profiles | 11 |
| org_units | 112 |
| sku_items | 60 |
| sales_entry_reports | 1 |
| sales_entry_lines | 2 |
| daily_sales_entries | 0 |
| monthly_targets | 6 |
| work_calendar_days | 0 |

Counts are point-in-time and must be refreshed immediately before any backfill or migration.

## 4. Tenant-key and uniqueness blockers

No `company_id`, `concern_id`, or `tenant_id` exists on the current core business relations listed above. The only direct Company/Concern relationships are in the new Company/Concern/membership/password foundation.

Live global uniqueness constraints requiring deliberate tenant-aware redesign (not blind dropping):
- `team_directory(employee_id)`
- `user_profiles(employee_code)`
- `org_units(unit_type, code)`
- `sku_items(sku_code)`
- `reporting_cycles(cycle_year, cycle_month)`
- `daily_sales_entries(so_unit_id, sku_id, sales_date)`
- `sales_entry_reports(so_unit_id, report_date)`

Foreign keys also connect sales, target, calendar and employee assignments to globally identified org units and SKUs. Tenant-safe composite foreign keys or trusted ownership derivation must prevent mixed-tenant references.

## 5. RLS and policy observations

- RLS is enabled on every inspected base table, but FORCE RLS is false on all inspected base tables.
- Company and Concern SELECT policies currently depend on active `user_concern_memberships`; the membership table is empty, so no user currently has a tenant membership through this model.
- Legacy business policies continue to use `can_access_org_unit`, `sales_entry_can_act_for_so`, `sales_entry_is_admin`, `is_team_admin` and related global-role helpers. They do not check Company/Concern membership.
- `team_directory` write policy delegates to `is_team_admin()`, without Company/Concern binding.
- `sku_items` read policy is based on `is_active`, not Company/Concern membership.
- `sales_entry_approved_report` is a security-invoker view, but its view-level SELECT grants include anon and authenticated. Underlying RLS still applies; direct API tests remain required.
- `sales_work_calendar` was previously observed with an authenticated `USING (true)` read policy. Confirm and replace with explicit tenant/calendar scope before any multi-tenant rollout.

### ACL caution

Catalog inspection shows broad table-level privileges for anon and/or authenticated on a number of legacy tables (including approval/audit, daily sales, org units, reporting cycles, SKU, team directory, profiles, assignments and calendars). RLS is an additional gate and the policy set differs by table. These grants are unnecessary attack surface, but catalog privileges alone do not prove that an ordinary API caller can bypass RLS. Before changing grants, run role-based direct SQL/PostgREST tests and then reduce grants to the least privilege required.

## 6. Function/RPC security inventory

The live public schema contains 44 SECURITY DEFINER functions at the time of inspection:
- 40 have `search_path=public`.
- 10 are catalog-reported as executable by anon.
- 32 are catalog-reported as executable by authenticated.

This summary is a prioritization signal, not a claim that every function is exploitable. Some broadly granted functions are trigger functions intended to be invoked through triggers, not ordinary RPC calls. Still, direct EXECUTE ACLs should be reviewed and narrowed where possible.

High-priority functions for the next detailed review include:
- Identity and organization: `can_access_org_unit`, `is_global_admin`, `is_team_admin`, `org_unit_is_descendant`, `can_read_team_directory_row`, `admin_upsert_team_directory`, `ensure_org_unit`, `provision_team_directory_hierarchy`, `validate_user_scope_assignment`.
- Sales workflow: `sales_entry_submit`, `sales_entry_edit`, `sales_entry_approve`, `sales_entry_delete`, `sales_entry_admin_rollback`, `sales_entry_admin_set_calendar_day`, `sales_entry_admin_set_date_unlock`, `sales_entry_can_act_for_so`, `sales_entry_is_admin`, `sales_entry_write_audit`.
- Target and reporting: `target_achievement_report`, `target_achievement_save`, `target_achievement_delete`, `target_achievement_owner_options`, `target_achievement_area_options`.
- Concern security: `create_company_with_initial_concern`, `set_concern_common_password`, `concern_password_fingerprint`.

Most reviewed SECURITY DEFINER functions still use `search_path=public`; hardening requires function-by-function source review, schema qualification, a trusted search path, ACL review and regression tests. Do not mass-rewrite all functions in one migration.

## 7. Trigger inventory

Live non-internal triggers currently connect:
- Team Directory writes to audit and organization hierarchy synchronization.
- Organization unit writes to name normalization, parent validation and DB Point reparent protection.
- Sales reports/entries to permission checks and hierarchy snapshots.
- Monthly targets to SO-owner validation and hierarchy snapshots.
- Work calendar rows to hierarchy snapshots.
- User scope assignments to role/scope validation.

Tenant migration must preserve these invariants and make the trigger-derived ownership consistent with the source record. A trigger must not infer Company/Concern from editable names or silently attach an unrelated tenant.

## 8. Edge Function inventory

Six active Edge Functions are deployed:
- `employee-login` — JWT verification disabled at gateway because it is the public login entry point; the function must validate credentials and resolve tenant context itself.
- `team-create-account`
- `team-account-preflight`
- `team-auth-admin` — legacy global common-password endpoint was retired in source; verify the deployed 410 behavior before rollout.
- `company-concern-setup`
- `concern-common-password`

The two new Company/Concern functions are deployed, but no Company/Concern memberships exist in the live database. The current employee login must not be considered fully multi-tenant until trusted Host-to-Company resolution and session binding are implemented and tested.

## 9. Migration ledger

The live Supabase migration ledger currently reports only four entries:
- `20261222132235_allow_non_so_rollback_corrections_anytime`
- `20261222133624_monthly_target_require_so_and_add_db_point_master`
- `20261223063635_dashboard_target_reporting_access`
- `20261223123420_phase24_concern_tenant_password_isolation`

This does not establish that all repository migration files were applied. Continue source-vs-live reconciliation and never replay the migration directory wholesale.

## 10. Remaining Phase 25A work

This initial pass does not yet complete:
1. Exact per-table row counts for every public relation.
2. Null, duplicate, orphan and cross-reference diagnostics for every relevant FK.
3. Full RLS policy and table-grant matrix for every public relation.
4. Function definition hashes/source diff against repository migrations.
5. Edge Function source diff and tenant-context call-chain review.
6. Storage bucket policies, Auth settings and JWT/session claims review.
7. Owner-approved Company/Concern mapping for existing T.K. Food data.
8. Backup/restore and rollback rehearsal evidence.

## 11. Immediate next step

Continue Phase 25A with table-by-table ownership diagnostics and a source/live diff for identity, Team Directory and organization hierarchy first. These are upstream dependencies for every operational module. Do not start a production tenant migration until:
- the first Company and initial Concern mapping is explicitly approved;
- Company Admin / Concern Admin capabilities are approved;
- the Host/DNS onboarding facts are available;
- the identity/org ownership design is reviewed;
- the migration has passed isolated PostgreSQL tests and a recovery rehearsal.

**Conclusion:** The highest priority is identity + organization tenant isolation, preceded by the remaining read-only ownership diagnostics. Business module expansion and Super Admin UI are lower priority until this foundation is safe.
