# Phase 29 — Tenant Migration Preflight and Execution Runbook

**Status:** Planning only. This document does not authorize or execute a production migration, data update, deployment, paid infrastructure, or employee access change.

## 1. Confirmed company boundary

- WEST, EAST, and HEAD OFFICE are organizational roots within the same company/concern.
- They must resolve to one tenant/company identity, not three tenants.
- Do not derive tenant identity from root names or create one tenant per root.
- Keep `user_profiles` as the global authentication identity directory.
- Tenant membership and tenant-scoped authorization are separate from global identity.

## 2. Hard blocker: six org-unit-less assignments

The live audit found six active, primary assignments without an `org_unit_id`: five `admin` and one `mis`.

**No migration may assign tenant or platform authority to these records by inference.** Before production backfill, each record must be individually classified and approved as one of:

1. Tenant administrator for the confirmed company tenant;
2. Platform administrator with explicit platform-wide authority; or
3. A different explicitly defined, least-privilege system capability (for example, MIS/IT) with a documented scope.

Until that classification is complete:
- Keep these assignments unchanged.
- Do not grant them tenant membership, platform-admin status, or a tenant-wide bypass.
- Ensure new tenant-aware helpers fail closed for unclassified identities.
- Do not silently translate legacy `admin`, `mis`, or `it` labels into platform authority.

## 3. Pre-migration discovery gate

Before drafting executable production DDL, capture a fresh, read-only inventory and compare it with the Phase 27/28 audit:

- Current schema, constraints, indexes, foreign keys, triggers, grants, RLS enable/force state, policies, views, RPCs, and SECURITY DEFINER functions.
- Every table containing organization-owned business data, including sales, targets, calendars, approvals, SKU/stock, Supply Chain, and future factory/depot records.
- Every direct and indirect dependency on `can_access_org_unit`, `is_team_admin`, `is_global_admin`, and other legacy authorization helpers.
- All SECURITY DEFINER function owners, fixed `search_path`, schema qualification, grants, and actor derivation.
- Existing root, child, and special org-unit assignments; do not fabricate org units for null-scope users.
- Existing data counts and referential integrity baselines for before/after comparison.

Any schema drift from the audited assumptions must stop the migration design until reconciled.

## 4. Target identity and scope model

The proposed target model should include:

- A stable tenant/company registry with immutable tenant ID and unique tenant code.
- Tenant membership records linking global `auth.users` identities to one or more tenants, with active status and lifecycle timestamps.
- A tenant ID on each tenant-owned `org_units` row.
- Tenant context selected from a validated active membership; never trust a client-supplied tenant ID without server-side membership validation.
- Tenant-scoped role assignments. Factory and Depot assignments must reference a location belonging to the same tenant.
- Composite tenant-aware foreign keys for parent/child org hierarchy and location references, preventing cross-tenant relationships at the database boundary.
- Explicit separation of platform administration, tenant administration, and scoped operational roles.
- Effective dates/status where assignment history and future-dated changes require them.

WEST, EAST, and HEAD OFFICE should all be backfilled to the same tenant ID after the company record is approved. Preserve their existing hierarchy and identifiers.

## 5. Safe migration sequence (expand → backfill → enforce)

### Gate A — Design and test
- Produce an exact table-by-table tenant ownership matrix.
- Define nullability, default behavior, composite keys, indexes, and rollback approach.
- Add new tenant-aware authorization helpers alongside legacy helpers; do not replace legacy helpers in place.
- Test with synthetic Tenant A and Tenant B fixtures, including dual-tenant identity context.
- Test role hierarchy (RSM/ASM/SO), Factory/Depot location boundaries, Distribution Manager tenant boundary, forged tenant writes, cross-tenant foreign keys, inactive membership, and self-approval denial.
- Re-run all existing authorization and workflow regression suites.

### Gate B — Approved identity classification
- Obtain explicit owner approval for the six org-unit-less assignments individually.
- Record the approved classification, intended tenant/capability scope, approver, and timestamp.
- If any record remains unresolved, keep it unclassified and fail closed; do not block safe documentation or synthetic testing, but do block production authorization backfill for that identity.

### Gate C — Production preflight approval
Before any production migration, present:
- Exact migration SQL and affected objects;
- Exact row counts and proposed backfill mapping;
- Expected locks, runtime, and compatibility impact;
- Backup/restore and rollback plan;
- RLS and RPC regression evidence;
- Confirmation that no stock, sales, target, calendar, employee, or audit history is being rewritten beyond the approved tenant-key backfill.

Obtain explicit approval for that specific production migration before execution.

### Gate D — Additive schema and controlled backfill
- Add tenant structures and nullable tenant references first.
- Backfill the single confirmed company tenant and its existing organizational roots without changing their IDs.
- Backfill business data only from verified ownership relationships; never infer ownership from display names or client input.
- Validate every row is mapped exactly once or explicitly quarantined for review.
- Add tenant-aware indexes and composite constraints only after orphan/duplicate checks pass.
- Keep existing operational data and append-only ledger/audit history intact.

### Gate E — Authorization cutover
- Deploy additive, fail-closed tenant-aware helpers and policies.
- Migrate consumers in a dependency-controlled order, including RPCs, policies, views, and UI queries.
- Ensure every SECURITY DEFINER RPC validates `auth.uid()`, active membership, selected tenant, role, and target row scope server-side.
- Use fixed safe `search_path`, schema-qualified references, least-privilege grants, and no client-trusted actor/approver fields.
- Do not remove or weaken legacy helpers until every dependency is migrated and regression-tested.
- Replace broad legacy bypass behavior only through reviewed, tested policy/function changes.

### Gate F — Verification and enforcement
- Compare pre/post row counts and business totals.
- Verify zero cross-tenant references, zero unclassified rows accidentally granted access, and no unexpected orphan records.
- Run the full synthetic tenant harness and all existing application/database tests.
- Verify all roles can see only their assigned tenant and operational scope.
- Confirm ledger immutability, existing demand notifications, approval workflow, stock integrity, and audit history.
- Only then propose NOT NULL/FK/RLS enforcement as a separately reviewed production change.

## 6. Rollback and operational safety

- Prefer additive, reversible schema stages until tenant enforcement is proven.
- Never delete or recreate existing organizational, employee, sales, stock, or ledger records as a shortcut.
- Do not disable RLS or immutable ledger triggers to make a migration pass.
- If a backfill mismatch, authorization regression, or unexpected row-count change occurs, stop the rollout and use the approved rollback/restore plan.
- Preserve the ability to move from current hosting to future commercial hosting without changing tenant identity semantics.
- No paid Supabase branch or paid infrastructure is required for this planning stage.

## 7. Explicitly out of scope

- No production DDL/DML or migration execution.
- No production data backfill or employee role reassignment.
- No change to existing DB Point stock or SKU records.
- No merge or deployment authorization implied by this runbook.
- Market Return and Notification Read Tracking remain untouched.
- Factory/Depot operational workflows are not implemented by this authorization runbook.

## 8. Current readiness

| Item | Status |
|---|---|
| WEST/EAST/HEAD OFFICE confirmed as one company | Confirmed |
| Phase 28 synthetic tenant security harness | Passed |
| Web build and unit tests for Phase 28 | Passed |
| Six org-unit-less assignments classified | **Blocked — owner decision required** |
| Full production tenant ownership matrix | Pending fresh preflight |
| Production migration SQL reviewed and approved | Not started |
| Production migration authorization | Not granted |

**Next permitted step:** continue read-only discovery and synthetic testing, then present the six assignment classifications for explicit owner decision before any production identity backfill.
