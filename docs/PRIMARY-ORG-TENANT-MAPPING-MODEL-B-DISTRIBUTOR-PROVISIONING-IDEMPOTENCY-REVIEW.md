# Model B — Distributor Provisioning v2 Idempotency Review

Date: 2026-12-27
Status: Design and disposable contract fixture authored; not executed

Test SQL:
`supabase/tests/model_b_distributor_provisioning_idempotency_contract.sql`

## Required server flow

1. Verify the caller's access token; derive actor identity from the verified session, never from a client-supplied actor ID.
2. Validate active Company/Concern membership and the explicitly authorized provisioning permission.
3. Validate the full active Division → Region → ASM Area → DB Point ancestry, Distributor Location binding and same-tenant active Depot.
4. Require a client-generated idempotency key and compute a canonical server-side request fingerprint from normalized business inputs.
5. Atomically claim the unique key scoped to actor + Company + Concern. A retry with the same fingerprint returns the existing request; a different fingerprint is rejected.
6. Perform Auth user creation outside the database transaction through the secured account service. Persist an explicit pending/failure state and use a safe retry/compensation procedure; never delete an existing Auth identity unless ownership is proven.
7. In one database transaction, create Distributor, canonical Location, exact membership, operational scope, role assignment, audit event and final response snapshot. Unique constraints bind one provisioning request to one Distributor and one Location.
8. On response loss after commit, the same key returns the original committed result; it must not create another Auth user, Distributor, Location, membership or scope.

## Contract fixture cases

| ID | Scenario | Expected |
|---|---|---|
| P01 | First key claim | One new pending request |
| P02 | Same actor, tenant, key and fingerprint retry | Same request ID |
| P03 | Same key but changed payload | Reject |
| P04 | Complete request then retry completion | Same Distributor; one Location |
| P05 | Completed response snapshot | Stable IDs |
| P06 | Same key in another tenant namespace | Separate request |
| P07 | Missing/short idempotency key | Reject |

## Important limitations

- The SQL is a disposable contract fixture, not a production RPC or application migration.
- It does not call Supabase Auth or create real Auth users.
- It does not prove concurrent behavior under multiple PostgreSQL sessions. A separate two-session race test is required to verify unique-key contention and lock behavior.
- It does not yet test retry after Auth provider timeout, orphan Auth user reconciliation, compensation, membership/scope/RLS writes, or audit integrity.
- Exact production table names and current Distributor provisioning function signatures must be inspected before implementation. Existing provisioning RPCs must not be reused unchanged.

## Release gates

No migration, function deployment, Auth user creation, staging change or Production change is authorized by this document. First run the fixture in a disposable PostgreSQL environment, add two-session concurrency tests, then adapt the design to the exact current schema and review the complete transaction/RLS/grant behavior.
