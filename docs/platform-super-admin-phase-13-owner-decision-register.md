# Phase 13 — Multi-Tenant Owner Decision Register

**Status:** D13-01 approved; D13-02 through D13-05 remain pending. This document records choices that cannot safely be inferred from source code or legacy production data. It does not authorize implementation or production changes.

## Why this gate exists

Phases 1–12 established the current schema/migration drift, the target tenant architecture, the isolated PostgreSQL role-scope contract, and the service-role Edge Function risks. The next implementation work changes authentication, account provisioning, shared security settings, and data ownership. These are business/security decisions, not safe coding assumptions.

## Decision register

### D13-01 — Employee login tenant selection

**Problem:** The current employee login lookup uses employee code without an explicit Company identifier. Employee codes may overlap between companies.

**Owner decision — APPROVED:** Each Company will use its own dedicated Host/domain, while all Companies use the same Self Monitoring System application and shared backend infrastructure. The Company is resolved from the verified incoming Host; employees enter Employee ID + Password only. They do not need to enter a Company Code.

**Examples (illustrative only; not configured domains):**
- T.K Food Products: a dedicated T.K Food Host.
- Square Food & Beverage: a dedicated Square Food Host.

**Mandatory security requirements before implementation:**
1. Maintain a server-controlled, unique Host-to-Company mapping; unknown, inactive, or unverified Hosts must be rejected.
2. Resolve Company ID from the canonical request Host at the trusted server boundary. Do not trust a Company ID, Concern ID, or arbitrary Host supplied in request JSON or client state.
3. Correctly validate proxy/forwarded-host headers; accept them only from explicitly trusted infrastructure and normalize case, ports, and internationalized hostnames consistently.
4. Enforce HTTPS and exact host allowlisting; prevent one tenant from claiming another tenant's Host.
5. Resolve Employee ID within the Host-selected Company and verify the user's active Company membership before password/session issuance.
6. Bind the authenticated session/token to the resolved Company context; re-check tenant membership and authorization on every server-side data operation.
7. Enforce Company/Concern isolation in database RLS, foreign keys, RPCs, and service-role Edge Functions. Host separation alone is not a security boundary.
8. Permit the same Employee ID in different Companies; enforce uniqueness within the appropriate Company namespace, not globally.
9. Test duplicate Employee IDs across Companies, unknown Hosts, Host spoofing, inactive membership, cross-Company token reuse, and direct API access that bypasses the UI.

**Implementation status:** Decision approved; not implemented. This approval does not authorize production schema, Auth, Edge Function, or configuration changes until the isolated tests and remaining gates pass.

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

1. D13-01 is approved. Implement Host-based tenant resolution only after a disposable free PostgreSQL test contract covers trusted Host resolution, spoofing, duplicate Employee IDs, cross-tenant token reuse, and direct API isolation.
2. Record D13-02 before modifying employee login or shared password behavior.
3. Approve D13-03 capability matrix before implementing admin endpoints or provisioning.
4. Verify D13-04 identity through a secure Auth-side process; never commit secrets.
5. Approve D13-05 mapping and reconciliation report before any production backfill.
6. Build disposable, free PostgreSQL test contracts for each Edge Function and RPC; test cross-tenant denial, role escalation, duplicate/retry behavior, and partial failure.
7. Reconcile the exact live schema and migrations again immediately before preparing any production migration.
8. Deploy only after the complete schema, RLS, RPC, Edge Function, Auth, and rollback plan passes isolated tests.

## Safety boundaries

- Documentation only; no production SQL, migrations, Edge Functions, Auth users, secrets, or deployed configuration are changed.
- No paid Supabase project/branch, subscription, or external paid service.
- Existing T.K. Food data is not mapped by guesswork.
- Existing sales, approvals, users, SKU, stock, and reports must be preserved.
- Market Return remains paused and excluded.
- A passing synthetic test does not authorize a production migration.

## Current gate

**D13-01 is approved. Implementation remains blocked on D13-02 through D13-05 and the isolated execution/security gates.** Decisions may be approved one at a time. If an item is unknown, it stays pending; do not substitute an assumption.
