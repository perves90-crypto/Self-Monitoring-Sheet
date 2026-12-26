# Primary Demand — Reservation Schema Review

Date: 2026-12-26  
Status: Draft schema only; not a migration and not applied.

## Scope

This draft adds Primary-owned batch allocation and reservation-event records. It does not reuse Supply Chain Demand documents or workflow RPCs. It does not write to the source Depot batch table or source Depot ledger.

## Reservation lifecycle

- `unapproved_demand`: allocated atomically at successful Primary DO submission.
- `approved_undelivered`: the same allocation after approval; no second reservation.
- `partially_dispatched`: some cartons dispatched; only the remaining quantity stays reserved.
- `dispatched`: remaining quantity is zero.
- `released`: rejection/cancellation released the remaining quantity; remaining quantity is zero.

All quantities are Cartons with three decimal places. A reservation is unique per Primary order line and Depot batch. Events are append-only.

## Schema safeguards

- Composite tenant/distributor FK to Primary order.
- Composite order-line/order/SKU FK prevents cross-order or cross-SKU line attachment.
- Tenant-bound Depot Location FK.
- Positive reserved quantity; remaining quantity cannot exceed original reservation.
- Terminal states require zero remaining quantity.
- Active reservation index includes unapproved, approved-undelivered and partially-dispatched balances.
- RLS enabled, no client policies, and all direct client privileges revoked.
- Event rows cannot be updated or deleted.

## Important unresolved integrity gate

The source batch table has no tenant columns; tenant binding therefore flows through the referenced Depot Location and must be revalidated by a trusted server transaction. The draft does not yet include a trigger/RPC that verifies batch-to-Depot/SKU consistency or Distributor-to-Depot assignment.

More importantly, repository review found no operational source Depot batch writer/RPC. A Primary reservation writer must not be enabled until all stock writers (receipt, adjustment, reservation, release and dispatch) serialize on the same batch rows. A future dispatch transaction must reduce source on-hand and the Primary reservation remainder together. If this shared locking protocol cannot be guaranteed, dispatch/reservation integration remains blocked.

## Not implemented

- No migration, SQL execution or Production change.
- No RPC or frontend integration.
- No Supply Chain table/data mutation.
- No approval-chain assumptions.
- No stock allocation strategy (FEFO/FIFO) chosen.
- No damaged/blocked batch source field assumed.

## Contract tests still required

Use a disposable PostgreSQL database only after draft reconciliation:
- RLS/default-deny and no direct client grants.
- Tenant, distributor, order, line, SKU, Depot and batch cross-reference rejection.
- Duplicate allocation/idempotency rejection.
- Lifecycle transition and terminal quantity consistency.
- Approval reclassifies same reservation without duplicate.
- Partial dispatch leaves exactly the undispatched remainder reserved.
- Rejection/cancellation releases once.
- Concurrent submitters cannot oversubscribe a batch.
- Concurrent receipt/adjustment/dispatch cannot race with Primary reservation.
- Expired/ineligible batches are excluded.
