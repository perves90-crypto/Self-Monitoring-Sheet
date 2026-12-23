# Phase 14 — Distribution Setup RPC Tenant-Security Audit

## Scope

Read-only source audit of the Distribution Setup Edge Function and the SQL RPCs introduced or replaced by migrations `0030_admin_distribution_setup.sql` and `0031_distributor_auto_code_common_password.sql`.

This is a source-level audit only. It does not prove the live database has these migrations applied, and it does not execute SQL against production.

## Current call chain

1. The `distribution-setup` Edge Function validates the caller's Supabase access token with `auth.getUser`.
2. It reads the caller's active `user_profiles.is_active` and active `user_scope_assignments`.
3. It accepts any active assignment whose role is `system_admin`, `admin_department`, or `admin`.
4. It calls service-role-only RPCs for status, common-password configuration, code allocation, and distributor creation.
5. Distributor creation writes a global distributor record, user profile, operational role assignment, and audit record.

## Findings

### F14-01 — Privileged Edge Function authorization is not tenant-bound

The Edge Function accepts the listed administrative roles without checking a Company membership, Concern membership, Host-to-Company mapping, or an assigned tenant scope. The SQL creation RPC receives a caller-supplied actor UUID and checks only that the invocation uses the service role and that the UUID is non-null.

**Required before multi-company rollout:** resolve the trusted Host to a Company server-side; load the authenticated actor's active Company membership and permitted Concern scope; reject mismatches; pass the verified actor and tenant context to the RPC; and revalidate the tenant context inside the transaction. Existing `admin` and `system_admin` roles must not grant Platform Super Admin authority.

### F14-02 — Distributor master and code allocation are global

The distributor table and the DB-code configuration are not tenant-keyed. The code configuration is a singleton row, and allocation advances one shared sequence. Distributor uniqueness and the `user_profiles.employee_code` case-insensitive unique index are also global.

**Required before multi-company rollout:** decide whether DB codes are globally unique or unique within a Company; add Company ownership to distributor records, code configuration, sequence allocation, profile/login identity constraints, and all relevant foreign keys; enforce uniqueness with tenant-aware composite constraints. Do not silently convert existing codes or records.

### F14-03 — Common password configuration is global

The encrypted Common Password is stored in one singleton configuration row. This makes the setting shared across all customers and is incompatible with independent Company administration unless explicitly intended.

**Required before multi-company rollout:** implement Company-specific configuration and key management, or obtain an explicit owner decision for a platform-wide policy. Never return plaintext or ciphertext to browser clients; keep secrets server-side and audit rotation.

### F14-04 — Distributor read policy is global-role based

The RLS policy on `supply_chain_distributors` allows reads when the user has any active `system_admin`, `admin_department`, or `admin` assignment. It does not check tenant membership or Company ownership.

**Required before multi-company rollout:** scope the RLS predicate to the authenticated user's active Company membership and assigned Concern/operational scope. Apply the same tenant predicate to related distributor locations, profile data, role assignments, and reporting queries.

### F14-05 — Provisioning spans Auth and database writes

The Edge Function creates an Auth user before calling the database RPC, then attempts to delete that Auth user if database creation fails. This is compensating cleanup, not a single atomic transaction across Supabase Auth and PostgreSQL. A cleanup failure can leave an orphaned Auth account.

**Required before multi-company rollout:** make provisioning idempotent, persist a tenant-bound provisioning operation/status, detect and safely resume or compensate partial outcomes, and test failure at every boundary. Never weaken the current duplicate checks or remove existing records as a shortcut.

### F14-06 — RPC grants are narrow, but authorization depends on the caller

The reviewed RPCs revoke execution from `public`, `anon`, and `authenticated`, then grant execution to `service_role`. This is an appropriate exposure boundary, but service-role execution bypasses ordinary RLS. Therefore, tenant and actor authorization must be explicit in the Edge Function and revalidated in the database operation; service-role-only grants alone are not tenant isolation.

## Required validation before implementation

- Cross-company attempts against status/configuration, code allocation, distributor creation, and distributor reads.
- Same DB code and Employee ID in different Companies, including case variants.
- Host spoofing, unknown Host, missing Host mapping, and Host/session mismatch.
- Company Admin versus Concern Admin versus Platform Super Admin privilege separation.
- Common-password isolation and rotation.
- Duplicate/retried provisioning requests and simulated Auth/RPC/cleanup failures.
- RLS and SECURITY DEFINER checks for every related table and reporting path.

## Gate and limitations

- Documentation-only; no production database, Auth users, Edge Functions, secrets, or deployment changed.
- Does not assert migrations 0030/0031 are applied to production.
- Does not authorize deploying `distribution-setup` before tenant-aware schema, RLS, RPCs, and tests are complete.
- Free-only: no paid Supabase project, branch, or external service.
- Existing T.K Food records remain unmapped until the owner supplies a verified Company/Concern mapping.
- Market Return remains paused.

## Next dependency

The owner decisions D13-02 through D13-05 remain open: Common Password policy, Company Admin/Concern Admin capability boundaries, verified Platform Super Admin Auth identity, and legacy T.K Food Company/Concern mapping. No production implementation should proceed by guessing these values.
