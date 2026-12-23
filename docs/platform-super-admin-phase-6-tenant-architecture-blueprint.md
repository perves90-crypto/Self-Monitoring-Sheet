# Phase 6 — Multi-Company Tenant Architecture and Migration Blueprint

**Repository:** `perves90-crypto/Self-Monitoring-Sheet`  
**Review date:** 2026-12-23  
**Status:** Architecture proposal for implementation; no production changes.

## 1. Purpose and non-negotiable boundaries

The application is to become one multi-company platform operated by Perves IT Farm. Perves IT Farm is the platform owner, not a customer-company tenant and not a hard-coded company record.

Authority is separated into three levels:

1. **Platform Super Admin** — platform-wide control over companies, concerns, platform settings and support operations.
2. **Company Admin** — administration only within their own Company, including its concerns.
3. **Concern Admin** — administration only within the Concern(s) assigned to them.

Existing business roles (SO, ASM, RSM, Zone/Division roles, MIS, PM, Head of Sales, AGM and other approved roles) remain operational roles within a Company/Concern and keep their existing reporting visibility rules. Existing `admin` and `system_admin` values must never grant Platform Super Admin authority.

## 2. Proposed core data model

Use UUID primary keys and immutable, human-readable codes. Names and addresses are editable; IDs and codes are not recycled.

| Entity | Purpose | Ownership / key rules |
|---|---|---|
| `platform_operators` | Explicit platform-level authority | Separate from tenant membership; no Company ID; only a trusted server-side bootstrap can grant or revoke it. |
| `companies` | Customer company master | Stable Company ID and unique Company Code; stores display/legal name, full address, contacts, logo, currency, timezone, financial year and status. |
| `concerns` | One or more business concerns within a Company | Stable Concern ID; belongs to exactly one Company; Concern Code unique within Company. |
| `company_memberships` | Users admitted to a Company | User, Company, role, status and audit fields; Company Admin is restricted to that Company. |
| `concern_memberships` | Users admitted to specific Concerns | User, Concern, role and status; Concern Admin is restricted to assigned Concern(s). |
| `user_profiles` | Global person/account profile | Keep identity separate from tenant access; do not use editable profile metadata as authorization. |
| `tenant_import_batches` / `tenant_import_rows` | Auditable master-data imports | Company/Concern ownership, template version, preview, validation errors, confirmation and retry history. |
| `tenant_audit_events` | Tenant-aware audit trail | Company/Concern, actor, action, record, timestamp and before/after data. |

The existing `org_units` hierarchy should be extended with explicit Company ownership and Concern ownership where appropriate. Existing hierarchy IDs and parent relationships must be preserved.

### Data ownership rules

- Every operational business record must carry a Company ID and the relevant Concern ID.
- A master may be shared by all Concerns within one Company only where that sharing is explicitly defined. For example, a Company-wide SKU catalog can have Company ownership and no Concern owner; Concern-specific stock, targets and transactions must have both Company and Concern ownership.
- Never use a nullable Concern ID as an implicit cross-company permission.
- Foreign keys and unique constraints must include tenant ownership where needed, so a record in one Company cannot reference another Company's SKU, org unit, distributor, target or stock record.

## 3. Platform Super Admin security model

- Store platform authority in `platform_operators` or an equivalently isolated platform-role table, not in `user_scope_assignments.role`, user metadata, email suffixes or a frontend flag.
- Provide a server-side helper such as `is_platform_super_admin()` that reads the trusted platform-operator table for `auth.uid()`.
- Revoke direct client writes to platform-operator records. Grant/revoke operations must run through a protected administrative path and produce immutable audit events.
- Do not seed a Platform Super Admin by guessing an email address or embedding a user ID in a migration. Use a one-time, verified bootstrap procedure with server-side credentials and an explicit audit record.
- Platform Super Admin can inspect and administer all Companies and Concerns. Tenant Admin roles cannot create or elevate platform operators.
- High-impact platform actions (suspend Company, change ownership, grant Platform Super Admin, restore tenant data) should require explicit confirmation and create audit events.

## 4. Tenant authorization and RLS pattern

Use a consistent authorization library of database helpers, for example:

- `has_company_access(company_id)`
- `has_concern_access(company_id, concern_id)`
- `is_company_admin(company_id)`
- `is_concern_admin(company_id, concern_id)`
- `is_platform_super_admin()`

These names are illustrative until implementation and tests are complete.

Every RLS policy must enforce:
- Platform Super Admin access only when the trusted platform-operator record is active.
- Company Admin access only when the active Company membership matches the row's Company.
- Concern Admin and operational-role access only for the assigned Concern(s) and their existing approved hierarchy scope.
- No access when membership is inactive, suspended or missing.

Additional requirements:
- Client-side Company/Concern filters improve usability but are not security controls.
- RPCs must validate Company/Concern IDs against the caller's trusted memberships before reading or writing.
- Service-role Edge Functions must independently authenticate, resolve trusted membership, authorize the action and filter every query/write. A valid JWT alone is not authorization.
- Views must use security-invoker semantics where appropriate and remain protected by underlying RLS.
- Replace current broad authenticated read policies for shared calendars, reporting cycles, SKU masters and other tenant data with explicit Company/Concern-aware policies.
- Audit all `SECURITY DEFINER` functions, grants and triggers; use fixed search paths and least-privilege execution grants.

## 5. Login and active Company/Concern context

A single user may be a member of more than one Company or Concern.

Recommended login sequence:
1. Resolve the requested Company context using a Company Code or approved company login identifier.
2. Validate the user's account and active Company membership.
3. If the user has more than one permitted Concern, show only those Concern choices.
4. Set the selected Company/Concern in app state.
5. Every subsequent query/RPC sends the selected context, and the database independently verifies membership and row ownership.

Do not rely on localStorage, a client-supplied role, or editable Auth user metadata to authorize tenant access. The active context is a selector, not proof of access.

## 6. Mapping existing Self Monitoring System data

The current production database has a single-organization model and no Company/Concern ownership columns. Existing records include organization units, employee directory, user profiles, assignments, 60 SKUs, sales, targets and workflow history.

Do not automatically create or assign the initial Company/Concern from a guessed name. The mapping must be confirmed before the backfill because it determines who owns existing production data and who can see it.

Backfill plan:
1. Take a recoverable database backup and export row counts/keys for every affected table.
2. Create the initial Company and Concern records in a controlled setup transaction.
3. Produce a mapping manifest for each existing org unit, user, SKU, target, calendar row, sales report/line, workflow event, stock record and audit event.
4. Validate that every operational record maps to exactly one Company and the correct Concern; identify any shared master records explicitly.
5. Preview unmapped, duplicate and conflicting records. Do not silently assign or discard any row.
6. Backfill in batches with before/after counts and reconciliation checks.
7. Add/validate foreign keys and tenant-aware uniqueness.
8. Enable tenant RLS and test both allowed and denied cross-tenant access before exposing tenant selection in the UI.

The existing 60 SKU master and all current sales/workflow history must be preserved. Browser-local SKU & Stock outbox data must be handled through a separate authorized export/reconciliation process because it is not visible to database backups.

## 7. Application context propagation

After a Company and Concern are selected, the context should be consistent across:
- Login, company/concern selector and application header.
- Dashboard, menus, profile and user management.
- Every operational module and master-data screen.
- Reports, filters, Excel workbooks, PDF, print and filenames.
- Audit logs, approval history, notifications and relevant records.

Use one shared tenant-context provider and one server-validated context contract. Do not independently infer Company/Concern from a page title, employee name, region text or browser preference.

Company Admin can edit Company details and manage Concerns within its Company. Concern Admin can edit only permitted Concern details and records. Platform Super Admin can manage the platform and all tenants.

## 8. Import architecture

All new Company/Concern master imports should use a versioned template and a controlled import lifecycle:

1. Download the current versioned Excel template.
2. Upload the completed workbook.
3. Validate schema, required fields, tenant ownership, references, codes, duplicates and row-level rules.
4. Show a preview separating valid rows from errors.
5. Require an explicit confirmation before any import.
6. Import transactionally or in tracked batches with idempotency keys.
7. Record actor, Company, Concern, template version, file checksum, counts and outcome.
8. Provide an error workbook and safe retry path.

No silent overwrite. Existing 60 SKUs and employee directory must remain the only initial exceptions to the user's Excel-first master-data approach until their ownership and import rules are confirmed.

## 9. Implementation and release gates

**Gate A — Source and schema baseline**
- Complete migration manifest, recover missing ledger-only SQL source, capture schema snapshot and preserve browser-local stock data.

**Gate B — Tenant foundation**
- Add platform operator, Company, Concern and membership tables; helpers; indexes; audit events; and tenant-aware RLS in forward-only migrations.

**Gate C — Existing data migration**
- Confirm the initial Company/Concern mapping, backfill and reconcile all current records without loss.

**Gate D — Authentication and service-role security**
- Update employee login, team account provisioning, preflight and admin credential flows to require and enforce tenant context.

**Gate E — Application context**
- Implement Platform Super Admin console, persisted Company Setup, Company Admin, Concern Admin, tenant selector and consistent context propagation.

**Gate F — Module enablement**
- Migrate and test SKU & Stock, Supply Chain and Distributor backends. Deploy Edge Functions only when all dependencies and secrets are configured and verified.

**Gate G — Regression and production release**
- Test login, role visibility, cross-tenant denial, SO/ASM/RSM/AGM/MIS/PM/Head of Sales access, sales submit/approval/rollback, targets, calendars, exports, stock reconciliation and audit trails in staging before production rollout.

## 10. Out of scope until separately approved

Market Return remains paused. This architecture does not define its outlet selection, return-entry rules, stock restoration, approvals or return history. No Market Return implementation should be started from this document alone.

## 11. No-change statement

This document is an architecture blueprint only. It does not change the production database, application code, user roles, Edge Functions or deployment.

**Phase 6 outcome:** a tenant-safe target design is defined. Implementation must proceed through the release gates above; production backfill must wait until the existing data's initial Company/Concern ownership is explicitly confirmed.
