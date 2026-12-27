# Primary Demand — Live Schema Preflight and Next Gates

Date: 2026-12-27  
Environment: Supabase project `ezfgtfkdjcfhkblnmsxl`  
Execution: read-only queries and advisor inspection only.

## 1. Confirmed live state

Applied migration inventory returned 38 entries, latest applied version `20261225102500` (`founder_depot_inventory_read_access`). This is the Supabase migration history, not a claim that every repository migration file is applied.

| Object | Live state |
|---|---|
| `primary_orders` | Absent |
| `primary_order_lines` | Absent |
| `primary_order_idempotency` | Absent |
| `supply_chain_distributors` | Absent |
| `supply_chain_locations` | Present, 12 columns, 0 rows |
| `supply_chain_role_assignments` | Present, 11 columns, 0 rows |
| `supply_chain_depot_inventory_batches` | Present, 14 columns, 0 rows |
| `supply_chain_depot_inventory_ledger` | Present, 17 columns, 0 rows |
| `org_units` | Present, 10 columns; no Company/Concern ownership columns |
| `sku_items.dp_rate` | `numeric(18,2)` |
| `user_concern_memberships` | 502 active rows |
| `companies` / `concerns` | 1 / 1 rows |

The live location schema has `company_id` and `concern_id` as non-null fields, plus `location_type`, `location_code`, `location_name`, optional `org_unit_id`, optional `parent_location_id`, active flag and metadata. The role-assignment table has tenant pair, role key, optional org-unit/location links, primary flag and active flag. Both tables are empty.

The batch table stores `depot_location_id`, `sku_id`, `batch_number`, `production_date`, `expiry_date`, `quantity_on_hand numeric(18,3)` and `quantity_reserved numeric(18,3)`. The live stock and ledger are empty. This confirms batch/date columns exist in the current Depot batch source, but does not prove a Factory production-origin record or a complete stock-writer protocol exists.

## 2. Employee submit-scope preflight

Current active operational assignment counts:

| Role | Active users |
|---|---:|
| SO | 418 |
| ASM | 59 |
| RSM | 15 |
| Zone Manager | 1 |
| Division Manager | 1 |
| National Admin | 1 |
| Admin | 6 |
| System Admin | 1 |
| MIS | 1 |

A separate read-only hierarchy check confirmed 418 active SO assignments and 418 distinct parent DB Points, with every SO unit parent typed `db_point`. The application domain helper for SO single-DB scope therefore reflects the observed live structure. This does not provision Distributor accounts or authorize a live assignment constraint.

## 3. Security advisor snapshot

The Supabase Security Advisor reported:
- 5 tables with RLS enabled and no policies (INFO).
- 1 SECURITY DEFINER function executable by `anon` (WARN).
- 52 SECURITY DEFINER functions executable by `authenticated` (WARN).

These are project-wide findings, not necessarily all defects. Each function must be checked against its intended caller, explicit grants, function body, `search_path`, owner and RLS threat model. Do not bulk-revoke access or change unrelated functions as part of Primary work.

## 4. Primary implementation blockers

1. **Canonical Distributor identity is not live.** The expected `supply_chain_distributors` table is absent. Do not invent a second master or treat DB Point as Distributor without explicit business approval.
2. **No operational Location/Depot mapping rows exist.** Do not enable Distributor submission or derive a Depot from empty records.
3. **Tenant ownership of the legacy org hierarchy is not live.** `org_units` has no `company_id`/`concern_id`; do not infer or backfill ownership from names, codes, region or current membership.
4. **Depot stock is empty.** Existing batch/date columns do not provide available stock or prove Factory-to-Depot receipt integration.
5. **Stock writer coordination remains unproven.** No Primary reservation or dispatch RPC may be enabled until all physical stock writers use one verified lock protocol.
6. **Financial source and workflow decisions remain gated.** No Primary submit/credit reservation until authoritative financial ledger/payment sources, approval chain and applicable VAT treatment are verified.

## 5. Current safe implementation boundary

Allowed to continue:
- Pure TypeScript domain contracts and tests.
- Sanitized disposable Postgres fixtures and static SQL review.
- Additive design documentation under `docs/` and non-executable SQL under `supabase/drafts/`.

Not performed by this preflight:
- No migration, SQL write, backfill, permission grant, RLS policy change, RPC deployment, stock posting or account mutation.
- No GPS collection/geofence or Outlet order restriction.
- No Supply Chain workflow modification.

## 6. Next executable order

1. Close canonical Distributor identity and tenant provisioning contract.
2. Verify operational role aliases and employee scope resolver against live data.
3. Close SKU DP and VAT source semantics.
4. Close authoritative financial account/payment ledger.
5. Close stock-writer lock protocol and Factory batch source linkage.
6. Only then finalize and test the Primary Order schema/RPC in a disposable database.
7. After disposable tests and advisor review, request explicit production migration/release approval.
