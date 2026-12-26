# Primary SQL Draft Security Review

**Status:** design-only review; no SQL was applied to any Supabase environment.

Reviewed on 2026-12-26:

- `supabase/drafts/primary-demand-order-invoice-foundation.sql`
- `supabase/drafts/primary-financial-account-payment-ledger.sql`
- `supabase/tests/primary-demand-order-invoice-contract-draft.sql`
- `supabase/tests/primary-financial-account-contract-draft.sql`

## Changes made in this review

1. Added a composite unique identity to Primary orders: `(id, company_id, concern_id, distributor_id)`.
2. Invoice-to-order linkage now uses that composite identity, preventing an invoice row from claiming a different company, concern or Distributor from its source order.
3. Added the same composite identity to credit reservations and tied each reservation to the matching Primary order and Distributor.
4. Added `primary_credit_reservation_payments`, a child allocation table that records exactly which verified online payment funds each reservation. It uses composite tenant/Distributor foreign keys to both reservation and payment.
5. Extended the financial contract test draft to include the payment-allocation table and to require reconciliation between child allocations and payment-level reserved/allocated totals.
6. Added immutable UPDATE/DELETE protection for approved credit adjustments as well as the financial ledger. Corrections must be compensating entries.

## Important controls still required in RPCs

DDL alone does not provide the transaction protocol. Before activation, server-only RPCs must:

- Lock the Distributor credit-account row and all selected payment rows in a deterministic order.
- Recalculate authoritative Available Balance from reconciled account values and eligible payment allocations.
- Ensure the sum of active child payment allocations exactly matches each payment's reserved/allocated counters; reject any over-allocation.
- Ensure the aggregate online-payment amount on a credit reservation exactly equals the sum of its child allocation rows.
- Use integer paisa for all monetary calculations and reject even a one-paisa overspend.
- Insert order, order lines, credit reservation, child payment allocations and audit event atomically; rollback everything on any failure.
- Ensure order submitter role/scope, Distributor identity, DB Point, assigned Depot, company and concern agree with live canonical mappings.
- Obtain DP Rate from the server-side SKU Master and snapshot it; ignore all client-supplied prices and totals.
- Derive VAT only from an authorized, effective tax configuration; otherwise VAT is zero. Price inclusive/exclusive treatment must be explicit.
- Enforce approval permissions from the final user-approved workflow, not from client payload or a hard-coded role chain.
- Post an invoice to Primary Sales exactly once and only after invoice approval.

## Deliberately unresolved shared-master mapping

The repository audit verified that the shared Distributor and location masters exist, but did not establish a complete canonical composite tenant key for every Distributor/location relationship. The drafts therefore do not invent foreign keys against unverified shared-master columns. Before executable migrations, inspect the exact live DDL and enforce server-side checks that:

- Distributor belongs to the active company and concern.
- Distributor's linked location is the correct active Distributor location.
- DB Point hierarchy and assigned Depot match the authorized Distributor mapping.
- Operational employee role/scope is valid for the requested action.

The Primary-owned document chain has stronger composite constraints, but shared-master authorization is not yet complete.

## Known DDL limitations

- Order lines, workflow events and invoice lines/events currently reference their Primary parent by UUID. They are default-deny with RLS enabled and no client grants; server RPCs must still enforce the parent tenant and Distributor context. A later DDL revision may add duplicated tenant columns and composite foreign keys after the document model is finalized.
- Child payment allocation totals are not yet enforced by a database trigger. They must be enforced atomically in the future reservation RPC, with tests for concurrent requests.
- The financial account's cached balance fields must always reconcile to append-only ledger entries; no write RPC or reconciliation trigger exists yet.
- The current immutable triggers protect ledger and credit-adjustment rows from UPDATE/DELETE. They do not replace role authorization, approval verification, or append-only event APIs.
- The SQL contract files are test drafts only. They have not been executed against a disposable PostgreSQL database, and they are not evidence of production schema state.

## Explicit non-goals

- No Production migration, schema mutation, stock mutation, payment import, account activation, order RPC, invoice RPC or workflow configuration was performed.
- Existing Supply Chain Demand, Depot Inventory, Daily Sales, IMS, Market Return and DB stock workflows remain untouched.
- No approval chain was assumed or approved by this review.
