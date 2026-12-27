# Model B Distributor Auth Failure, Retry & Orphan Recovery Design

Status: design only; not approved for production implementation.
Scope: future Distributor provisioning under Model B. This document does not change the current Edge Function, Auth users, database schema, or live Supabase project.

## 1. Current repository finding

The current `supabase/functions/distribution-setup/index.ts`:
- creates a Supabase Auth user with `admin.auth.admin.createUser`;
- then calls `admin_create_distributor_setup` to write Distributor master data;
- attempts `admin.auth.admin.deleteUser` when the RPC reports failure, and also attempts deletion from the outer catch when a created user ID remains in memory.

Auth Admin creation and a Postgres RPC are separate operations. They are not one atomic transaction. A timeout or lost response can make the caller uncertain whether Auth creation or database provisioning committed. Deleting the Auth user based only on a failed/ambiguous RPC response is therefore unsafe. This is a code-path risk identified from repository source, not evidence that a live orphan currently exists.

## 2. Non-negotiable invariants

1. One idempotency key in one actor + Company + Concern namespace represents exactly one normalized request payload.
2. Replaying the same key and same payload returns or resumes the same request; same key with a different payload is rejected.
3. Never create a second Auth identity while the outcome of the first create call is unknown.
4. An Auth identity is not an operational Distributor account. It receives no app membership, scope, Distributor record, or access until the database provisioning transaction completes.
5. Never delete an Auth identity merely because a database call timed out, returned an ambiguous error, or the Edge Function crashed.
6. Do not auto-adopt an existing Auth user by email/phone alone. Require exact, independently verified identity ownership and request correlation.
7. Service-role credentials remain server-side. The browser never receives them.
8. Every recovery action records actor, request ID, prior state, new state, timestamp, reason, and correlation evidence.
9. Tenant, organization ancestry, active membership, canonical DB Point, and same-tenant active Depot are revalidated server-side immediately before final database provisioning.
10. No production migration, Auth operation, or deployment is authorized by this design.

## 3. Proposed request lifecycle (new states; not current application statuses)

- `requested`: idempotency request accepted after actor and payload validation.
- `auth_creation_pending`: Auth create operation is about to be attempted.
- `auth_outcome_unknown`: request timed out or process ended without a trustworthy create result; reconcile before retrying create.
- `auth_created`: exact Auth user ID is durably bound to this request.
- `db_provisioning_pending`: final database transaction is ready to run.
- `completed`: Distributor, canonical Location, membership, operational scope, role assignment, audit record, and request completion committed atomically.
- `db_failed_retryable`: database transaction failed with a known rollback; Auth identity remains quarantined and can be reused only by this request.
- `manual_review`: identity/request correlation is ambiguous or policy validation failed.
- `compensation_pending`: an explicitly approved compensation action is awaiting review; it is not an automatic delete command.
- `compensated`: a separately authorized compensation has been completed and audited.

State transitions must be enforced by a server-side state machine with compare-and-set/row locking. The list is a proposal, not an instruction to add these statuses to existing production tables.

## 4. Safe orchestration

### Phase A — validate and reserve the request
1. Authenticate the actor and verify the existing authorized Admin permission.
2. Validate active Company/Concern membership and permitted provisioning scope.
3. Validate exact Division → Region → Area → DB Point ancestry, same tenant ownership, canonical Location mapping, and active same-tenant Depot.
4. Normalize the submitted identity and business payload on the server. Compute a canonical payload fingerprint; never trust a client-supplied fingerprint.
5. Insert or claim a request using a unique key over actor + Company + Concern + idempotency key.
6. If the key already exists, compare the canonical fingerprint. Reject a mismatch; resume the existing request for an exact match.

### Phase B — create or reconcile Auth identity
1. Persist `auth_creation_pending` before calling Auth Admin.
2. Call Auth Admin create from a server-only Edge Function.
3. If a definite success response returns, persist the Auth user ID and move to `auth_created`.
4. If a definite validation/duplicate response returns, do not blindly create again. Reconcile the existing Auth record only when there is reliable request correlation and exact identity verification; otherwise move to `manual_review`.
5. If timeout, transport failure, process crash, or persistence failure makes the result uncertain, mark/recover as `auth_outcome_unknown`. Search/reconcile through a server-side, bounded procedure using supported Auth Admin capabilities and exact normalized identifiers plus request correlation where available. Do not assume Supabase Auth provides native idempotency keys or arbitrary searchable metadata.
6. If no reliable way to prove whether the Auth call succeeded exists, stop for manual review. Do not issue another create call and do not delete a candidate user.

### Phase C — commit application identity atomically
In one Postgres transaction/RPC, revalidate all tenant and hierarchy constraints, then create:
- Distributor master record;
- canonical Location linked to the exact DB Point;
- active Company/Concern membership (only if this is the approved membership policy);
- authorized operational scope and role assignment;
- audit event;
- request-to-Auth binding and `completed` result.

Use unique constraints so the same Auth user/request cannot create duplicate Distributor or Location records. The transaction either commits all application records or none.

### Phase D — recover a database failure
- A known transaction rollback leaves the Auth identity quarantined: no application membership, role, scope, Distributor record, or usable app authorization.
- Retry the same request with the same idempotency key and fingerprint. Reuse the already-bound Auth user ID; do not call createUser again.
- If the Auth ID was created but its ID was not durably saved, reconcile before any retry. Never assume the missing database binding means Auth creation failed.
- Keep retry count, last error class, and timestamps. Use bounded backoff and an operator-visible reconciliation queue.

## 5. Orphan identity policy

An orphan candidate is an Auth user correlated with an incomplete provisioning request but not linked to a completed application identity.

Default policy:
- quarantine; no app membership/scope/role;
- do not auto-delete;
- do not auto-adopt based on matching email or phone;
- show request ID, Auth user ID (restricted to authorized operators), exact correlation evidence, age, and last error;
- require a privileged reviewer to choose retry, verified bind, or compensation.

Deletion/disable behavior depends on the project's supported Auth capabilities and retention policy. Before any compensation, prove the identity was created by this request, prove it is not used by another application record, check audit/legal retention requirements, require explicit privileged approval, and record the action. If any proof is missing, retain and escalate.

## 6. Required persistence contract (proposed; no migration authored here)

A future request table should contain at minimum:
- immutable request UUID;
- actor user ID, Company ID, Concern ID;
- idempotency key and server-computed payload fingerprint;
- lifecycle state and state version;
- Auth user ID nullable, unique when present;
- normalized login identifier fingerprint (avoid storing unnecessary PII);
- attempt counters and last error category (redacted);
- created/updated/completed timestamps;
- reviewer and recovery audit references.

Constraints:
- unique(actor_user_id, company_id, concern_id, idempotency_key);
- unique(auth_user_id) where auth_user_id is not null;
- no client insert/update access;
- request state transitions only through secured server-side RPCs;
- request, Distributor, Location, membership, scope, and audit writes are transactionally consistent.

Exact column names and FK targets require a schema review before migration authoring.

## 7. Failure matrix

| Failure point | Safe outcome |
|---|---|
| Validation fails before Auth | No Auth user; request rejected |
| Request claim duplicate, same payload | Return/resume existing request |
| Request claim duplicate, different payload | Reject; no Auth call |
| Auth create definite failure | Keep request retryable only if failure is known safe; otherwise manual review |
| Auth create response lost | `auth_outcome_unknown`; reconcile; never blind-create |
| Auth created, ID binding write fails | Reconcile exact Auth identity; quarantine |
| Final DB transaction rolls back | Keep Auth identity quarantined; retry same request |
| Final DB transaction commits but HTTP response lost | Retry reads completed request and returns same Distributor |
| Existing Auth identifier collision without correlation | Manual review; never auto-adopt/delete |
| Recovery cannot prove ownership | Retain orphan candidate and escalate |

## 8. Security and acceptance tests

Before implementation, test:
1. Same key + same payload creates one request.
2. Same key + different payload is rejected.
3. Two concurrent claims produce one request.
4. Simulated Auth success followed by lost response does not trigger a second create.
5. Auth ID binding failure enters reconciliation, not deletion.
6. Database rollback leaves no Distributor/Location/membership/scope records.
7. Retrying a DB rollback reuses the same Auth ID.
8. Lost HTTP response after commit returns the same Distributor on retry.
9. A matching email without request correlation cannot be adopted.
10. A cross-tenant or inactive membership/depot fails before application commit.
11. Unauthorized actors cannot inspect or mutate recovery requests.
12. Every state transition and operator recovery action is auditable.

## 9. Release gates

- Confirm the actual target Supabase schema and deployed Edge Function version.
- Approve the exact membership/role policy for Distributor identities.
- Confirm supported Auth Admin reconciliation capabilities for the project's Supabase version.
- Implement request persistence and state machine only after schema review.
- Run disposable PostgreSQL tests plus isolated Auth integration tests using a dedicated throwaway Supabase project.
- Verify RLS, service-role boundaries, concurrency, lost-response simulations, and recovery audit.
- Obtain separate explicit approval before staging or production migration/deployment.

## 10. Current status

Design only. No Edge Function was changed. No SQL migration was created or applied. No Auth users were created, deleted, disabled, or inspected in the live Supabase project. The companion SQL contract is a disposable fixture and has not been executed.
