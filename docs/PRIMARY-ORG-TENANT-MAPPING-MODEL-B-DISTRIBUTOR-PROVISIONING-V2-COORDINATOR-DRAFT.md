# Model B Distributor Provisioning v2 — Coordinator Schema Draft

**Status:** repository draft only. Not a migration. Not applied to Supabase.

## What this step adds

A durable request-coordination record identifies the exact actor + Company + Concern + idempotency key, stores a server-computed SHA-256 hash of the normalized payload, reserves one login code, binds at most one Auth user ID, and tracks lifecycle state/retries.

The draft contains no Auth creation/deletion logic and no Distributor/Location/membership/scope writes. It does not expose the request table to anon or authenticated; only service_role receives table privileges, with RLS enabled.

## Why it is separate from the old path

The existing distribution-setup implementation creates an Auth user before database finalization and deletes it in generic failure handling. A lost response can make the outcome ambiguous. The existing allocator reads the next code but does not reserve it before Auth creation. This coordinator is intended to make request identity and code reservation durable before any Auth side effect.

## Draft contract

- Exact replay: same actor, tenant, idempotency key, and payload hash returns the same request.
- Mismatched replay: same namespace/key but different hash must reject.
- Login code: globally unique in this draft; tenant-specific code ranges are not assumed.
- Auth identity: one Auth user ID may bind to at most one request.
- Unknown Auth result: transition to auth_outcome_unknown; reconcile before another create attempt.
- Generic failure: never delete an Auth user.
- Completion: only a future atomic finalization RPC may mark completed and bind the Distributor ID.
- Client access: none. The table is not a frontend API.

## Explicitly unresolved before implementation

1. Confirm whether login codes are globally unique or scoped by Company/Concern.
2. Approve the exact actor permission and active-membership policy for Distributor provisioning.
3. Approve the relationship between an Admin's operational scope and tenant membership.
4. Complete Model B org_units tenant ownership and approved legacy mapping.
5. Confirm exact canonical Distributor Location and same-tenant active Depot constraints.
6. Decide common-password lifecycle / first-login reset. This draft does not carry passwords or ciphertext.
7. Design and test state-transition RPCs, allocator locking, Auth reconciliation, and finalization transaction.
8. Verify the live target schema and constraints again before generating a real migration.

## Safety and rollout

- This file is under supabase/drafts/, not supabase/migrations/.
- The SQL ends in ROLLBACK; it is a review artifact and must not be applied as-is.
- No production or staging database was changed.
- No Edge Function was changed or deployed.
- No Auth identity or Distributor master was created, deleted, or modified.
- A disposable PostgreSQL test must validate constraints, idempotency races, code allocation races, state transition guards, and rollback before any migration is considered.