# Distributor Provisioning — Auth Recovery / Database RPC Integration Blueprint

Status: implementation blueprint only. No Edge Function, migration, RPC, Auth identity, or live database was changed.

## 1. Repository baseline inspected

Files reviewed on `main`:
- `supabase/functions/distribution-setup/index.ts`
- `supabase/migrations/0030_admin_distribution_setup.sql`
- `supabase/migrations/0031_distributor_auto_code_common_password.sql`

### Existing orchestration
The Edge Function authenticates the caller, checks an active profile and one of the existing roles `system_admin`, `admin_department`, or `admin`, reads the encrypted common password, calls `admin_allocate_distributor_code`, creates an Auth user, then calls `admin_create_distributor_setup`.

### Existing database RPC
The current `admin_create_distributor_setup(p_user_id,p_actor_user_id,p_data)` is service-role-only and performs a single Postgres transaction for:
- Distributor Location;
- `supply_chain_distributors` row;
- `user_profiles` row;
- `user_scope_assignments` row;
- `supply_chain_role_assignments` row;
- audit_log row.

The later migration replaces the earlier RPC and locks the configured numeric code row, checks the expected code, creates the records, then increments the sequence. This means the code sequence advances only when the RPC transaction succeeds.

### Confirmed failure behavior / risks
1. If the RPC returns an error, the Edge Function immediately calls `admin.auth.admin.deleteUser(createdUserId)`.
2. The outer catch also attempts deletion whenever `createdUserId` remains set. A timeout or lost response can be ambiguous: the database transaction may have committed even if the caller did not receive its response. Deleting the Auth user in this case can leave a committed Distributor record referencing a deleted Auth identity (the FK is ON DELETE RESTRICT, so deletion may fail, but the Edge Function ignores that deletion result).
3. If Auth creation succeeds but the process crashes before the user ID is persisted anywhere, the request has no durable correlation record.
4. `admin_allocate_distributor_code` reads the current configured code without advancing it. Concurrent requests may receive the same code; the RPC's row lock and expected-code check allow one to win, while another fails after its Auth user may already have been created.
5. Existing RPC validates org parent links and active Depot, but it does not enforce Company/Concern tenant ownership or active exact membership. It writes a Distributor role/scope but does not create the approved Model B membership relationship.
6. The existing Distributor tables/RPCs are still in the Supply Chain schema. This blueprint does not authorize reusing them for the new standalone Primary Demand data model. The current function is an existing Distributor provisioning feature, distinct from Primary Order.
7. The shared common password is decrypted by the Edge Function and supplied to every new Auth account. Credential lifecycle, first-login reset, and per-user password policy require a separate explicit security decision; this blueprint does not redesign that behavior.

These are repository-code observations, not confirmation of live deployed versions or current production data.

## 2. Target architecture

Separate the process into a durable request coordinator and an atomic application-provisioning transaction.

### A. Request coordinator (new server-only capability)
Proposed request record fields:
- request UUID;
- actor user ID;
- Company ID and Concern ID;
- client idempotency key;
- server-computed canonical payload hash;
- state + monotonically increasing state version;
- allocated DB code/login identifier;
- Auth user ID (nullable, unique when present);
- Distributor result ID (nullable, unique when present);
- attempt count, redacted error category, timestamps;
- audit correlation ID.

Unique namespace: `(actor_user_id, company_id, concern_id, idempotency_key)`.

The caller cannot create/update this table directly. All transitions go through secured Edge Function/RPC operations. A repeated key with the same canonical payload resumes the existing request; a different payload is rejected.

### B. Proposed orchestration sequence
1. Validate caller session and existing Admin permission.
2. Validate active exact Company/Concern membership and allowed scope once the Model B membership policy is approved.
3. Validate Division → Region → Area → DB Point exact ancestry, same Company/Concern, canonical DB Point mapping, and active same-tenant Depot.
4. Normalize payload on the server and compute the payload hash.
5. Claim the idempotency request atomically. If exact replay, resume; if hash differs, reject.
6. Reserve a unique DB code/login ID in the same request row or through a dedicated atomic allocator. Do not call the current read-only `admin_allocate_distributor_code` as a uniqueness reservation. Code allocation and request claim must be concurrency-safe.
7. Persist `auth_creation_pending` before calling Auth Admin.
8. Create Auth identity using a deterministic login identifier derived from the reserved code. Include a non-secret request correlation marker in metadata only if the chosen Auth metadata mechanism is verified and supported. Do not assume Auth Admin offers native idempotency.
9. On definite success, persist Auth user ID and `auth_created`. If the response is lost, set/recover `auth_outcome_unknown`; reconcile the exact identifier and request correlation. Never blindly issue a second create call.
10. Call a new secured finalization RPC with request ID and Auth user ID. The RPC locks the request, verifies state/hash/tenant, and revalidates all authoritative mappings.
11. In one database transaction, create Distributor, Location, user profile, operational scope/role, approved membership, audit event, bind result ID, mark request completed, and advance any sequence allocator. All writes commit or roll back together.
12. If finalization definitely rolls back, retain the Auth identity in a quarantined state with no app membership/scope. Retry the same request using the same Auth ID. If finalization outcome is unknown, query request state before any retry.
13. A completed request replay returns the exact same Distributor ID and login code.

## 3. RPC contract proposal

Do not silently change the existing function signature. Introduce a separately versioned contract after schema review.

Suggested server-only operations:
- `claim_distributor_provisioning_request(...)`: validates namespace and payload hash; returns existing or new request.
- `reserve_distributor_login_code(request_id)`: locks allocator and binds a unique code to the request once.
- `record_distributor_auth_result(request_id, auth_user_id, result_state)`: compare-and-set; only service role.
- `finalize_distributor_provisioning(request_id, auth_user_id)`: performs all application DB writes atomically and returns stable Distributor ID.
- `get_distributor_provisioning_recovery(request_id)`: restricted operator read, redacted by default.
- `transition_distributor_recovery(...)`: audited manual recovery action with reason and explicit privileged actor.

Names are proposals, not existing functions. Each function must use a fixed search_path, revoke PUBLIC/anon/authenticated, grant only service_role, validate caller context at the Edge Function, and enforce state transitions inside the database.

## 4. Code allocation and concurrency

The current allocate function returns the configured next code but does not reserve it. The final RPC locks the singleton config row and increments only on successful provisioning. This can cause concurrent requests to create competing Auth users with the same deterministic email before one database transaction wins.

Target behavior:
- reserve code against the durable request before Auth creation;
- unique constraint on normalized login code across active and pending requests;
- same request replay returns its reserved code;
- abandoned request code is not silently recycled until Auth outcome is known;
- sequence advances atomically with reservation, or a reservation table tracks allocated/expired codes;
- recovery retains code-to-request correlation.

A gap in the numeric sequence is safer than reusing a code that may already identify an Auth user.

## 5. Auth identity handling

- Keep service-role key and Auth Admin calls in the Edge Function only.
- Never put passwords, ciphertext, service keys, or recovery tokens in logs or response bodies.
- Never delete an Auth user from generic catch/failure handling.
- Do not match/adopt by email alone. Require exact request correlation and verify the identity is not bound to another request or app account.
- A quarantined Auth user must not receive Distributor profile, active membership, operational scope, role assignment, or app access before successful finalization.
- If the current common-password scheme is retained temporarily, treat that as an existing policy requiring review; do not expose the decrypted password to clients or logs.
- Any delete/disable compensation is a separate, explicitly approved, audited operation after proving ownership and checking for committed references.

## 6. Model B tenant integration gate

Current `admin_create_distributor_setup` validates parent IDs by type and parent_id only. It does not validate Company/Concern because the inspected base `org_units` schema has no tenant columns. Do not add guessed tenant checks to this existing RPC.

After Model B schema and approved legacy mapping are available, finalization must verify:
- selected Division, Region, Area, DB Point all carry the same exact Company/Concern pair;
- parent chain is exact and active;
- actor has active membership in that exact Company/Concern and authorized provisioning permission;
- the Distributor is assigned to the exact canonical DB Point;
- selected Depot is active and same tenant;
- created Distributor's membership/scope and role assignment are consistent with the same tenant.
No tenant can be inferred from labels, codes, location names, or the actor's other memberships.

## 7. Failure and recovery matrix

| Event | Required handling |
|---|---|
| Invalid actor/tenant/chain before Auth | Reject; no Auth create |
| Same key + same hash | Resume existing request |
| Same key + different hash | Reject |
| Code reserved, Auth not attempted | Resume same reserved code |
| Auth definite failure | Keep request retryable only if outcome is known; no duplicate create |
| Auth response timeout | Unknown state; reconcile before another create |
| Auth success, request binding write fails | Reconcile and bind exact identity; quarantine |
| DB finalization known rollback | Keep Auth quarantined; retry same request/Auth ID |
| DB commit succeeded, HTTP response lost | Read completed request and return same Distributor |
| Email/code collision without request correlation | Manual review |
| Recovery cannot prove identity ownership | Retain; do not delete or adopt |

## 8. Required implementation tests

1. Two simultaneous request claims with same key produce one request.
2. Same key/different payload rejected.
3. Two requests cannot reserve the same login code.
4. Exact replay reuses reserved code.
5. Auth create timeout never triggers blind second create.
6. Auth ID can bind to only one request.
7. Auth binding failure leaves no active app role/scope.
8. Finalization rollback leaves no partial Distributor/Location/profile/membership/scope/audit rows.
9. Retry after rollback uses same Auth ID and returns one Distributor.
10. Lost HTTP response after commit returns same Distributor.
11. Cross-tenant DB Point/Depot and inactive membership fail closed.
12. Concurrent finalization cannot duplicate records or sequence allocation.
13. No generic exception path calls Auth delete.
14. Recovery operations are restricted and audited.

## 9. Implementation sequence

1. Approve the membership/role policy and verify actual live schema/version.
2. Design additive request and code-reservation schema against the exact target schema.
3. Build disposable Postgres concurrency and rollback tests.
4. Build isolated Supabase Auth integration tests in a throwaway project, including lost-response simulation.
5. Implement versioned Edge Function/RPC path behind a feature flag; preserve existing path until parity and rollback are proven.
6. Review security, RLS, grants, logs, and credential policy.
7. Obtain separate explicit approval for staging and later production migration/deployment.

## 10. Explicit non-actions

This blueprint does not:
- modify `distribution-setup/index.ts`;
- create or apply a migration;
- change current `admin_create_distributor_setup` or code allocation RPC;
- create, delete, disable, or inspect live Auth users;
- change common password policy;
- deploy any Edge Function;
- change Production or staging.
