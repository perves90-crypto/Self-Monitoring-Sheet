# Model B Distributor Provisioning v2 — Coordinator Draft Review

Date: 2026-12-27
Status: static source/design review only. No SQL was executed and no Supabase project was accessed or changed.

## Reviewed artifacts

- `supabase/drafts/model-b-distributor-provisioning-v2-coordinator.sql`
- `docs/PRIMARY-ORG-TENANT-MAPPING-MODEL-B-DISTRIBUTOR-PROVISIONING-V2-COORDINATOR-DRAFT.md`
- `docs/PRIMARY-ORG-TENANT-MAPPING-MODEL-B-DISTRIBUTOR-PROVISIONING-IDEMPOTENCY-REVIEW.md`
- `docs/PRIMARY-ORG-TENANT-MAPPING-MODEL-B-DISTRIBUTOR-PROVISIONING-CONCURRENCY-RUNBOOK.md`
- `docs/PRIMARY-ORG-TENANT-MAPPING-MODEL-B-DISTRIBUTOR-PROVISIONING-AUTH-RPC-INTEGRATION-BLUEPRINT.md`
- Existing Distributor authentication and migrations 0030/0031.

## What the current SQL draft already gets right

1. Durable request UUID and actor + Company + Concern + idempotency-key namespace.
2. Server-computed payload hash field with SHA-256 shape constraint.
3. Unique reserved login code, unique Auth user binding, and service-role-only table access.
4. Explicit unknown Auth outcome and manual-review states.
5. Tenant FK shape references the Concern/Company pair rather than trusting client labels.
6. State version and audit correlation ID are present for a future guarded transition layer.
7. Draft is wrapped in ROLLBACK and is outside `supabase/migrations/`; it is not a deployable migration.

## Blocking gaps before turning this into an implementation migration

### 1. The code reservation operation is not implemented

The table's unique constraint prevents duplicate non-null codes, but the draft has no allocator function that atomically:
- locks a single allocator row (or equivalent sequence);
- allocates one code;
- binds it to exactly one request;
- advances the next-code pointer in the same transaction;
- returns the already-bound code on replay.

The existing legacy `admin_allocate_distributor_code()` is not suitable: it only reads the configured next code. Model B must not call it as if it were a reservation.

A reserved code must not be released/recycled merely because an Auth request timed out. Keep the code bound to the unresolved request until a verified recovery/manual resolution policy permits otherwise. Gaps in the numeric sequence are acceptable; identity reuse is not.

### 2. Global versus tenant-scoped uniqueness remains an owner decision

The current draft has `unique(reserved_login_code)`, making the code globally unique. This is conservative and matches the existing single numeric DB Code sequence, but the earlier coordinator design explicitly lists global-versus-Company/Concern uniqueness as unresolved.

Do not weaken this to tenant-scoped uniqueness without an explicit policy decision and a verified Auth email namespace. The existing email alias is `<numeric-login-id>@distributor.self-monitoring-system.app`, which also makes duplicate numeric IDs across tenants collide at Auth email level.

### 3. Request claim and payload immutability need secured operations

The table must never be written directly by clients or by arbitrary service code. Add narrowly scoped SECURITY DEFINER RPCs with fixed `search_path`, explicit service-role enforcement, revoked PUBLIC/anon/authenticated grants, and state-version compare-and-set.

The claim RPC must:
- derive actor identity from the verified server session, not a client actor ID;
- validate exact active Company/Concern membership and provisioning permission;
- normalize the business payload server-side and calculate its SHA-256;
- return the same request only for the same namespace/key/hash;
- reject same key with a different hash;
- never let a retry overwrite actor, tenant, payload hash, or reserved code.

### 4. State transitions need a database-enforced transition matrix

The draft has a state CHECK constraint but no transition RPC or transition matrix. Required guarded progression:

`requested → code_reserved → auth_creation_pending → auth_created → db_provisioning_pending → completed`

Failure/recovery branches:
- `auth_creation_pending → auth_outcome_unknown` when the provider result cannot be proven.
- `auth_outcome_unknown → auth_created` only after exact metadata/email match and immutable Auth ID read-back.
- `auth_outcome_unknown → manual_review` for zero matches after a complete scan, multiple matches, mismatch, or unresolved conflict; do not blindly create again.
- `db_provisioning_pending → db_failed_retryable` only when finalization is known to have rolled back.
- `db_failed_retryable → db_provisioning_pending` retries the same request and same verified Auth user ID.
- Any contradictory identity binding or tenant/payload mismatch goes to `manual_review`.

Every transition increments `state_version`, records actor/service, timestamp, redacted reason, and audit correlation. Terminal `completed` and `manual_review` states must not be reopened by ordinary retry calls.

### 5. Add result uniqueness and row consistency constraints

Before migration generation, review/add:
- unique constraint on non-null `distributor_id` so one Distributor cannot be attached to multiple requests;
- a consistent rule that `auth_user_id` may only be set after verified correlation/read-back;
- a consistent rule that `distributor_id` exists only in completed state;
- completed state requires Auth ID, Distributor ID, and completion timestamp (already present);
- non-completed states must not carry completion timestamp (already present);
- reservation code is immutable once assigned;
- request namespace and payload hash are immutable after claim.

The Auth ID FK uses `ON DELETE RESTRICT`, which is appropriate for preventing deletion of a bound identity. The final implementation must not add generic Auth deletion compensation.

### 6. Auth create metadata must preserve legacy identity fields

The existing Distributor flow uses:
- email: `<numeric-login-id>@distributor.self-monitoring-system.app`;
- `display_name`;
- `employee_code` equal to the numeric Login ID;
- `account_type: "distributor"`.

Model B Auth creation must preserve the established metadata and add both exact correlation values at initial create time:
- `provisioning_request_id`;
- `reserved_login_id`.

The read-only recovery adapter must compare the configured alias domain, numeric login ID, and both exact metadata fields, then fetch by immutable Auth user ID. Do not use email-only matching or post-create metadata patching.

## Required disposable test expansion

The existing fixture and two-session runbook are useful starting points, but do not prove the real production schema or Auth integration. Add tests for:

1. Two requests racing to reserve the next code: distinct requests receive distinct codes.
2. Same request replay: same reserved code is returned, no second allocation.
3. Auth timeout after provider-side creation: state becomes unknown; exact reconciliation binds the original Auth ID; no second create call.
4. Auth timeout where no identity exists after a complete scan: outcome remains unresolved/manual policy; no blind retry.
5. Two exact Auth matches: manual review.
6. Same Auth user ID submitted to two requests: second binding rejected.
7. Concurrent state transitions with stale state_version: one wins; stale update rejected.
8. Concurrent finalization: exactly one Distributor, Location, profile, membership, scope, role and audit record.
9. Known DB rollback: same Auth ID and same reserved code are retained for retry.
10. Lost HTTP response after commit: replay returns the same completed result.
11. Tenant membership, Division→Region→Area→DB Point ancestry and same-tenant active Depot all fail closed when mismatched.
12. No generic exception handler calls Auth delete/disable.

Run these only in a throwaway PostgreSQL/Supabase environment after separate explicit authorization. The existing runbook is a manual two-session procedure; it has not been executed.

## Next implementation boundary

The safe next coding step is to extend the disposable SQL fixture with allocator locking, request-bound reservation, state-version transition guards, and uniqueness assertions, then run it in an isolated local/disposable PostgreSQL environment. Do not create a production migration or modify the legacy Edge Function until the tenant/membership policy and exact target schema are confirmed.

## Safety record

- Read-only GitHub repository inspection plus documentation commit only.
- No SQL execution.
- No migrations applied.
- No Supabase project, Auth users, secrets, Edge Functions, staging or Production data changed.
