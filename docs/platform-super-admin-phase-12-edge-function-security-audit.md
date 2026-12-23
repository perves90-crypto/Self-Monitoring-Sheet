# Phase 12 — Edge Function and Service-Role Authorization Audit

**Status:** Source audit and implementation gate only. No runtime code, secrets, database objects, or deployed functions are changed by this phase.

## Scope reviewed

The current repository source for:
- `employee-login`
- `team-auth-admin`
- `team-create-account`
- `team-account-preflight`
- `distribution-setup`

The review is based on the source currently in `main`. It is not a live deployment verification; the known production deployment inventory is separate and must be rechecked before any deployment.

## Findings

### EF-01 — Global business-admin checks are not tenant-aware

`team-auth-admin`, `team-create-account`, and `team-account-preflight` authorize an active primary `admin` assignment without a Company or Concern membership check. Their service-role queries read or mutate shared user, directory, assignment, and security records. This is a global-admin assumption and cannot safely become customer multi-tenant authorization unchanged.

**Required before multi-tenant enablement:** derive actor identity from a verified Supabase Auth token; resolve active Company membership and explicit permission; constrain every read/write to the actor's authorized Company/Concern; deny by default. Do not interpret legacy `admin` or `system_admin` as Platform Super Admin.

### EF-02 — Distribution Setup uses legacy broad role allow-list

`distribution-setup` currently permits active `system_admin`, `admin_department`, or `admin` assignments after checking an active profile. The check does not bind the operation to a Company/Concern membership or a scoped permission. The RPC calls also need tenant context and server-side ownership enforcement.

**Required before multi-tenant enablement:** define an explicit capability for Distributor Setup, require the appropriate tenant membership and scope, pass trusted tenant identifiers derived from the authenticated actor (never trust client-supplied tenant IDs), and verify every RPC enforces the same tenant boundary. Keep Platform Super Admin as a distinct authority path.

### EF-03 — Employee login resolves a globally unique employee code

`employee-login` looks up `user_profiles.employee_code` without tenant context and returns the Auth session after password validation. In a multi-company system, employee codes may collide across companies and login must not select an arbitrary profile.

**Required before multi-tenant enablement:** establish a deterministic login identifier strategy (for example company code + employee code, or a verified tenant selection step); enforce uniqueness within the intended tenant; return no tenant-specific session context until the selected membership is validated. Preserve existing employee login behavior during a controlled migration; do not guess a Company mapping for legacy users.

### EF-04 — Common Password is global shared state

`team_login_security` is read by employee login and updated by `team-auth-admin` as a singleton row (`id = 1`). That is incompatible with independent Company administration unless explicitly retained as a platform-wide policy.

**Required before multi-tenant enablement:** decide whether common-password recovery is platform-wide or Company-specific. If Company-specific, store one credential policy per Company with tenant-constrained access and audit history. Never expose password hashes, salts, ciphertext, or plaintext to clients. Do not silently change existing password semantics.

### EF-05 — Service-role access bypasses ordinary RLS

All reviewed functions use a Supabase service-role client for privileged reads/writes. Therefore table RLS alone does not establish tenant isolation for these operations. Each function and every invoked RPC must enforce actor authorization and tenant scope explicitly.

**Required before multi-tenant enablement:** add tests for valid, invalid, expired, and cross-tenant actors; verify the authenticated actor is used for authorization; constrain all service-role queries and RPC inputs; assert no cross-tenant side effects; and audit compensation/rollback paths and audit-log writes.

### EF-06 — Provisioning operations require atomicity and safe failure behavior

`team-create-account` performs several Auth and database operations in sequence; `distribution-setup` creates an Auth user, allocates a code, and invokes a database RPC with compensating deletion on failure. Partial failure, retries, duplicate requests, and cross-tenant collisions need explicit contracts.

**Required before multi-tenant enablement:** use idempotency/uniqueness constraints and database transactions for related database writes; design safe Auth compensation and retry behavior; ensure tenant ownership is checked before creating Auth users or allocating codes; test that failures leave no orphaned or cross-tenant records.

## Endpoint authorization matrix (target contract)

| Function | Intended caller | Tenant boundary | Key negative tests |
|---|---|---|---|
| employee-login | Unauthenticated login request | Resolve a single intended Company/Concern before profile selection | Duplicate employee code across Companies; unknown Company; inactive membership; wrong password; ambiguous match |
| team-auth-admin | Explicit Company Admin permission for login-security management | Only the selected Company and its employees | SO/ASM/RSM/AGM/MIS; Concern Admin without capability; legacy admin/system_admin; other Company |
| team-create-account | Explicit Company/Concern user-provisioning permission | Only the caller's Company and assigned Concern(s) | other Company; unassigned Concern; inactive actor; duplicate employee; role escalation; partial failure |
| team-account-preflight | Explicit read-only account-audit permission | Only authorized Company/Concern directory and profiles | other Company; unassigned Concern; non-admin; pagination overflow; leaked Auth metadata |
| distribution-setup | Explicit Distributor Setup capability | Distributor master, code sequence, Auth account, and RPC all within one Company/Concern | legacy roles alone; other Company; unassigned Concern; forged tenant IDs; RPC cross-tenant IDs; duplicate/retry |

This is a target contract, not an authorization grant. Final role-to-capability mapping requires owner approval and must preserve the approved SO/ASM/RSM/AGM/MIS/PM/Head of Sales visibility rules.

## Required test plan

1. **Identity:** missing, malformed, expired, revoked, and valid bearer tokens.
2. **Role separation:** Platform Super Admin is granted only through the dedicated platform authority; legacy `admin` and `system_admin` never imply it.
3. **Tenant isolation:** Company A cannot read, create, update, deactivate, provision, or allocate resources in Company B; Concern Admin is limited to assigned Concern(s).
4. **Scope preservation:** SO, ASM, RSM, AGM, MIS, PM, and Head of Sales retain the approved reporting scopes; provisioning privileges are separate from reporting visibility.
5. **Input trust:** tenant/company/concern IDs supplied by clients are ignored or checked against server-resolved memberships.
6. **Service-role/RPC boundary:** every table operation and RPC rejects cross-tenant identifiers, including forged parent/child combinations.
7. **Side effects:** failed and repeated provisioning requests do not leave orphaned Auth users, duplicate assignments, consumed codes, or incomplete audit events.
8. **Privacy:** responses contain only necessary fields and never return service credentials, password material, or other tenants' directory/Auth details.
9. **Operational parity:** run the tests against the actual function source and actual database/RPC contract in an isolated, free PostgreSQL/Supabase-compatible environment before deployment.

## Explicit non-goals and safety

- No production SQL, RLS policy, Edge Function, Auth account, secret, or deployed configuration is changed.
- No production migration is authorized by this audit.
- No paid Supabase branch/project, paid runner, or external paid service is required or permitted.
- No existing T.K. Food user, employee, distributor, SKU, stock, or sales record is assigned to a guessed Company/Concern.
- No Platform Super Admin Auth UUID is inferred.
- Market Return remains paused and out of scope.

## Exit gate

Before implementing tenant-aware Edge Functions, the owner must approve:
- the Company/Concern selection strategy for employee login;
- whether Common Password recovery is platform-wide or Company-specific;
- the capability matrix for Company Admin, Concern Admin, and operational roles;
- the verified Platform Super Admin identity and legacy T.K. Food Company/Concern mapping.

After those decisions, implement and test one function at a time in an isolated environment. Do not deploy a function ahead of its schema, RLS, RPC, and authorization tests.
