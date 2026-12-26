# Primary Demand — Depot Stock Source Audit

Date: 2026-12-26
Branch: `feature/ims-reminder-voice-alert`
Status: Read-only repository audit. No database or production changes.

## Executive finding

The existing SKU & Stock implementation does **not** currently establish an authoritative stock balance by Depot. Its operational stock snapshot is keyed by **DB Code + SKU Code**. A Distributor record may point to an assigned Depot through `assigned_depot_location_id`, but the inspected stock snapshot and ledger do not carry a Depot/location identifier.

Therefore, Primary Demand must not label the existing DB-scoped quantity as "Depot Stock" or assume it is the Depot's physical stock. A separate, verified Depot inventory source (or an explicitly approved mapping/reconciliation design) is required before Primary Demand can calculate Depot Stock or Available Stock.

## Evidence inspected

### 1. SKU & Stock UI and state

File: `src/SKUStock.tsx`

- DB stock rows are represented with `dbCode`, `skuCode`, `openingQty`, `liftingQty`, optional transfer quantities, optional sales-out quantities, and a computed `quantity`.
- The UI loads a central snapshot and stores DB stock rows in the `sms-db-sku-stock-v1` document.
- Stock imports identify rows by DB Code and SKU Code.
- No Depot ID/location field appears in the DB stock row shape shown by this module.

### 2. Central stock persistence

File: `src/domain/centralSkuStock.ts`

- DB stock snapshots are saved through `sku_stock_save_db_stock(p_rows)`.
- Snapshot rows are grouped and persisted by DB Code.
- Central documents use `document_type='db_stock'`, with `document_key` and `scope_db_code` both set to the DB Code.
- The loader reconstructs the DB stock array from these DB-scoped documents.
- This is a DB-scoped stock document model, not a Depot-scoped inventory model.

### 3. Database schema and access scope

Migration: `supabase/migrations/0023_central_sku_stock_backend.sql`

- `sku_stock_documents` stores a JSON payload and a `scope_db_code`.
- DB stock access is checked through DB Point organization scope and DB Code.
- The document schema does not include a Depot/location foreign key or Depot-scoped stock identity.

Migration: `supabase/migrations/0026_atomic_db_stock_snapshot_save.sql`

- The save RPC validates DB Code and SKU Code for every row.
- It writes one snapshot per DB Code.
- The function permits negative balances intentionally.
- It does not validate or store a Depot ID.

### 4. Stock movement ledger

Migration: `supabase/migrations/0027_central_stock_transaction_ledger.sql`

- `sku_stock_ledger` is keyed by DB Code and SKU Code.
- It captures changes made to `sku_stock_documents` where `document_type='db_stock'`.
- It records delta, previous balance and new balance as an audit trail.
- Its own migration comment says the ledger records stock snapshot changes; it is not an order reservation system.
- No Depot ID, Primary order ID, reservation state, or Primary Demand lifecycle is present.
- It must not be repurposed as the Primary Demand reservation ledger.

### 5. Existing DB stock reconciliation

File: `src/domain/dbStockReconciliation.ts`

The current DB stock calculation is:

`Opening + Lifting + Transfer In - Transfer Out - Approved IMS Sales Out`

- Only IMS entries with status `Approved` contribute to sales-out.
- Missing opening/lifting rows may still produce negative DB stock rows.
- This formula is for DB stock reconciliation, not Depot physical inventory.

### 6. Distributor-to-Depot mapping

Migration: `supabase/migrations/0031_distributor_auto_code_common_password.sql`

- Distributor provisioning stores `assigned_depot_location_id` on `supply_chain_distributors`.
- The referenced `supply_chain_locations` row must be an active `location_type='depot'`.
- This proves that a Distributor can be assigned to a Depot.
- It does **not** prove that existing SKU & Stock quantities are stored by that Depot or that a Depot-level stock balance can be derived from DB stock.

## Safe implementation boundary

1. Keep the existing SKU Master as the read-only source for SKU identity and DP Rate, subject to tenant and active-SKU validation.
2. Resolve the Distributor's assigned Depot using the server-validated `assigned_depot_location_id`; do not accept an arbitrary client Depot ID.
3. Do not use DB-scoped stock as Depot Stock.
4. Do not use `sku_stock_ledger` as a Primary reservation ledger.
5. Do not alter existing Supply Chain Demand, SKU & Stock, IMS, or transfer workflows to make them fit Primary Demand.
6. Before implementing Primary stock availability, identify and approve the actual Depot inventory source and its semantics.

## Unresolved questions / required evidence

- Is there a separate Depot inventory table, document, ERP feed, or stock-on-hand integration not represented in the inspected SKU & Stock module?
- What is the authoritative Depot stock quantity per Depot + SKU, including stock adjustments and physical counts?
- Are stock quantities measured in cartons, pieces, or another base unit, and what conversion/precision rules apply?
- What event reduces physical Depot stock: dispatch from Depot, confirmed delivery to Distributor, or another checkpoint?
- How are existing reservations, pending dispatches, damaged/expired stock, and returns represented?
- Which Depot-to-Distributor assignment changes are effective-dated, and how should existing open orders retain their original Depot?

## Conclusion

**Depot Stock source is not yet verified.** Primary Demand stock implementation must remain blocked at the data-source/RPC layer until the authoritative Depot inventory source and quantity semantics are identified. The UI specification may continue to show the required stock columns, but it must not display fabricated or DB-derived Depot figures.

## Follow-up build finding

During the same read-only review, GitHub Actions exposed malformed escaped template-literal delimiters in:

- `src/domain/primaryCollectionPosting.ts`
- `src/domain/primaryStatementReconciliation.ts`

The literal escape characters before template delimiters and interpolation markers were removed in follow-up commits so TypeScript can parse these helpers. A new Web Build run is required against the branch head after both fixes; the earlier failed run predates the second fix and is not evidence of the final result.
