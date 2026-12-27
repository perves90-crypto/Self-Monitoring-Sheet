# Primary Demand — Depot Stock Source Audit

Date: 2026-12-26
Branch: `feature/ims-reminder-voice-alert`
Status: Read-only repository audit. No database migration was applied and no production data was changed.

## Corrected executive finding

The repository **does contain a separate batch-wise Depot Inventory foundation**:

- Table: `supply_chain_depot_inventory_batches`
- Movement ledger: `supply_chain_depot_inventory_ledger`
- UI: `src/DepotInventory.tsx`

This is a stronger candidate for Depot Stock than the DB Point stock snapshots. However, it is currently a **read-only foundation** in the inspected code: the UI performs SELECT queries only, the migration grants authenticated SELECT but revokes direct writes, and its comments reserve mutations for future secured receipt/dispatch/reservation RPCs. The repository migration's presence does not prove that it has been applied in the live Supabase database or that its batch balances have been populated and reconciled.

Therefore, treat it as the candidate source of Depot physical stock, **not yet a verified live/operational source**. Primary Demand must not create orders against unverified or empty/unreconciled batch balances.

## Evidence inspected

### 1. Depot Inventory UI

File: `src/DepotInventory.tsx`

The module reads:

- `supply_chain_depot_inventory_batches`
- `supply_chain_locations` filtered to active Depot locations
- active `sku_items`

Batch fields include Depot Location ID, SKU ID, batch number, production/expiry dates, quantity on hand, quantity reserved and source reference.

The UI calculates a displayed batch available quantity as:

`max(0, quantity_on_hand - quantity_reserved)`

It also displays expiry state. The current UI is read-only and its footer states that quantity changes are reserved for secured server-side receipt/dispatch transactions.

**Important gap:** the UI's displayed Available value does not itself exclude expired batches. Primary Demand must never allocate expired batches, even if their arithmetic available quantity is positive.

### 2. Depot inventory foundation migration

Migration: `supabase/migrations/20261224170000_depot_inventory_foundation.sql`

It defines:

- `supply_chain_depot_inventory_batches`, keyed by Depot + SKU + batch number.
- `supply_chain_depot_inventory_ledger`, an append-only stock movement audit.
- Batch quantities as `numeric(18,3)`.
- `quantity_reserved <= quantity_on_hand`.
- Movement types including factory receipt, demand reservation, reservation release, demand dispatch, stock adjustment and opening balance.
- Read-only RLS access through `supply_chain_can_view_depot_inventory`.
- Direct authenticated writes are revoked.
- Ledger UPDATE/DELETE is blocked by an immutable trigger.

The migration comments explicitly state that stock mutations will be added through later secured receipt, dispatch and reservation RPCs.

### 3. Later Depot read-access migration

Migration: `supabase/migrations/20261225170000_founder_depot_inventory_read_access.sql`

This tightens read access to active Company + Concern membership and matching Depot/management assignment (or verified Founder access within active membership). It remains read-only and does not add stock mutation RPCs.

### 4. Existing DB Point stock is a different stock model

Files/migrations:

- `src/SKUStock.tsx`
- `src/domain/centralSkuStock.ts`
- `supabase/migrations/0023_central_sku_stock_backend.sql`
- `supabase/migrations/0026_atomic_db_stock_snapshot_save.sql`
- `supabase/migrations/0027_central_stock_transaction_ledger.sql`

That model is DB Code + SKU Code scoped. It is not Depot stock and must not be substituted for the Depot batch source.

### 5. Existing Supply Chain Demand is separate

Migration: `supabase/migrations/0029_supply_chain_demand_workflow.sql`

It owns an existing Demand workflow and its own approval/delivery lifecycle. Primary Demand must not call its demand submit/forward/rollback RPCs, reuse its demand records, or change its approval workflow.

### 6. Distributor-to-Depot assignment

Migration: `supabase/migrations/0031_distributor_auto_code_common_password.sql`

Distributor records include `assigned_depot_location_id`, linked to a Depot location. Primary server logic must resolve this assignment from the authenticated Distributor record or authorized employee context; it must not trust a Depot ID supplied by the browser. Snapshot the validated Depot identity on the Primary order.

## Primary Demand integration boundary

1. Candidate physical stock source: read the active, reconciled batch rows from `supply_chain_depot_inventory_batches`.
2. Continue to keep Primary order, approval, invoice, dispatch and reservation documents in their own Primary tables and workflow.
3. Do not create or modify `supply_chain_demands`, its lines, events, approval RPCs or delivery workflow.
4. Do not use DB Point stock snapshots or `sku_stock_ledger` as Depot stock.
5. Do not write directly from Primary UI to Supply Chain inventory tables.
6. Any future Primary stock RPC must be server-authorized, tenant-scoped, atomic and batch-aware.
7. Exclude expired batches from allocatable quantity. Define FIFO/FEFO allocation and partial dispatch rules before implementing.
8. Preserve existing Supply Chain reservations when calculating Primary availability. Primary reservations must not overwrite or erase reservations owned by other workflows.
9. Ensure every stock-changing workflow serializes against the same batch rows/locking protocol; otherwise separate reservation systems could oversell the same physical stock.
10. No Primary stock migration or RPC should be applied until the live migration state, batch population and existing reservation writers are audited.

## Unresolved verification

- Has `20261224170000_depot_inventory_foundation.sql` and the later read-access migration been applied to the target Supabase project?
- Are opening stock and receipts populated with auditable source references and reconciled to physical counts?
- Which existing server-side RPCs (if any, added after the inspected migrations) write batch quantities or reservations?
- Do all stock writers lock the same Depot + SKU + batch rows before changing quantities?
- Are batch quantities expressed in cartons, pieces or a base unit, and what are the conversion rules from SKU Master?
- Confirm FEFO/FIFO policy, expired/near-expiry restrictions, damaged/blocked stock handling, and partial dispatch semantics.
- Confirm how Primary reservations coexist with existing Supply Chain reservation totals without double-counting.

## Conclusion

A Depot-specific batch stock source exists in the repository, but its live deployment, opening balances, receipt history and stock-writing transaction layer are not verified. It is the candidate Depot Stock source for Primary Demand, subject to those checks. Until then, Primary stock availability and reservations must remain fail-closed. No Production migration or data change was made.

## 7. Stock-writer coordination follow-up (2026-12-26)

A focused source inspection was also performed on:

- `supabase/migrations/0029_supply_chain_demand_workflow.sql`
- `supabase/migrations/20261224170000_depot_inventory_foundation.sql`
- `supabase/migrations/20261225170000_founder_depot_inventory_read_access.sql`
- `src/DepotInventory.tsx`

Findings:

1. The existing Supply Chain Demand migration defines its own demand submit, edit, forward and rollback workflow. A full-text check of that migration found **zero references** to `supply_chain_depot_inventory_batches` and `supply_chain_depot_inventory_ledger`, and no INSERT/UPDATE/DELETE statements against a stock, inventory or batch table. Therefore that inspected Demand workflow does not currently provide the Depot batch reservation/dispatch writer.
2. The Depot foundation migration creates the batch and append-only ledger tables, enables RLS, grants authenticated users SELECT only, and explicitly reserves stock mutations for future secured RPCs. It does not define a receipt, reservation, release, adjustment or dispatch RPC.
3. The later Founder read-access migration only replaces the Depot read-authorization function. It does not add a stock writer.
4. The inspected Depot Inventory UI is also read-only. Its current display computes `max(0, quantity_on_hand - quantity_reserved)`; it does not itself exclude expired batches from that displayed available number. Primary allocation must apply stricter eligibility rules server-side.
5. Distributor provisioning in migration `0031_distributor_auto_code_common_password.sql` stores `assigned_depot_location_id` on the Distributor record. This supports server-side Depot resolution, but does not prove the mapping is active, tenant-consistent or reconciled in the live database.

### Updated safety conclusion

No Depot stock mutation RPC or shared batch-row locking protocol was found in the specific migrations and UI files inspected above. This is **not proof that no such writer exists anywhere in the repository or live Supabase project**; a complete migration inventory and live database migration/RPC inventory have not been established.

Consequently, do not create or enable Primary reservations yet. In particular, do not assume that locking batch rows in a future Primary RPC is sufficient: any other stock writer must participate in the same serialization protocol. The current Primary design remains a non-applied proposal.

## 8. Broader migration-directory follow-up (2026-12-26)

The branch migration directory was enumerated: **96 SQL migration files** are present. A filename-focused pass identified the Depot/stock/Supply Chain candidates, and the following additional Supply Chain/AI migrations were inspected for Depot batch mutations:

- `20261224211500_phase31b_supply_chain_tenant_enforcement.sql`
- `20261224235900_phase31d_supply_chain_frontend_support.sql`
- `20261225030000_ai_stock_demand_analysts.sql`
- `20261225040000_ai_scheduler_stock_demand_hook.sql`
- `20261225050000_phase33_secure_supply_chain_master_import.sql`
- `20261225150000_founder_supply_chain_workflow_access.sql`

Findings from these additional files:

1. The tenant-enforcement migration references Depot batch and ledger tables for row-count/authorization setup and defines `supply_chain_can_view_depot_inventory`; it does not define a batch quantity writer.
2. The AI stock/demand analyst reads DB stock snapshots and demand/handoff data. Its own guardrail text explicitly says Depot stock, dispatch and receipt confirmations are not source modules there; it does not write Depot batch quantities.
3. The AI scheduler checks source readiness and does not add Depot stock mutation logic.
4. The inspected frontend support, secure master import and Founder workflow access migrations did not contain Depot batch/ledger mutation statements.

This expands the repository evidence but is not a proof about live Supabase state, Edge Functions outside the inspected paths, external integrations, or future migrations. GitHub code-search responses for the exact Depot table names were marked incomplete, so they are not treated as exhaustive search evidence.

### Current stock-writer conclusion

Across the Depot foundation/read-access migrations, the existing Supply Chain Demand migration, the six additional Supply Chain/AI migrations above, and the Depot Inventory UI inspected so far, **no operational Depot batch receipt/reservation/release/adjustment/dispatch writer has been identified**. This supports the prior finding that the Depot batch layer is currently a read-only foundation in the inspected repository paths. It does not establish the live database's migration state or exclude an out-of-repository writer.

### Gate before the next SQL draft

Do not author an executable stock-reservation migration yet. First establish the complete writer boundary and live deployment state. Any future RPC draft must clearly remain non-applied and must not mutate existing Supply Chain tables until the shared locking protocol and cross-workflow ownership are approved.
