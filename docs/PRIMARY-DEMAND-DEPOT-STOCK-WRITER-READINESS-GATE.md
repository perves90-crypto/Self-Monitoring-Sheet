# Primary Demand — Depot Stock Writer Readiness Gate

**Status:** blocked pending a single coordinated stock-writer protocol.  
**Scope:** repository inspection only; no database or application behavior changed.

## Confirmed repository facts

1. `src/DepotInventory.tsx` reads `supply_chain_depot_inventory_batches`, active depot rows from `supply_chain_locations`, and active SKUs from `sku_items`. It exposes refresh, search, depot and expiry filters; it does not create receipts, adjust quantities, reserve stock, dispatch stock, or write the ledger.
2. `20261224170000_depot_inventory_foundation.sql` creates batch and append-only ledger tables. It grants authenticated users SELECT only on those two tables. Its comments explicitly reserve stock mutations for future secured receipt/dispatch/reservation RPCs.
3. The ledger trigger rejects UPDATE and DELETE. Any writer must append a new movement row and update the batch balance in the same database transaction.
4. The legacy SKU & Stock path (`sku_stock_documents`, `sku_stock_commit_transfer`) stores DB Point stock snapshots and transfer history. It is not a writer for the Depot batch table and must not be treated as a Depot stock source.
5. The inspected Edge Function directory contains `distribution-setup` but no dedicated factory receipt, depot receipt, stock adjustment, batch reservation, or dispatch function. The Distribution Setup UI invokes `distribution-setup`; that is distributor provisioning, not inventory receipt.
6. Existing Supply Chain demand workflow is a separate subsystem. It must not be repurposed as Primary Order, and the existing Supply Chain modules remain separate from the new Primary Demand / DB Order System.

## Why Primary Demand stock reservation is not ready

A Primary order cannot safely calculate and reserve Available Stock while other stock writers can change the same Depot batches without sharing a lock and reservation protocol. A read-only screen or a client-side quantity check cannot prevent overselling. Primary reservations therefore remain disabled until every actual Depot stock writer participates in the same transaction and locking rules.

## Required writer protocol before enabling Primary reservations

Every factory receipt, depot receipt, adjustment, transfer, reservation, release, and dispatch writer that can affect a Depot batch must:

- resolve and validate the exact Company + Concern tenant and active Depot location;
- validate the actor's active tenant membership and authorized operational role;
- lock affected batch rows in a deterministic order (for example, Depot ID, SKU ID, batch ID) to avoid conflicting concurrent writes;
- validate non-negative stock and reservation invariants using database values, never client snapshots;
- write the batch quantity/reserved quantity and append the immutable ledger movement in one PostgreSQL transaction;
- use an idempotency/event key so retries cannot duplicate movements;
- preserve the canonical Carton quantity at three decimal places;
- apply FIFO/FEFO allocation policy only after the business owner approves the exact rule;
- reject expired batches for dispatch unless an explicit authorized exception policy exists;
- expose no direct client INSERT/UPDATE/DELETE path around the secured RPCs.

## Primary Demand integration contract

Only after the complete writer inventory is verified and all writers use the shared locking protocol may Primary Demand reserve stock. Its authoritative availability calculation must account for:

`physical on-hand - source-system reservations - active Primary reservations`

The reservation and order submission must be atomic or coordinated by one secured server-side transaction. Approval, cancellation, expiry, release and dispatch must each transition reservations exactly once and append auditable events. The order's displayed stock is informational; the server rechecks and reserves against locked current rows at submit time.

Primary Demand must continue to use the SKU Master DP Rate (not TP Rate), and must not use the legacy Supply Chain demand workflow.

## Verification checklist

- [ ] Enumerate every live production writer, trigger, scheduled job and integration that changes Depot batch quantities or reservations.
- [ ] Verify the deployed database functions and grants, not only repository files.
- [ ] Confirm all writers acquire compatible row locks and update batch + ledger atomically.
- [ ] Add disposable-database concurrency tests for receipt vs reservation, dispatch vs reservation, duplicate retry, rollback, and cross-tenant access.
- [ ] Verify FEFO/FIFO, expiry, returns and stock-adjustment policies with the business owner.
- [ ] Only then design and implement Primary reservation RPCs and enable the Primary Demand stock gate.

## Explicit non-actions

This document does not apply migrations, deploy Edge Functions, alter production data, activate reservations, create orders, or change the existing Supply Chain module.
