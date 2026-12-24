# Phase 28 — Tenant-aware Authorization Design and Multi-Tenant Test Plan

Date: 2026-12-24  
Status: design only; not an executable migration.

## 1. Confirmed business boundary

The user confirmed that WEST, EAST, and HEAD OFFICE are organizational roots of the same company/concern. They must share one tenant. They are not three tenants.

The six active, primary assignments with `org_unit_id IS NULL` remain unclassified: five `admin` and one `mis`. Do not assign them a tenant, grant platform access, or infer their authority until the owner classifies each account.

## 2. Design principles

1. Tenant identity represents a legal/company concern, not a zone, division, region, factory, or depot.
2. Keep `user_profiles` as the global authentication identity directory. A user may have membership in one or more tenants only where explicitly approved.
3. Every tenant-owned business row must carry a tenant boundary directly or through a strictly enforced parent relationship.
4. Company administrators and platform administrators are different security principals.
5. Role names alone never grant cross-tenant access.
6. Organizational hierarchy grants access only within the same tenant.
7. A frontend filter is not an authorization control. Enforce tenant and scope checks in RLS and every SECURITY DEFINER RPC.
8. Never silently widen existing permissions during migration.
9. Preserve existing sales, approval, calendar, target, team, SKU/stock, demand, notification, and append-only ledger behavior.
10. Do not introduce paid infrastructure or production changes in this design phase.

## 3. Proposed logical data model

### 3.1 Tenant registry

Introduce a company/tenant registry with:
- immutable UUID primary key;
- unique stable tenant code;
- legal/display name and active status;
- created/updated timestamps;
- optional branding/domain metadata reserved for later SaaS use.

Do not use mutable company names or organizational root names as tenant identifiers.

### 3.2 Tenant membership

Introduce a membership relation:
- tenant_id;
- user_id referencing auth.users;
- membership status;
- effective start/end timestamps;
- created/updated timestamps;
- unique active membership rule per tenant/user.

This is the explicit proof that a global identity belongs to a company. A user can have multiple tenant memberships only if deliberately provisioned.

### 3.3 Tenant-scoped organizational hierarchy

Add tenant_id to `org_units` after a reviewed backfill. Enforce:
- every active operational org unit belongs to exactly one tenant;
- parent and child org units belong to the same tenant;
- root records WEST, EAST, and HEAD OFFICE map to the same confirmed tenant;
- hierarchy traversal cannot cross tenant boundaries.

Do not infer the six null-org assignments' tenant membership from org unit ancestry.

### 3.4 Tenant-scoped role assignments

Add explicit tenant_id to `user_scope_assignments` or introduce a normalized tenant-role assignment relation, following compatibility analysis. Requirements:
- tenant_id + user_id must match an active tenant membership;
- non-null org_unit_id must belong to the same tenant;
- null org_unit_id is allowed only for explicitly defined tenant-wide roles;
- platform roles must be stored separately from company roles;
- primary role selection must be unambiguous within the relevant tenant;
- retain effective dates and audit history in the eventual implementation.

The exact physical shape is to be finalized after reviewing all existing app queries, RPC payloads, import/export flows, and role-management screens.

### 3.5 Tenant-owned operational data

Apply tenant ownership to:
- Supply Chain locations, demands, demand lines/events, inventory batches and ledger;
- SKU/stock scope where data is company-owned;
- sales, calendar, approvals, targets, team directory, and other business data where tenant scope is currently implicit through org units.

For Factory and Depot locations, enforce tenant match between location, role assignment, inventory batch, ledger event, and any parent/transfer relationship. Reuse the existing central `sku_items` master; do not create a duplicate SKU master.

## 4. Authorization contract

Create a small set of stable, reviewed authorization primitives before changing existing policies:

### Platform-level
- `is_platform_admin()`: true only for an explicitly provisioned platform administrator.
- Platform access is not inferred from `admin`, `mis`, `it`, `national_admin`, or a null org unit alone.
- Platform actions must be separately audited.

### Tenant-level
- `has_active_tenant_membership(target_tenant_id)`
- `has_tenant_role(target_tenant_id, role_key)`
- `can_access_tenant_org_unit(target_tenant_id, target_org_unit_id)`
- `can_access_tenant_location(target_tenant_id, target_location_id)`

Each helper must fail closed for null, inactive, missing, mismatched, or ambiguous assignments.

### Scope rules
- Tenant Admin: broad access inside its own tenant only.
- MIS/IT: only explicitly granted tenant and capability scopes; no implicit global bypass.
- RSM/ASM/SO and other hierarchy roles: descendant access only within their tenant and assigned scope.
- Factory/Depot staff: access only to assigned active location(s) within their tenant.
- Distribution Manager: all authorized supply-chain locations inside its tenant only.
- Auditor: read-only access to explicitly assigned tenant/scope.
- No user may approve their own submitted transaction where separation of duties applies.

## 5. Existing helper replacement strategy

Do not directly change `can_access_org_unit(uuid)` in place before dependency migration. It is used by multiple existing policies and RPCs and currently grants broad bypass to active `system_admin`, `national_admin`, `admin`, `mis`, and `it` assignments.

Safer approach:
1. Introduce new tenant-aware helpers alongside existing helpers.
2. Add tenant-aware checks to new or shadow policies and RPC validation.
3. Update each existing SECURITY DEFINER function after its callers and expected role semantics are documented.
4. Replace dependent RLS policies in small, reversible groups.
5. Keep old helpers until all consumers are migrated and regression-tested.
6. Remove/deprecate legacy broad helpers only in a separate approved migration after zero remaining dependencies are verified.

SECURITY DEFINER functions must use a fixed safe search_path, schema-qualified object references, explicit actor identity from `auth.uid()`, explicit tenant/scope validation, and least-privilege grants. Never trust caller-supplied tenant_id, actor_id, approval status, or role claims without server-side validation.

## 6. Migration sequence — gated, not authorized

| Phase | Work | Gate |
|---|---|---|
| A | Classify all six null-org assignments; approve tenant membership and platform-role decisions | Owner decision required |
| B | Create tenant registry and membership schema; no business data writes | Separate production migration approval |
| C | Backfill one tenant for WEST, EAST, HEAD OFFICE and all validated org units | Reviewed mapping + approval |
| D | Add tenant scope to assignments and business records; preserve IDs and history | Reconciliation + approval |
| E | Add tenant-aware helper functions and synthetic test fixtures | CI pass |
| F | Migrate policies and SECURITY DEFINER RPCs in small groups | Per-migration approval |
| G | Verify tenant isolation and existing workflow regression | CI + read-only production verification |
| H | Retire legacy helper only after dependency count reaches zero | Explicit approval |

No phase in this document authorizes execution.

## 7. Synthetic security test matrix

Use disposable PostgreSQL fixtures with two synthetic companies, Tenant A and Tenant B. Never use real employee or customer data in the test fixture.

| Actor | Tenant | Scope | Expected result |
|---|---|---|---|
| Platform Admin | Platform | Explicit platform grant | Cross-tenant only for explicitly authorized platform operations |
| Tenant A Admin | A | Tenant-wide | Can read/write permitted A records; cannot read B |
| Tenant B Admin | B | Tenant-wide | Can read/write permitted B records; cannot read A |
| RSM A | A | Assigned region | Can read descendants in A; cannot read sibling/out-of-scope or B |
| ASM A | A | Assigned area | Can read assigned area only; cannot read B |
| SO A | A | Own DB Point/self | Own permitted data only; no peer SO data |
| Factory A | A | Assigned factory | Assigned factory only; no other factory or depot |
| Depot A | A | Assigned depot | Assigned depot only; no other depot or tenant |
| Distribution Manager A | A | Tenant supply chain | All A supply-chain locations only; cannot see B |
| MIS A | A | Explicit capability | Only granted A capabilities; no implicit platform bypass |
| Auditor A | A | Read-only assigned scope | Reads assigned A scope; all writes denied |
| Inactive member | A | Former membership | All tenant data access denied |
| User with A and B membership | A+B | Explicit selected tenant | Each request must resolve and enforce one active tenant context; no accidental union |
| Unclassified null-org user | Unknown | None | Fail closed; no tenant or platform access |

### Required test families

- Cross-tenant SELECT denial for every tenant-owned table.
- Cross-tenant INSERT/UPDATE/DELETE denial, including forged tenant_id values.
- Parent/child org hierarchy cannot cross tenant.
- Factory and Depot assignment/location tenant mismatch rejected.
- Manager branches cannot bypass tenant checks.
- SECURITY DEFINER RPC cannot leak rows or mutate another tenant.
- Frontend-supplied user_id, tenant_id, role, approval status, or location cannot elevate privilege.
- Null, inactive, expired, duplicate, or ambiguous membership fails closed.
- Multi-tenant users cannot accidentally see a union of tenant data.
- Self-approval denied.
- Import preview and commit enforce server-derived tenant/actor/scope.
- Export respects tenant, role scope, active filters, and display unit.
- Existing demand event notifications continue to fire correctly.
- Depot ledger rejects UPDATE and DELETE, including privileged service paths where the immutable ledger rule applies.
- Existing SKU/stock balances and DB Point data remain unchanged by tenant migration.

## 8. Existing workflow regression suite

Run synthetic regression tests for:
- Daily Sales Entry and IMS;
- SO → ASM → RSM approval and return workflow;
- approval event visibility;
- Work Calendar and Off Day access;
- Monthly Targets and Target & Achievement reports/options/save/delete;
- Team Directory import/upsert and profile/scope reads;
- Role Permissions;
- SKU & Stock read/write authorization and ledger behavior;
- Supply Chain demand edit/forward/rollback/submit and demand event visibility;
- Factory/Depot location and batch inventory visibility.

## 9. Exit criteria before a production migration

- All six null-org accounts individually classified and approved.
- Tenant mapping reconciles every active org unit and assignment; no guessed membership.
- Function callers, grants, and SECURITY DEFINER dependencies reviewed.
- Synthetic tests pass for both tenants and all listed roles.
- Existing project regression suite passes.
- No policy/helper broadens access compared with the approved matrix.
- Rollback plan preserves data and historical audit records.
- User explicitly approves the specific production migration and its impact.

## 10. Explicitly not included

- No production migration or DDL/DML.
- No employee assignment changes.
- No changes to live stock, sales, target, or approval data.
- No production deployment.
- No paid Supabase branch or paid infrastructure.
- No Market Return implementation.
- No Notification Read Tracking implementation.
