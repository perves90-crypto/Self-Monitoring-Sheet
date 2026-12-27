-- NON-EXECUTABLE TEST PLAN SCAFFOLD
-- Primary Depot Reservation concurrency acceptance tests.
-- Do not run against production. This file intentionally contains no DML/RPC calls:
-- fixtures, actual RPC names and source-writer integration are not yet verified.

-- TEST A: concurrent oversell, two independent PostgreSQL sessions
-- Fixture: one eligible batch with exactly 10.000 Cartons available after
-- source reservations and existing active Primary reservations.
-- Session 1: submit order A requesting 7.000 Cartons.
-- Session 2: concurrently submit order B requesting 7.000 Cartons.
-- Expected: one transaction commits; the other waits for the same batch row
-- lock, re-reads availability, then rejects. Total active Primary remaining = 7.000.
-- Assert: exactly one order/reservation/event set exists; rejected transaction
-- leaves no partial order, line, reservation, event, financial reservation.

-- TEST B: duplicate idempotency key
-- Submit identical request twice with the same actor/tenant/key/fingerprint.
-- Expected: second call returns original order; no duplicate stock or credit reservation.
-- Reuse the key with a different fingerprint: reject.

-- TEST C: cross-scope and forged references
-- Try mismatched tenant, Distributor, assigned Depot, batch, SKU and order line.
-- Expected: reject before writes; no row/event remains.

-- TEST D: approval does not reserve twice
-- Submit then approve one order.
-- Expected: same reservation row IDs; status changes from unapproved_demand
-- to approved_undelivered; aggregate active remaining is unchanged.

-- TEST E: partial dispatch is atomic
-- Approved reservation 10.000; dispatch 3.250.
-- Expected: source on-hand decreases 3.250 and Primary remaining decreases
-- to 6.750 in the same transaction; source ledger and Primary event both exist.
-- Inject failure between writes: entire transaction rolls back.

-- TEST F: release exactly once
-- Release a partially dispatched reservation with 6.750 remaining.
-- Expected: exactly 6.750 becomes available; second release is idempotent
-- or returns already-completed state without changing balances again.

-- TEST G: shared-writer race
-- Run Primary reservation concurrently with receipt, adjustment, source
-- reservation/release and dispatch writers on the same batch.
-- Expected: every writer participates in the same batch-row lock protocol;
-- no negative available quantity, lost update, or double reservation.

-- TEST H: multi-batch lock ordering
-- Two transactions request overlapping batches in opposite input order.
-- Expected: both acquire locks in canonical ascending batch UUID order;
-- no lock-order inversion. If PostgreSQL reports deadlock from another
-- uncoordinated writer, the integration gate has failed.

-- TEST I: expiry and eligibility
-- Verify expired, damaged, blocked, quality-hold and inactive batches cannot
-- be allocated. The exact source fields and expiry timezone policy must first
-- be approved and mapped.

-- TEST J: financial + stock atomicity
-- Submit order whose stock allocation is valid but whose financial balance
-- is short by 0.01 currency unit.
-- Expected: entire order/stock reservation rolls back. No payment allocation
-- or credit reservation is consumed.
