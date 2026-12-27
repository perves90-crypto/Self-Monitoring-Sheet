# Primary Demand — Source Depot Stock Writer Compatibility Audit

Date: 2026-12-26  
Branch: feature/ims-reminder-voice-alert  
Status: Repository source audit only. No live database inspection and no production changes.

## Executive finding

The inspected repository does not contain an operational writer for `supply_chain_depot_inventory_batches` or `supply_chain_depot_inventory_ledger`. The Depot Inventory UI reads batch data and derives a display-only available quantity. The Depot foundation migration explicitly reserves mutations for future secured receipt/dispatch/reservation RPCs, but does not create those RPCs. The later Founder read-access migration is explicitly read-only.

Consequently, there is currently no repository-visible Depot batch writer against which a Primary reservation lock protocol can be integrated. This is not proof that the live Supabase project, external services, manual service-role scripts, or uninspected deployments have no writers.

## Evidence reviewed

### 1. Depot inventory foundation

File: `supabase/migrations/20261224170000_depot_inventory_foundation.sql`

- Creates `supply_chain_depot_inventory_batches` with `quantity_on_hand` and `quantity_reserved`, both numeric(18,3), and a check that reserved quantity cannot exceed on-hand.
- Creates `supply_chain_depot_inventory_ledger`.
- Enables RLS and grants authenticated users SELECT only on the batch and ledger tables.
- Revokes direct table privileges from anon and authenticated users.
- Creates no receipt, adjustment, reservation, release, or dispatch mutation RPC.
- Its header and table comments explicitly describe stock mutations as future secured RPC work.

### 2. Depot tenant enforcement

File: `supabase/migrations/20261224211500_phase31b_supply_chain_tenant_enforcement.sql`

- Replaces/strengthens tenant and role helper functions, including Depot read authorization.
- Revokes execution of legacy Supply Chain demand mutation functions pending tenant-aware replacements.
- Does not create a Depot batch stock mutation writer.

### 3. Tenant-bound Supply Chain Demand RPCs

File: `supabase/migrations/20261224223000_phase31c_tenant_bound_demand_rpcs.sql`

- Creates tenant-aware Demand submit/edit/forward/rollback and recipient functions.
- These operate on `supply_chain_demands` and `supply_chain_demand_lines`.
- They are not Depot batch receipt, reservation, release, adjustment, or dispatch functions.
- They must not be reused or repurposed for the separate Primary Demand system.

### 4. Founder Depot access

File: `supabase/migrations/20261225170000_founder_depot_inventory_read_access.sql`

- Header explicitly states read-only access and that stock mutation RPCs remain out of scope.
- Adjusts read authorization only; it does not grant stock mutation rights.

### 5. Frontend Depot Inventory

File: `src/DepotInventory.tsx`

- Selects batch fields including on-hand and source-reserved quantities.
- Calculates displayed availability as `max(0, quantity_on_hand - quantity_reserved)`.
- No batch INSERT/UPDATE/DELETE or stock mutation RPC invocation was found in this component.

### 6. Legacy Supply Chain Demand

Files: `supabase/migrations/0029_supply_chain_demand_workflow.sql` and Phase 31C above.

- Contains Demand workflow functions and row locks on Demand records.
- A Demand row lock is not a Depot batch lock and does not protect physical stock from concurrent writes.
- This workflow remains separate from Primary Demand.

## Compatibility conclusion

A Primary reservation implementation cannot yet claim safe oversell prevention merely by locking Depot batch rows. Every writer capable of changing batch on-hand or source-reserved values must coordinate on the same batch-row lock. Every writer that creates/releases a reservation must also follow the shared locking and accounting contract.

Until a complete writer inventory is verified, keep Primary reservation SQL as draft-only. Do not deploy a reservation RPC, enable dispatch, or treat the current repository audit as confirmation of live operational stock safety.

## Required gates before an operational RPC

1. Inspect the target Supabase database's applied migration history and actual table/function definitions.
2. Inventory all writers, including Edge Functions, service-role jobs, external integrations, admin scripts and operational procedures—not only repository SQL migrations.
3. Identify who owns factory receipt, opening balance, adjustment, damage/expiry blocking, reservation, release and dispatch.
4. Establish one shared batch-row lock protocol and update every writer to participate.
5. Verify tenant identity for batch-to-Depot and SKU relationships; the batch table definition inspected here does not itself carry company/concern tenant columns.
6. Approve batch eligibility and FIFO/FEFO allocation rules.
7. Run multi-session concurrency tests in a disposable database before enabling any operational path.

## Explicitly not done

- No live Supabase queries or migration-history inspection.
- No SQL migration or RPC created/applied.
- No stock, ledger, tenant or production data changed.
- No Primary UI integration or deployment.
- No claim that GitHub Actions or database tests passed.
