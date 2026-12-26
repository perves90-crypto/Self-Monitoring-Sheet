# Primary Demand — Depot Stock Integration Design

Date: 2026-12-26
Status: Design only. No migration, RPC, UI integration or production data change.

## Purpose and separation

Primary Demand / DB Order System remains a standalone business workflow with its own order, approval, invoice, delivery, reservation and audit records.

The existing batch-wise Depot Inventory table is only a candidate physical-stock source. Primary Demand must not reuse the existing Supply Chain Demand documents or approval RPCs. Primary reservation records must be stored in a separate Primary-owned table.

## Candidate read source

`supply_chain_depot_inventory_batches`

Read only these source facts after verifying live migration state and tenant scope:

- batch ID
- Depot Location ID
- SKU ID
- batch number
- production date and expiry date
- quantity on hand
- existing quantity reserved

The authenticated server resolves the Distributor's assigned Depot. The browser cannot choose another Depot by supplying an arbitrary ID.

## Quantity presentation

For each SKU, show:

- Depot Stock: physical on-hand quantity across its batches, with the reporting treatment of expired/damaged batches explicitly labelled.
- Existing Reserved: reservation quantity already recorded by the Depot Inventory source for non-Primary workflows.
- Unapproved Demand: Primary reservations on submitted/pending-review orders.
- Approved Undelivered: Primary reservations on approved orders not yet dispatched.
- Available Stock: allocatable quantity after excluding expired/blocked batches, existing reservations, and active Primary reservations.

The screen must not present a number as verified Available Stock until the batch source is reconciled and the reservation coexistence protocol is operational.

## Primary-owned reservation model (proposed)

Create a separate Primary reservation table keyed by Primary order line + Depot batch. Each row records tenant, order, line, Depot, SKU, batch, reserved quantity, lifecycle status, timestamps and actors.

Suggested reservation states:
- `unapproved_demand`: created atomically when a valid DO is submitted.
- `approved_undelivered`: same reservation after approval; no second deduction.
- `partially_dispatched`: some reserved quantity has left the Depot.
- `dispatched`: fully dispatched.
- `released`: order rejected/cancelled and remaining reservation released.

Do not mirror Primary quantities by updating the Supply Chain batch's `quantity_reserved`; that field remains owned by its existing workflow. Primary totals are derived from Primary reservation rows.

## Availability formula

For each eligible (non-expired, non-blocked) batch:

`Primary allocatable = max(0, quantity_on_hand - source quantity_reserved - active Primary reservations)`

SKU Available Stock is the sum of eligible batch allocatable quantities, subject to the SKU's approved unit conversion and pack precision.

Unapproved Demand and Approved Undelivered are shown separately, but both reduce Available Stock. Approval only transfers the same reservation between those two display buckets.

When dispatch is confirmed, the same transaction must reduce physical on-hand quantity and reduce the corresponding Primary reservation remainder. This prevents a second deduction or a temporary stock increase.

## Required transaction protocol

A future Primary submit RPC must:

1. Authenticate the caller and verify active tenant membership and RSM/ASM/SO/Distributor scope.
2. Resolve and snapshot the authorized Depot.
3. Lock all candidate Depot batch rows in deterministic order.
4. Re-read on-hand and existing source reservations after acquiring locks.
5. Sum active Primary reservations under the same locking protocol.
6. Allocate requested quantity to eligible batches using the approved FEFO/FIFO rule.
7. Verify all requested SKU quantities and the complete order value (server DP Rate and tax rules).
8. Insert the Primary order, lines, batch reservations and audit events in one transaction.
9. Roll back the entire submission if any SKU, stock, credit, price, tenant or permission check fails.

Approval must only change reservation lifecycle status. Rejection/cancellation releases the reservation once. Partial dispatch consumes only the dispatched amount and retains the remaining approved undelivered amount.

## Concurrency and coexistence gate

The candidate Depot Inventory foundation currently has read access but no stock-write RPCs in the inspected migrations. Before Primary reservations are enabled, audit every future/installed stock writer and require it to serialize on the same batch rows. Otherwise a concurrent Supply Chain receipt, reservation, adjustment or dispatch could race with Primary allocation and oversell physical stock.

No separate Primary reservation table alone can solve a race with a writer that does not participate in the same locking protocol. If that cannot be guaranteed without modifying an existing workflow, the user must approve the cross-workflow stock coordination design before implementation.

## Fail-closed conditions

Do not accept a Primary order if:
- the required Depot inventory migrations are not confirmed live;
- batch opening quantities are not reconciled;
- source reservation values are not trustworthy;
- the batch is expired, blocked, damaged or otherwise ineligible;
- SKU unit conversion or minimum order precision is unresolved;
- any stock writer bypasses the shared batch-lock protocol;
- the Distributor-to-Depot mapping is missing, inactive or tenant-mismatched.

## Explicit non-scope

- Do not repurpose Supply Chain Demand or its approval workflow.
- Do not write directly to Depot Inventory from the browser.
- Do not reuse DB Point stock snapshots or `sku_stock_ledger`.
- Do not apply migrations or create production RPCs as part of this design document.

## SKU unit and precision audit (2026-12-26)

The inspected SKU master migration `0023_central_sku_stock_backend.sql` defines:

- `sku_items.unit`
- nullable `sku_items.pieces_per_carton numeric(18,3)`
- `sku_items.pack_size`
- `sku_items.dp_rate numeric(18,2)`
- `sku_items.tp_rate numeric(18,2)`

The existing display helper `src/domain/displayUnit.ts` converts Cartons to Pieces using `piecesPerCarton`; when that field is absent or zero, the helper returns zero pieces. The existing DB stock UI also contains a hard-coded company SKU conversion map, but that map is not an authoritative server-side Primary Demand contract and must not be copied into a new RPC.

### Required Primary Demand safeguards

1. The Primary order-entry quantity is carton-based unless a separately approved SKU-specific base-unit rule says otherwise.
2. Use the authoritative active SKU Master `pieces_per_carton` value for conversions; do not use a browser-provided or hard-coded conversion factor.
3. If a SKU's required conversion is missing, zero, invalid or inconsistent with its configured unit, mark that SKU unavailable for Piece conversion and block a stock transaction that requires that conversion. Never silently convert it to zero or guess.
4. Keep Depot batch quantities at their stored precision (numeric with three decimal places) until the canonical unit is confirmed. Do not round stock quantities to whole cartons.
5. Define and enforce one explicit DO quantity precision/minimum rule in the server transaction. The current repository evidence does not establish the business-approved minimum increment.
6. Primary invoice valuation continues to use the approved DP Rate snapshot, not the existing display helper's TP-based Value conversion.

### Remaining conversion and quantity-rule gate

The business owner has since confirmed that Depot batch quantities are in **Cartons**; the canonical-unit question is closed. The remaining checks are:

- Verify every active SKU's `pieces_per_carton` value is present, positive and reconciled before showing Piece equivalents.
- Confirm the business-approved minimum DO increment/precision. Depot batch and reservation arithmetic remains `numeric(18,3)` Cartons until that decision is recorded.
- Confirm the live SKU master data and live Depot opening balances match the repository's documented definitions.

No code currently converts or mutates Depot stock for Primary Demand.

## Confirmed canonical stock unit — Carton (2026-12-26)

The business owner confirmed that Depot batch quantity is stored in **Carton**. This resolves the prior canonical-unit question.

### Binding implementation rules

- `supply_chain_depot_inventory_batches.quantity_on_hand` and `quantity_reserved` are interpreted as Cartons for Primary Demand integration.
- Every Primary reservation, release, approval transition, dispatch quantity and remaining undelivered quantity is stored and transacted in Cartons.
- The Primary DO quantity input is Carton-based. Do not silently accept Piece quantities as the transaction unit.
- The existing Depot batch schema uses `numeric(18,3)`; retain that precision for batch and reservation arithmetic. A separate business decision is still needed before imposing a narrower order-entry increment/minimum.
- Piece display is derived only: `Cartons × authoritative sku_items.pieces_per_carton`. It must never mutate the canonical stock quantity.
- Missing or invalid `pieces_per_carton` prevents a reliable Piece display for that SKU; it does not change the underlying Carton balance.
- Monetary Value display must not be used to derive stock quantity. Primary invoice pricing remains based on server-read DP Rate snapshots.
- Server-side allocation must verify that the Depot batch's SKU is active and correctly mapped, and must exclude expired or otherwise ineligible batches. The current batch schema has no explicit damaged/blocked quantity or quality status; that eligibility model remains an implementation gap.

### Stock figures for the single-page DO screen

For each SKU, show all figures in Cartons:

`Depot Stock` = sum of eligible batch `quantity_on_hand`

`Source Reserved` = sum of eligible batch `quantity_reserved` (reservations owned by existing Supply Chain processes)

`Primary Active Reserved` = sum of active Primary reservation remainders, counting both Unapproved Demand and Approved Undelivered exactly once

`Available Stock` = max(0, Depot Stock - Source Reserved - Primary Active Reserved)

`Unapproved Demand` = active Primary reservations whose order is not yet approved

`Approved Undelivered` = active Primary reservations whose order is approved and not yet dispatched

Approval changes the reservation classification only; it must not create another reservation. Dispatch reduces batch on-hand and the matching Primary reservation remainder in the same atomic transaction. Partial dispatch leaves the undispatched remainder reserved as Approved Undelivered.

**Important display distinction:** the figures above are a target Primary Demand presentation contract. The exact batch allocation, cross-writer serialization and reconciliation are still blocked until every stock writer is identified and made to coordinate. Do not treat this formula as permission to deploy a reservation RPC.
