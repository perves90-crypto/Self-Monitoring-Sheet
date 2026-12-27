# Primary Demand — Depot Reservation Transaction & Concurrency Design

Date: 2026-12-26  
Status: Design only. Not an executable migration, RPC, or production change.

## 1. Safety boundary

Primary-owned reservations must not become operational until the live Depot schema, tenant mapping, all source stock writers, and a shared locking protocol are verified. The repository review did not identify an operational source batch writer/RPC. This document therefore defines the required contract; it does not claim that locking is currently enforced across the application.

No Primary RPC may be enabled while any receipt, adjustment, source reservation/release, or dispatch writer can modify the same batch without participating in the same row-lock protocol.

## 2. Canonical units and eligible stock

- Store all stock quantities as Cartons with numeric(18,3) precision.
- Reject negative values, zero reservation quantities, and precision beyond three decimals.
- Resolve the Distributor and its assigned active Depot on the server from the authenticated principal and trusted tenant records. Never accept a client-selected Depot as authority.
- Validate tenant pair, active Distributor, active Distributor Location, DB Point/hierarchy association, active assigned Depot, batch-to-Depot relationship, and batch SKU relationship.
- Exclude expired, damaged, blocked, quality-hold, inactive, or otherwise ineligible batches. The authoritative source of these eligibility flags must be confirmed before implementation; do not infer missing flags.
- Available per batch:
  `max(0, quantity_on_hand - source_quantity_reserved - active_primary_remaining)`.
- Active Primary remaining includes unapproved, approved-undelivered and partially-dispatched reservation balances. Do not sum original reserved quantity after partial dispatch.
- Existing Supply Chain reservation balances remain in the source reserved quantity. Never overwrite them or add them twice.

## 3. Required common locking protocol

Every writer that changes physical batch quantity or any reservation affecting that batch must use this same protocol.

1. Begin one database transaction.
2. Validate authenticated user, tenant membership, operational scope, order/distributor ownership, and action permission.
3. Determine all affected batch IDs from trusted order lines/allocation rules. Do not trust client-supplied batch/SKU/depot mappings.
4. Lock batch rows with `SELECT ... FOR UPDATE` in a stable global order (ascending batch UUID). Locking in deterministic order reduces deadlocks.
5. After locks are held, re-read each batch's current on-hand, source-reserved, depot, SKU, expiry and eligibility data.
6. Read active Primary reservation remaining quantities for those batches. Every Primary writer must first lock the corresponding source batch row, so concurrent Primary transactions serialize on the same lock.
7. Validate each requested allocation against the freshly computed available amount. Reject the whole transaction if any SKU/order line cannot be fully allocated unless a separately approved partial-order policy exists.
8. Write the business state, reservation rows and append-only event rows in the same transaction.
9. Commit. Any validation or write error rolls back every affected row.

**Important:** A lock taken only by the new Primary RPC does not protect against legacy writers that do not take the same lock. All stock writers must be inventoried and updated/coordinated before this protocol can be considered effective.

## 4. Order submission transaction

- Accept a client idempotency key scoped to authenticated actor + tenant + operation. Persist a unique key and request fingerprint.
- If the key already completed with the same fingerprint, return the original order result without creating another order/reservation.
- If the same key is reused with a different payload, reject it.
- Resolve Distributor, Depot, SKU master and DP Rate on the server.
- Validate DO quantities and calculate line values using authoritative SKU DP Rate; ignore client-supplied price.
- Lock all required batch rows in stable order, then re-check eligible available Cartons.
- Apply the approved allocation strategy only after FIFO/FEFO policy is decided. Until then, allocation order is an explicit unresolved business rule; do not silently pick a strategy.
- Insert Primary order, lines, batch reservation allocations and audit events atomically.
- New allocations start as `unapproved_demand`; they immediately reduce available stock.
- Validate the full financial available-balance cap in the same transaction/locking boundary as payment/credit reservation. Stock and financial reservation either both succeed or both roll back.
- Return order ID, server-calculated amounts and remaining availability. No direct client writes.

## 5. Lifecycle transactions

### Approval
Lock affected batch rows in deterministic order, lock reservation rows, verify current status is `unapproved_demand`, and update those same rows to `approved_undelivered`. Quantity does not change; do not insert another reservation.

### Rejection or cancellation
Lock batch rows then reservation rows. Release only the current remaining quantity and mark the reservation `released` with remaining zero. Append an event. Repeated requests must be idempotent and must not release twice.

### Partial dispatch
Blocked until every physical stock writer participates in the shared lock protocol. Once enabled: lock batch rows, then reservation rows; validate approved state and dispatch quantity <= remaining; in one transaction decrement source batch on-hand, decrement Primary remaining quantity, update lifecycle state, write source stock ledger movement and Primary event. If any write fails, all changes roll back. Do not reduce on-hand in one transaction and reservation in another.

### Full dispatch
Same transaction as partial dispatch. Remaining reaches zero and state becomes `dispatched`.

## 6. Lock order and deadlock policy

Global lock order for every participating stock writer:
1. Tenant/distributor/order guard rows where needed (consistent order).
2. Depot batch rows sorted by UUID ascending.
3. Primary reservation rows sorted by reservation UUID ascending.
4. Source and Primary ledger/event inserts.

No workflow may lock reservation rows first and then a batch row. Retry only recognized serialization/deadlock failures with bounded attempts and the same idempotency key; do not retry validation failures.

## 7. Concurrent oversell acceptance criteria

For one batch with 10.000 Cartons available, two concurrent submissions each requesting 7.000:
- Exactly one may commit 7.000.
- The other must re-read after obtaining the batch lock and reject due to only 3.000 remaining.
- Final active reservations must be 7.000, not 14.000.
- Physical on-hand and source reservation quantities remain unchanged by an order reservation.
- No partial inserts/events/order header may remain from the rejected transaction.

For two different batches in opposite request order, deterministic UUID lock order must prevent lock-order inversion.

## 8. Required verification before implementation

- Confirm depot foundation and tenant migrations are applied to the intended database.
- Reconcile opening balances and batch receipts.
- Inventory every source stock writer, trigger, RPC, Edge Function and external integration.
- Establish one shared batch-row lock contract across every writer.
- Confirm expiry/damage/blocked/quality-hold source fields and policy.
- Approve FIFO/FEFO allocation and partial-order behavior.
- Confirm Primary reservation coexistence with Supply Chain reservations.
- Confirm payment/credit reservation uses a compatible atomic locking strategy.
- Run disposable-database concurrency tests with independent sessions before any release.

## 9. Explicitly not done

No migration, SQL execution, RPC, Edge Function, frontend integration, production data change, or release. The SQL test companion is a test-plan scaffold only and requires disposable database fixtures and verified schema names before execution.
