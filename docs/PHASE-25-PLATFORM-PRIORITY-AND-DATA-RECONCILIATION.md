# Phase 25 — Platform Priority, Live-State Reconciliation and Safe Execution Roadmap

**Status:** Read-only baseline and sequencing plan. No Production data/schema/security changes are authorized by this document.
**Date:** 2026-12-23
**Repository:** `perves90-crypto/Self-Monitoring-Sheet`
**Supabase project:** `ezfgtfkdjcfhkblnmsxl`
**Cost constraint:** Free-only; no paid services, projects, branches or infrastructure.

## 1. Executive decision

The next priority is **not** a Super Admin menu and not another business feature. The platform must first become safely tenant-aware end-to-end. The Company/Concern tables and first-Concern setup path exist, but they are currently an isolated foundation: there are no Company, Concern or Concern membership rows, and the existing business records remain unowned by Company/Concern.

Do not create a production Company or assign legacy records until the owner-approved Company/Concern mapping and capability decisions are recorded. Do not backfill by guessing, and do not run the repository migration folder wholesale against Production.

## 2. Live database snapshot (read-only)

Counts queried directly from the connected Production database on 2026-12-23:

| Entity/table | Current rows |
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

All inspected public business tables have RLS enabled. However, RLS being enabled is not proof of tenant isolation.

### Tenant key coverage

The following core tables currently have no `company_id`, `concern_id`, or `tenant_id` ownership column:

- `team_directory`, `user_profiles`, `user_scope_assignments`
- `org_units`, `sku_items`
- `sales_entry_reports`, `sales_entry_lines`, `daily_sales_entries`
- `monthly_targets`, `reporting_cycles`
- `work_calendar_days`, `sales_work_calendar`

The newer `concerns` and `user_concern_memberships` tables contain Company/Concern keys, but the existing business records do not yet reference them. The Company/Concern tables are empty.

### Important legacy uniqueness and policy constraints

- `team_directory.employee_id` is globally unique.
- `user_profiles.employee_code` is globally unique.
- `org_units` has global uniqueness on (unit_type, code).
- `sku_items.sku_code` is globally unique.
- `reporting_cycles` is globally unique on (cycle_year, cycle_month).
- Current business RLS predicates rely on organization roles and `org_units`, not Company/Concern membership.
- The live `sales_work_calendar` policy was previously observed to allow authenticated users to read all rows; it must be resolved before multi-tenant rollout.
- Team Directory write access relies on a global team-admin helper and is not Company/Concern-bound.

These constraints must be deliberately classified as platform-global, Company-unique, Concern-unique, or operational-scope-specific before any schema change. Do not mechanically add tenant columns without repairing foreign keys, uniqueness, RPCs, views, triggers, Edge Functions, imports, and RLS.

## 3. Migration and implementation reality

The live Supabase migration ledger currently reports four entries:

- `20261222132235_allow_non_so_rollback_corrections_anytime`
- `20261222133624_monthly_target_require_so_and_add_db_point_master`
- `20261223063635_dashboard_target_reporting_access`
- `20261223123420_phase24_concern_tenant_password_isolation`

This is not the same as a conventional replay of the repository's full migration history. The repository's existing architecture notes also document migration-prefix collisions and missing prefixes. Therefore:

1. Treat the live catalog as the Production truth.
2. Treat repository migrations as version-controlled source, not proof of what is deployed.
3. Reconcile each live table, function, policy, trigger, grant and view against source before generating a new migration.
4. Never replay all historical migration files against Production.
5. Test each proposed migration against a disposable/free PostgreSQL 17 environment and define rollback/restore steps before Production apply.

## 4. Owner decisions and known architecture constraints

| Decision | Status | Consequence |
|---|---|---|
| One dedicated verified Host/domain per Company; shared app/backend | Approved in Phase 13 | Host-to-Company resolution, trusted ingress, session binding, DNS/TLS and spoofing tests are mandatory. This is not implemented merely by adding Company IDs. |
| Common Password 100% unique per Concern, globally across Companies | Approved | Keep Concern-specific independent credentials; never introduce Company-wide shared defaults. |
| Company Admin / Concern Admin exact capabilities | Pending | Must approve a least-privilege capability matrix before enabling user administration or data access. |
| Exact Platform Super Admin bootstrap Auth UUID | Pending | No user can be promoted based on display name or legacy admin role. Super Admin UI remains deferred. |
| Legacy T.K. Food Company/Concern mapping | Pending | Existing data must remain unchanged until explicit mapping is approved. |
| Initial customer domain/Host and DNS control | Not yet evidenced | Host-per-Company production login cannot be declared complete until a verified Host and trusted ingress arrangement are available. Do not invent a domain or substitute URL path tenancy. |

## 5. Recommended execution order

### Gate 0 — Protect and baseline Production (first)
- Preserve the current live migration ledger and catalog snapshot.
- Record row counts, primary/foreign keys, unique constraints, RLS policies, function definitions/ACLs, triggers, views, and Edge Function inventory.
- Identify backup/restore capability and a safe rollback strategy using only available free facilities.
- No business data mutation in this gate.

**Exit criteria:** reviewed baseline and migration-drift map; no unknown migration replay.

### Gate 1 — Approve tenant ownership and role contract
- Confirm the first Company identity and legal/display name.
- Confirm which Concern(s) initially belong to it; do not infer that a division name is necessarily a legal Concern.
- Map each existing domain: employees, org hierarchy, SKUs, distributors, sales, targets, calendar, stock, workflow and audit.
- Approve Company Admin / Concern Admin capabilities and the treatment of legacy global roles.
- Confirm Host/DNS ownership for the approved Host-per-Company architecture.

**Exit criteria:** signed-off ownership matrix, role matrix and Host onboarding facts. Any unresolved row remains unmigrated.

### Gate 2 — Implement tenant-safe identity and organization foundation
- Define Company/Concern-aware memberships and session context.
- Make employee identity uniqueness Company-scoped while retaining one global Supabase Auth identity per person where applicable.
- Make org hierarchy and user role/scope assignments tenant-bound.
- Ensure parent/child org units and all related IDs are guaranteed to belong to the same Company/Concern.
- Preserve SO → DB Point → Area → Region → Division → Zone hierarchy and existing MIS/PM/Head of Sales/AGM visibility contracts.
- Add server-side Host resolution and tenant-bound session enforcement before enabling customer login.

**Exit criteria:** duplicate employee-code-across-Companies tests pass; unknown Host, spoofed Host, inactive membership, cross-Company token replay and direct API bypass are denied.

### Gate 3 — Tenant-safe master data
- Company/Concern ownership for SKU master, distributors, depots, factories and other master data.
- Decide which catalogues are truly platform-global versus customer-owned.
- Add tenant-aware unique keys, composite foreign keys and safe import validation.
- Keep existing SKU IDs and references stable; do not duplicate or overwrite the 60 existing SKUs.

**Exit criteria:** master-data reads/writes and import preview/confirm are tenant-bound and preserve stable IDs.

### Gate 4 — Tenant-safe transaction and workflow data
Implement in dependency order:
1. Reporting cycles and work calendar.
2. Monthly targets.
3. Sales Entry, IMS and Order Entry records.
4. Sales lines, approvals, workflow events, rollback and date unlocks.
5. Market Visit and other sales activity records.
6. Stock ledger, transfers and Trade Promotion records where their live schema exists.

Every transaction must resolve its Company/Concern from trusted parent/master records. Enforce same-tenant SKU, SO, org unit, approver, report and workflow event references. Preserve historical hierarchy snapshots and audit history.

**Exit criteria:** role-by-role positive tests and cross-tenant negative tests pass for each workflow transition and direct database/API path.

### Gate 5 — Application context and administration
- Complete Company profile and multi-Concern administration.
- Add Concern Admin/member assignment only after the approved capability matrix is enforced server-side.
- Propagate active Company/Concern context to menus, profile, headers, filters, report queries, exports, print/PDF and audit events.
- Keep Super Admin console deferred unless platform operations require it; its authority remains a separate role and must never be inferred from legacy admin roles.

**Exit criteria:** same user cannot switch or forge another tenant context; each tenant admin sees only their own Company/Concern.

### Gate 6 — Business modules and reporting completion
- Complete module inventory and distinguish real database-backed modules from UI placeholders.
- Finish master data before dependent modules.
- Finish transaction workflows before dashboards and aggregated reports.
- Validate formulas against the user's source workbook before enabling official totals.
- Apply one consistent filter/export engine to every report only after tenant-safe query contracts exist.
- Market Return remains paused until the user first approves its intended workflow.

**Exit criteria:** each module has a documented data source, role matrix, workflow, audit trail, export behavior and test coverage.

### Gate 7 — Release and operational readiness
- Full migration rehearsal, backup/restore rehearsal, RLS and Edge Function adversarial tests.
- Test all required roles and Company/Concern boundaries.
- Web build, Android packaging, regression suite, accessibility/responsive checks and deployment smoke tests.
- Verify Company/Concern labels in every output and no cross-tenant leakage.
- Publish a truthful completion register; no feature is marked complete from a green build alone.

## 6. Immediate next engineering task

**Phase 25A — Read-only ownership reconciliation pack.**

Produce a machine-checkable inventory for each current table and relation containing:
- tenant classification (platform-global / Company / Concern / inherited from parent / operational scope);
- row count and null/duplicate/orphan checks;
- primary, foreign and unique constraints;
- RLS policies and grants;
- functions/RPCs, triggers, views and Edge Functions that read or write it;
- migration source/live definition drift;
- required owner decision and proposed safe backfill rule.

No row-level employee or sales data should be copied into the report. Use aggregate diagnostics and stable internal IDs only where necessary. Do not assign a Company or Concern in Production during this task.

**Exit criteria:** every tenant-owned relation has a documented owner, all dependencies are mapped, and every unresolved business decision is explicitly listed for the owner.

## 7. Non-negotiable safety rules

- No guessed Company/Concern mapping or automatic backfill.
- No destructive table rewrite, data deletion, employee re-creation, or SKU ID replacement.
- No blanket migration replay.
- No UI-only security; RLS, RPC and Edge Function authorization must agree.
- No legacy `admin` or `system_admin` promotion to Platform Super Admin.
- No Company-level Common Password; each Concern password remains globally unique.
- No paid infrastructure or subscription.
- No Market Return implementation until the user approves the described function.
- A phase is complete only after implementation, tests, merge, deployment (where applicable), and live verification.

## 8. Current priority conclusion

**The next work item is Phase 25A, not a new visible module.** Once its ownership map is complete, request only the specific owner decisions that cannot be established from the existing records. Then implement the tenant foundation in dependency order, migrate legacy data only after explicit approval, and only then complete the business modules and reporting layer.
