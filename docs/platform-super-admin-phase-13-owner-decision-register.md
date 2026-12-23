# Phase 13 — Multi-Tenant Owner Decision Register

**Status:** Awaiting explicit owner decisions. This document records choices that cannot safely be inferred from source code or legacy production data. It does not authorize implementation or production changes.

## Why this gate exists

Phases 1–12 established the current schema/migration drift, the target tenant architecture, the isolated PostgreSQL role-scope contract, and the service-role Edge Function risks. The next implementation work changes authentication, account provisioning, shared security settings, and data ownership. These are business/security decisions, not safe coding assumptions.

## Decision register

### D13-01 — Employee login tenant selection

**Problem:** The current employee login lookup uses employee code without an explicit Company identifier. Employee codes may overlap between companies.

**Recommended option:** Require Company Code + Employee Code + Password on login. Company Code selects the tenant namespace; the server then resolves the employee profile and verifies an active membership within that Company. The server must not trust a client-supplied Concern as proof of authorization.

**Alternatives:** (a) verified company-selection step before employee code/password; (b) globally unique employee login identifier with a database-enforced global uniqueness guarantee.

**Owner decision:** Pending.

### D13-02 — Common Password policy

**Problem:** Existing common-password security state is a singleton row. Independent customer companies should not silently share one recovery policy.

**Recommended option:** Company-specific common-password policy, managed only by that Company's authorized administrator, with secure hashing, rotation, audit history, rate limiting, and no secret/hash returned to clients. Platform Super Admin may have a separately audited recovery capability, not routine access to customer secrets.

**Alternative:** Keep it platform-wide only if the owner explicitly confirms this is a platform policy for every tenant.

**Owner decision:** Pending.

### D13-03 — Company Admin and Concern Admin capabilities

**Recommended baseline for approval:**
- Company Admin: manage that Company's profile, concerns, users, organization setup, and tenant-level configuration; view/manage Company data only where a separate module permission grants it.
- Concern Admin: manage assigned Concern's users and configuration only; no other Concern or Company access.
- Operational roles (SO, ASM, RSM, AGM, MIS, PM, Head of Sales): retain approved reporting visibility; reporting visibility alone does not grant user provisioning, security administration, or master-data administration.
- Platform Super Admin: separate platform authority, explicitly assigned and audited; legacy `admin` and `system_admin` never imply it.

**Owner decision:** Pending.

### D13-04 — Platform Super Admin bootstrap identity

**Problem:** No verified Auth UUID has been supplied or proven for the intended Platform Super Admin.

**Required evidence:** The owner must identify the exact Supabase Auth account/UUID through a secure, verifiable process. Do not infer it from email, display name, existing `admin` assignment, or a profile row. Do not place credentials or secrets in GitHub or this document.

**Owner decision:** Pending; no account has been promoted.

### D13-05 — Legacy T.K. Food Company and Concern mapping

**Problem:** Existing production records have no Company/Concern ownership columns. The business hierarchy is present, but it does not prove a legal Company/Concern mapping.

**Required evidence:** Owner-approved mapping of existing T.K. Food users, org units, sales, targets, approvals, SKUs, stock, distributors, and security settings to a Company and one or more Concerns. The mapping must be reviewed with row counts and orphan/duplicate reports before any backfill.

**Owner decision:** Pending; no production data is assigned or changed.

## Implementation order after approval

1. Record D13-01 and D13-02 decisions before modifying employee login or shared password behavior.
2. Approve D13-03 capability matrix before implementing admin endpoints or provisioning.
3. Verify D13-04 identity through a secure Auth-side process; never commit secrets.
4. Approve D13-05 mapping and reconciliation report before any production backfill.
5. Build a disposable, free PostgreSQL test contract for each Edge Function and RPC; test cross-tenant denial, role escalation, duplicate/retry behavior, and partial failure.
6. Reconcile the exact live schema and migrations again immediately before preparing any production migration.
7. Deploy only after the complete schema, RLS, RPC, Edge Function, Auth, and rollback plan passes isolated tests.

## Safety boundaries

- Documentation only; no production SQL, migrations, Edge Functions, Auth users, secrets, or deployed configuration are changed.
- No paid Supabase project/branch, subscription, or external paid service.
- Existing T.K. Food data is not mapped by guesswork.
- Existing sales, approvals, users, SKU, stock, and reports must be preserved.
- Market Return remains paused and excluded.
- A passing synthetic test does not authorize a production migration.

## Current gate

**Implementation is blocked pending owner decisions D13-01 through D13-05.** Decisions may be approved one at a time. If an item is unknown, it stays pending; do not substitute an assumption.
