# Primary Depot Reservation — Batch Identity Integrity Review

Date: 2026-12-26  
Status: Draft schema hardening only; not applied to a database.

## Finding

The initial Primary reservation draft linked `depot_batch_id` to the Depot batch primary key, while separately storing `depot_location_id` and `sku_id`. A simple FK on batch ID alone does not prove that the selected batch belongs to the same Depot and SKU recorded on the reservation. A privileged RPC bug could otherwise create a structurally valid row with a mismatched Depot or SKU unless every code path repeats the validation perfectly.

## Draft correction

Updated `supabase/drafts/primary-depot-stock-reservations.sql` to:

1. Add a unique composite identity on the source batch table: `(id, depot_location_id, sku_id)`.
2. Replace the simple batch-ID FK with a composite FK from the reservation's `(depot_batch_id, depot_location_id, sku_id)` to that source batch identity.
3. Retain the separate tenant-bound Depot FK `(company_id, concern_id, depot_location_id)` to `supply_chain_locations(company_id, concern_id, id)`.

Together, these constraints enforce that the referenced batch ID, Depot ID and SKU ID agree, and that the Depot belongs to the reservation's Company + Concern pair—provided the referenced tenant composite key exists in the deployed schema.

## Remaining server-side checks

Foreign keys do not establish that the Distributor is authorized for that Depot, that the Depot/Distributor/SKU is active, that a batch is unexpired or quality-eligible, or that the actor has permission. Those remain mandatory server-side checks inside a future reviewed transaction.

## Prerequisites and limits

- The source batch table and tenant-bound location unique key must exist exactly as expected in the target database.
- The source batch composite unique constraint must be applied before the Primary reservation composite FK can be created.
- Existing data must be checked for duplicates/inconsistency before applying constraints.
- This is a non-executable draft update, not a migration. No live schema or data changed.
- Do not enable an operational reservation RPC until all stock writers share the batch-row locking protocol.
