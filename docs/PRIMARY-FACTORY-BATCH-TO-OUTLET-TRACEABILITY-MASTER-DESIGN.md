# Primary Demand — Factory Batch to Outlet Traceability Master Design

Status: design work started; not an executable migration or implementation approval.
Branch: `feature/primary-batch-traceability-master-design`

## 1. Scope

Define end-to-end identity and movement tracking for each manufactured product batch:

Factory production -> Factory finished-goods stock -> Depot receipt -> Depot batch inventory -> Primary DO batch allocation -> Distributor batch inventory -> Outlet delivery.

The same Batch Number, Production Date and Expiry Date must remain traceable through every movement. Do not replace them with values typed again at later stages.

This is part of the standalone Primary Demand domain. It must not repurpose the existing Supply Chain Demand/Approval/Order Processing/Invoice/Delivery/Collection workflows. Existing Supply Chain Depot inventory remains a candidate physical stock source only after its live schema and writer protocol are reverified.

## 2. Factory production batch identity

A production batch is the source identity for a specific SKU produced by a specific Factory/Concern.

Required fields:
- Company ID and Concern ID, server-derived from the authorized Factory.
- Factory ID / canonical Factory location ID.
- SKU ID and immutable SKU code/name snapshots.
- Batch Number.
- Production Date.
- Expiry Date.
- Produced Quantity in Cartons (with the system's approved precision).
- Created by / created at; correction actor, reason and timestamp where applicable.

Validation:
- Batch Number is mandatory and must be unique within the approved identity scope (at minimum Factory + SKU + Concern; final key to be verified against business practice).
- Production Date is mandatory.
- Expiry Date is mandatory and must be later than Production Date.
- Production quantity must be positive.
- Do not model a production cost/rate field: the user clarified the requirement is Batch Number and Date, not Production Rate.
- Corrections to a confirmed batch must be audited; do not silently overwrite identity or dates.

A production record represents output at the Factory. It does not create Depot stock.

## 3. Factory finished-goods and Depot receiving

Factory batch output and Depot-received quantity are separate facts.

A Depot receipt must reference the original Factory Batch ID and carry:
- Depot ID, receipt document/challan reference and receipt date.
- Batch Number, Production Date and Expiry Date as read-only inherited values.
- Quantity dispatched by Factory, quantity physically received, quantity accepted, rejected/damaged quantity and discrepancy reason.
- Receiving Depot user, verification actor and timestamps.

Only the quantity physically accepted and verified by the Depot increases Depot on-hand stock. No Factory production entry, dispatch document upload, or approval alone increases Depot stock.

A single Factory batch may be received in multiple partial receipts and potentially at multiple authorized Depots, subject to the approved Depot/Concern policy. Each receipt must remain linked to the same source batch.

## 4. Batch-wise Depot inventory

Inventory must be separated by at least:
- Tenant (Company + Concern)
- Depot
- SKU
- Source Factory Batch

For each batch, maintain a ledger of accepted receipts, allocations/reservations, dispatches, returns, adjustments, expiry/quality blocks and releases. A mutable balance may be maintained as a projection, but the append-only movement ledger is the audit source.

Batch eligibility must be evaluated server-side. Expired, damaged, quarantined or otherwise blocked quantities cannot be allocated. Expiry calculations must use the business-approved timezone/date boundary.

The existing candidate table `supply_chain_depot_inventory_batches` already appears in repository design documentation as containing Batch Number, Production Date, Expiry Date and quantity fields. Its exact live columns, ownership, stock writers and update protocol must be reverified before it is reused. Do not create a duplicate Depot stock truth or write to it from the browser.

## 5. Primary DO batch allocation

A Primary order line (SKU + ordered quantity) may be fulfilled from one or more Depot batches. A batch may serve multiple DOs.

Use a separate allocation relation linking:
- Primary Order and Order Line
- Depot and Depot Batch
- SKU
- Allocated, reserved, dispatched and remaining quantities
- Batch Number, Production Date and Expiry Date snapshots
- Allocation method, actor and timestamp

The allocation must preserve the exact batch identity. The order's DP Rate snapshot remains a separate commercial snapshot and is not a production rate.

Do not activate FEFO/FIFO or automatic batch selection until the user-approved picking rule and exception behavior are confirmed. Expired/blocked stock must always fail closed.

Reservation, approval and dispatch must not double-deduct stock. A dispatch consumes the dispatched amount from physical Depot stock and the matching reservation remainder in one transaction.

## 6. Distributor batch inventory

Every Depot-to-Distributor dispatch must create a Distributor receipt/movement referencing the original Depot Batch and the Primary DO/dispatch document.

Distributor stock must be batch-wise. The Distributor cannot change Batch Number, Production Date or Expiry Date. Corrections require a controlled, auditable adjustment.

If Distributor stock is transferred between authorized locations, the transfer must preserve the original batch identity and use paired, atomic out/in movements.

## 7. Outlet delivery traceability

Every Distributor-to-Outlet delivery record must identify:
- Canonical Outlet/Shop ID.
- Distributor and source location.
- SKU.
- Batch ID, Batch Number, Production Date and Expiry Date.
- Quantity delivered (Cartons and any approved unit conversion snapshot).
- Delivery document/reference, delivery date/time and responsible actor.
- Source Distributor batch movement / balance reference.

One Outlet delivery may contain multiple batches of the same SKU. One batch may be delivered to many outlets. Each outlet's history must allow a query such as: "Which batch and expiry date of this SKU did this shop receive, and from which DO/Distributor delivery?"

The Outlet master and its authoritative identity/location source must be audited before schema finalization. Do not invent or trust a client-supplied Outlet ID.

## 8. Traceability, recall and returns

The movement chain must be queryable in both directions:
- Batch -> Factory production -> Depot receipts -> DO allocations -> Distributor dispatch/receipt -> Outlet deliveries.
- Outlet -> delivered SKUs/batches -> originating DO -> Depot -> Factory batch.

A future recall/expiry investigation should be able to identify all affected Depots, Distributors and Outlets from a Batch Number.

Any returned goods must retain their original batch identity. Physical stock is restored only after the applicable receiving and quality verification workflow. Returned, damaged, expired and saleable quantities must remain distinguishable.

## 9. Suggested Primary-owned data objects

Names are logical proposals only; reconcile with existing repository drafts and deployed schema before creating anything:
- `primary_factory_batches`
- `primary_factory_batch_events`
- `primary_depot_batch_receipts`
- `primary_batch_movement_ledger`
- `primary_do_batch_allocations`
- `primary_distributor_batch_balances` (projection only if justified)
- `primary_outlet_deliveries`
- `primary_outlet_delivery_lines`

Do not duplicate a canonical Factory, Depot, Distributor, SKU or Outlet master. Foreign keys must enforce tenant and parent identity consistency. Event/ledger rows must be append-only; corrections use compensating movements.

## 10. Security and transaction invariants

- Tenant, Factory, Depot, Distributor, Outlet, actor, role and operational scope are server-derived and validated.
- No client-supplied Batch ID may be trusted without proving that its SKU, Depot, tenant and source batch all agree.
- All quantity movements use exact numeric precision and idempotency keys.
- Concurrent receipt, reservation, dispatch, transfer and return operations must serialize on the same batch identity/lock protocol.
- Never allow negative physical stock or oversell through concurrent transactions.
- RLS and RPC authorization must enforce the approved Role-to-Unit matrix.
- No migration or production data repair until source schemas, stock writers, RLS, grants, constraints and rollback plans are verified.

## 11. Future requirement — Outlet geolocation order restriction (deferred)

The user wants a later feature that can restrict order placement based on the physical location of the relevant shop/outlet. This is a separate future decision and is NOT part of the current implementation:
- Do not collect GPS or block orders now.
- Later define the canonical Outlet coordinates/geofence, allowed radius, location permission behavior, GPS accuracy/staleness, spoofing controls, offline behavior, exception/override authority and audit trail.
- The rule must distinguish a Distributor placing a Primary DO from a field user recording a shop-level order; do not assume they are the same operation.
- Wait for the user's explicit instruction before designing or implementing the geolocation enforcement.

## 12. Cross-workstream execution plan

Proceed in parallel at the design and isolated code/test level where dependencies permit:
1. Reconcile Model B tenant ownership and legacy mapping evidence.
2. Verify Distributor identity, canonical Location and DB Point linkage.
3. Verify operational role/scope source and the approved Role-to-Unit matrix.
4. Finalize Depot coverage, primary/backup assignment and reservation lifecycle.
5. Finalize Primary Order schema, immutable DP snapshots and order lifecycle.
6. Integrate Factory batch identity, Depot receipt and batch inventory.
7. Integrate DO-to-batch allocation and Distributor batch movements.
8. Integrate Outlet delivery traceability.
9. Implement zero-stock permission domain and concurrency-safe server enforcement.
10. Implement DO-holder cancellation and permission reconciliation.
11. Implement exceptional return application, Finance approval, one ASM/RSM Distributor Code approval, Depot receiving and accepted-quantity stock posting.
12. Implement invoice-linked Return Credit and Distributor Statement reconciliation after finance source rules are approved.
13. Complete RLS, grants, audit, idempotency, concurrency and regression testing.
14. Complete UI integration and end-to-end verification.

Do not guess unresolved owner decisions. The user specifically reserved a referenced "number 10" item for a later answer; keep that dependency open and apply the answer when received rather than inferring its meaning.

## 13. Explicit non-authorization

This document does not authorize:
- Supabase migrations, SQL execution, RLS or grants;
- Production data writes, tenant backfills or permission seeds;
- Edge Function or production deployment;
- Merge to main or release;
- Outlet geolocation enforcement.

Those actions require their own reviewed gates and explicit approval.
