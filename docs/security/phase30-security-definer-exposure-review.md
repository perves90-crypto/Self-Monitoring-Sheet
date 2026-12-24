# Phase 30 — SECURITY DEFINER Exposure Review

**Status:** Read-only audit and remediation plan. This document does not authorize any production privilege change, function replacement, migration, or deployment.

## 1. Audit source and scope

A fresh Supabase Security Advisor security check was run against production project `ezfgtfkdjcfhkblnmsxl` on 2026-12-24. The advisor returned a complete security check with these findings:

| Finding | Severity | Advisor affected count |
|---|---:|---:|
| Public Can Execute SECURITY DEFINER Function | Warning | 11 |
| Signed-In Users Can Execute SECURITY DEFINER Function | Warning | 52 |
| Function Search Path Mutable | Warning | 1 |
| Leaked Password Protection Disabled | Warning | 1 |

These are review findings, not proof that every listed function is exploitable. Several functions are intentionally called by authenticated application workflows, triggers, RLS policies, or RPCs. Any privilege change must be based on dependency and behavior review.

## 2. Exact anonymous execution findings

The advisor specifically identified these 11 SECURITY DEFINER functions as executable by the `anon` role:

1. `audit_team_directory_change()`
2. `can_access_org_unit(uuid)`
3. `fill_sales_hierarchy_snapshot()`
4. `is_global_admin()`
5. `is_team_admin()`
6. `org_unit_is_descendant(uuid,uuid)`
7. `provision_team_directory_so_unit()`
8. `rls_auto_enable()`
9. `sales_entry_snapshot_hierarchy()`
10. `sync_team_directory_hierarchy()`
11. `validate_user_scope_assignment()`

A follow-up catalog query confirmed that anonymous execution is false for the two team-directory write RPCs `admin_import_team_directory_v5(jsonb,jsonb)` and `admin_upsert_team_directory(jsonb)`; those are authenticated-only in the observed catalog.

## 3. Authenticated SECURITY DEFINER functions

The advisor reports 52 affected functions. A catalog snapshot on the same audit pass confirmed that authenticated execution spans multiple business-critical groups, including:

- Team directory import/upsert and team visibility helpers.
- Role permission and global/team admin helpers.
- Sales entry submit/edit/approve/rollback/delete and calendar/sku administration.
- SKU stock save/transfer and access-control helpers.
- Target achievement options, reports, create/save/delete operations.
- Supply Chain demand submit/edit/forward/rollback and access helpers.
- Notification contact, read, comment, and follow-up RPCs.

The exact advisor output is the source of truth for the complete affected list. Re-query immediately before remediation because catalog state can change.

## 4. Search-path finding

The advisor identified `public.validate_org_parent` as having a mutable search path. The catalog query confirms it is a trigger function (`SECURITY DEFINER = false`) with no function-level `search_path` configuration. Review its body and trigger dependencies; if appropriate, pin a safe search path and schema-qualify referenced objects in a narrowly scoped migration.

## 5. Risk-ranked remediation plan

### Priority 0 — Anonymous execution review
For each of the 11 anonymous-executable functions:
- Determine whether it is intended to be callable as an RPC, trigger-only, or internal helper.
- Inspect `proacl`, default privileges, function owner, full definition, trigger bindings, and all direct/indirect callers.
- For trigger-only/internal functions, revoke direct `EXECUTE` from `PUBLIC`/anon while preserving trigger execution semantics and required owner/service access.
- For intentional authenticated RPCs, revoke anon only and retain authenticated grants only after actor/scope validation is verified.
- Do not change a helper used by RLS policies or SECURITY DEFINER callers without regression tests.

### Priority 1 — Authenticated RPC review
Classify the 52 functions into:
1. Intended authenticated RPCs (keep execute after authorization review);
2. Internal helpers invoked by other functions/policies (remove direct client execution where safe);
3. Trigger functions (not exposed as client RPCs);
4. Administrative operations (restrict to explicit least-privilege roles).

For every write-capable RPC, verify:
- Actor is derived from `auth.uid()`, never trusted from client-supplied actor fields.
- Role, tenant, org hierarchy, location, and target-row scope are checked server-side.
- No self-approval or forged approver identity.
- Fixed safe `search_path`, schema-qualified objects, and minimal grants.
- No unintended dynamic SQL or unsafe object-name interpolation.
- Existing workflows continue to work under the intended role.

### Priority 2 — Search path
Inspect `validate_org_parent()` source and its trigger use. Apply a separate, narrow migration only if safe; use a fixed search path and schema-qualified references. Re-test organization hierarchy insert/update validation.

### Priority 3 — Auth password protection
The Auth advisor reports leaked-password protection disabled. This is an Auth project setting, not a SQL migration. Review the impact and configuration path separately; do not change it without explicit owner approval.

## 6. Required test coverage before any production privilege change

- Anonymous cannot invoke internal or administrative SECURITY DEFINER RPCs.
- Authenticated users can invoke only intended RPCs.
- Existing Team Management import and directory operations remain functional for authorized admins.
- Sales entry submit/edit/approve/rollback and calendar controls remain functional for authorized roles.
- SKU & Stock reads, atomic transfers, and immutable ledger behavior remain intact.
- Target Achievement reports and mutations remain scoped.
- Notification contact/read/follow-up workflows remain scoped and operational.
- Supply Chain demand workflow and Depot Inventory reads remain scoped.
- RLS helper calls from policies continue working after direct RPC grants are tightened.
- Trigger execution remains functional even where direct EXECUTE is revoked.
- No new cross-region, cross-tenant, peer, or unrelated location access.

## 7. Explicit safety boundaries

- This is a read-only audit and documentation artifact.
- No production grants/revokes, function definitions, RLS policies, Auth settings, data, stock, employee assignments, or migrations were changed.
- No blanket revoke of `PUBLIC` or `authenticated` is recommended.
- No migration should proceed until the exact function set, callers, trigger bindings, ACLs, and regression tests are reviewed.
- Production changes require a separate exact SQL review and explicit approval at the time of execution.
- Phase 28 tenant-aware synthetic harness remains a required regression suite.
- The six org-unit-less admin/MIS assignments remain unclassified and continue to block production tenant identity backfill.

## 8. Readiness

| Work item | Status |
|---|---|
| Phase 28 synthetic tenant harness | Passed |
| Phase 29 tenant migration runbook | Merged |
| Production SECURITY DEFINER advisor scan | Complete; findings recorded |
| Full per-function caller/ACL review | Pending |
| Regression suite for grant tightening | Pending |
| Production privilege migration | Not drafted / not authorized |
