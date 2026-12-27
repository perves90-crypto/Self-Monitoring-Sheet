# Primary Demand Submit Disposable Contract Harness — Review

Date: 2026-12-27

Test file: `supabase/tests/primary_demand_submit_disposable_contract.sql`

## Safety boundary

- Uses PostgreSQL TEMP tables only.
- Runs inside an explicit transaction and ends with ROLLBACK.
- Does not create or alter objects in `public`.
- Does not insert, update, or delete live application records.
- Must be run only in a disposable PostgreSQL database/session. It is not a Supabase production migration.

## Contracts covered by the fixture

1. Exact Company/Concern pair is required for Party and Order references.
2. An active membership and active Party/SKU are required for the positive baseline fixture.
3. One idempotency key per actor + tenant pair.
4. An Order may be linked to at most one idempotency request.
5. Request lifecycle state is restricted to the currently defined submit lifecycle.
6. Order quantity must be positive.
7. Reserved Depot stock cannot exceed fixture on-hand stock.
8. Available balance cannot be negative.
9. Order line stores the fixture's DP rate snapshot (not TP).

## What this does NOT prove

- It is a schema/constraint fixture, not the production Primary Order schema.
- It does not prove a real submit RPC exists or is secure.
- It does not test SECURITY DEFINER ownership, grants, RLS policies, JWT claims, Supabase Auth, or Edge Function behavior.
- It does not test true concurrent sessions, row-lock contention, deadlock handling, retry recovery, or atomic reservation across every Depot stock writer.
- It does not verify the live financial source, bank slip verification, payment settlement, or credit/advance reconciliation.
- It does not prove Model B legacy org-unit mapping or the live Distributor provisioning path.
- The positive membership check is illustrative; production authorization must resolve the exact authenticated actor, active Company/Concern membership, operational role and scope from trusted database rows.

## Run instructions

Run the full SQL file in a disposable PostgreSQL database using a SQL client. Expected result is a NOTICE beginning:

`PASS: tenant FK, idempotency uniqueness, request/order binding, state allowlist, quantity, stock reservation, balance, and DP snapshot constraints.`

The SQL file has not been executed as part of this commit. Do not report it as passed until a disposable PostgreSQL run is captured.

## Required follow-up tests before production

- Two-session same idempotency key + same payload: one order only, replay returns the same order.
- Same idempotency key + different canonical payload: reject without creating another order.
- Two simultaneous requests competing for the last Depot stock: no over-reservation.
- Two simultaneous requests competing for the same Party balance: no overspend.
- Forged Party, Depot, SKU, DP price, Company/Concern, or actor identifiers: reject.
- Forced failure after each write stage: full rollback, or durable retry state with safe reconciliation where Auth is involved.
- Confirm every Depot stock writer participates in the same locking/reservation protocol before enabling Primary reservations.
