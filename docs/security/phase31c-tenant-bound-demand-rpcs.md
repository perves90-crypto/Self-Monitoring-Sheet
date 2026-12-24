# Phase 31C — Tenant-bound Supply Chain demand workflow RPCs

**Scope:** Replace the disabled tenant-unaware demand mutation/recipient APIs with explicit tenant-safe implementations.
**Production impact:** None. This branch contains a migration candidate and disposable PostgreSQL 17 integration harness only.

## Caller compatibility review

The current `src/SupplyChainManagement.tsx` implementation reads demand, location, and event records directly through Supabase SELECT queries. It contains no calls to the Supply Chain submit, edit, forward, rollback, or recipient-list RPCs. The write UI remains unavailable/read-only, so Phase 31C does not enable or invent frontend write behavior.

The legacy 12-argument `supply_chain_demand_submit` signature remains revoked. A new overload requires explicit `p_company_id` and `p_concern_id`; this prevents tenant selection from being inferred from a user's primary membership. Forward, rollback, edit, and recipient-list APIs retain their existing signatures and derive tenant context only from the locked/read demand row.

## Enforcement

- Every actor must have an exact active `user_concern_memberships(user_id, company_id, concern_id)` row.
- Submit requires explicit Company + Concern, and validates the actor's active primary Supply Chain assignment, Distributor, Depot, and initial ASM against that same pair.
- Forward and rollback lock the demand row, then validate actor membership, actor role, recipient membership, recipient role, Distributor hierarchy, and exact Depot assignment in the demand's tenant.
- Edit validates the assigned reviewer in the demand's tenant; all line replacement, finance re-verification reset, event history, and audit history occur in one transaction.
- Recipient lookup only returns active primary role assignments whose users have active membership in the demand's exact tenant.
- Same-role recipients in another Concern are rejected even when both Concerns belong to the same Company.
- Idempotency remains protected by an advisory transaction lock and the existing unique constraint. Reuse of the same idempotency key by the same submitter in a different Concern is rejected.
- Legacy global role helpers and direct event-writing API are no longer executable by client roles. The tenant-scoped actor-role helper returns only the caller's own role.
- All SECURITY DEFINER RPCs use a fixed `pg_catalog, public` search path. No anon/PUBLIC execution is granted.

## Preserved workflow behavior

- Existing approval order and stage names.
- Current-assignee enforcement and row locking.
- Required edit, forward, and rollback reasons.
- Rollback only to an earlier approval role; never to Distributor/DB.
- Finance verification is reset after edits or rollback and recorded on Finance forward.
- Demand number generation, duplicate-submission idempotency, SKU validation, immutable demand event history, and audit_log writes remain in the same transaction.
- Existing notification triggers and depot inventory ledger triggers are not modified.

## PostgreSQL 17 test matrix

The harness executes the exact migration file and covers:
- One user with two active Concerns in one Company.
- Same-role recipients in separate Concerns.
- Explicit tenant stamping on submit.
- Cross-Concern Distributor/Depot and initial ASM rejection with no partial demand insert.
- Same-Concern recipient lookup with no cross-Concern recipient leakage.
- Cross-Concern forward and rollback rejection.
- Successful same-Concern forward, rollback, and edit.
- Event + audit history writes.
- Legacy submit ACL remains disabled; tenant-explicit submit is executable; internal membership helper is not directly callable by authenticated.

## Rollout gate

This phase does not apply the migration to production, enable frontend writes, or deploy. Before any production migration, perform a fresh read-only preflight of all Supply Chain tables and confirm explicit tenant mapping. If any rows exist or tenant mapping is ambiguous, abort and map them explicitly. Production migration and deployment require separate explicit approval.
