# Primary Demand — Depot Reservation Schema Gap

**Status:** implementation blocked; repository/schema inspection only.  
**Scope:** design guardrail. No migration, RPC, Edge Function, or production data change.

## Confirmed current batch schema

The Depot inventory foundation migration defines `supply_chain_depot_inventory_batches` with:

- `quantity_on_hand numeric(18,3)`
- `quantity_reserved numeric(18,3)`
- constraint `quantity_reserved <= quantity_on_hand`

The append-only `supply_chain_depot_inventory_ledger` supports movement types including `DEMAND_RESERVATION` and `RESERVATION_RELEASE`, with a unique `event_key`, movement quantity, previous/new balance, and optional source reference fields.

The migration does **not** define a durable reservation-detail table that identifies each active reservation by source system/order, status, expiry, or release event. The inspected schema therefore exposes one aggregate reserved counter, not separately addressable source-system and Primary Demand reservation balances.

## Mismatch with the reference concurrency harness

The disposable contract in `supabase/tests/primary_depot_stock_reservation_concurrency_contract.sql` models separate `source_reserved` and `primary_reserved` values. This is an abstract invariant model only. Those two fields do not exist in the current Depot batch table and the harness is not wired to a deployed RPC.

Do not implement Primary availability as `quantity_on_hand - quantity_reserved - primary_reserved` against the current table: that could double-count reservations if `quantity_reserved` already includes them. Do not assume the aggregate counter contains only one reservation source either.

## Required decision before production implementation

Choose and document one authoritative representation before writing migrations or RPCs:

1. **Reservation-detail ledger/table:** each reservation has tenant, depot, batch, SKU, source system, source order/event, quantity, lifecycle status, idempotency key, and release/dispatch linkage. Active source and Primary reservations are derived from authoritative active rows under the same batch lock.
2. **Split counters plus detail records:** maintain separate source and Primary counters on the batch, with durable reservation detail and reconciliation constraints. Every writer must update the correct counter and append the immutable movement in one transaction.

Whichever model is selected must provide:
- one deterministic row-lock protocol shared by receipt, adjustment, source reservation, Primary reservation, release and dispatch;
- atomic batch update + reservation detail + append-only ledger event;
- tenant and active Depot validation on the server;
- idempotent retry and conflicting-payload rejection;
- exact three-decimal Carton arithmetic;
- no negative availability or reservation totals above on-hand;
- auditable one-time lifecycle transitions and reconciliation queries.

## Required tests

Before enabling Primary reservations in any live environment, run disposable-database tests against the actual secured RPCs for:
- existing source reservation plus Primary reservation against the same batch;
- competing reservations where combined demand exceeds stock;
- receipt/adjustment versus reservation;
- dispatch/release versus reservation;
- same-key retry and changed-payload conflict;
- transaction rollback with no partial batch, detail, or ledger write;
- cross-tenant Depot/batch access denial;
- reconciliation of batch reserved totals to active reservation detail.

## Release gate

The current schema does not yet prove how the aggregate `quantity_reserved` is partitioned or reconciled. Keep Primary stock reservation disabled until the reservation representation is approved and every production writer is confirmed to participate in the same transaction/locking protocol.

This document does not authorize a production migration, deployment, stock mutation, or Primary order submission.
