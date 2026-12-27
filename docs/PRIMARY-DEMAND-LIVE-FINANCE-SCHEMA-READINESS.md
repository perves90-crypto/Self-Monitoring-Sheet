# Primary Demand — Live Finance Schema Readiness Evidence

## Review metadata
- Reviewed: 2026-12-27
- Environment: existing Supabase project `self-monitoring-sheet` (read-only inspection)
- Method: Supabase table catalog and `information_schema.columns` queries only.
- No rows containing personal or financial transaction data were queried.
- No schema, records, policies, functions, migrations, or Edge Functions were changed.

## Findings

### 1. No Primary financial/order persistence model exists yet
The live public schema inspection did not find the Primary-specific objects required by the approved submission design:
- Primary order header / lines
- Primary order idempotency store
- Primary Distributor financial account
- Primary payment verification / payment allocation / payment claim
- Primary financial ledger or balance reservation

Earlier focused preflight also confirmed the absence of `primary_orders`, `primary_order_lines`, `primary_order_idempotency`, `primary_financial_accounts`, `primary_financial_payments`, and `supply_chain_distributors`, and no Primary submit RPC was found.

### 2. A legacy Supply Chain demand payment form exists, but is not the Primary finance ledger
The live schema contains `supply_chain_demands` with fields including:
- `bank_name`
- `bank_branch`
- `deposit_date`
- `deposit_amount`
- `deposit_reference`
- `deposit_proof_path`
- `finance_verified_by`
- `finance_verified_at`

The same legacy table has Supply Chain workflow status and distributor-location linkage. It does not establish a reusable Primary payment-verification ledger, Distributor Advance Balance, Unused Credit Balance, formal Credit Limit, or atomic payment-to-Primary-order claim mechanism.

**Boundary:** Existing Supply Chain and its demand workflow are separate from the new Primary Demand / DB Order System. Do not repurpose this table or its RPCs as Primary order/payment infrastructure.

### 3. SKU Master contains DP and TP rates
The live `sku_items` table includes `dp_rate` and `tp_rate`. Primary pricing must use the authoritative `dp_rate` read server-side and snapshot it during order submission. No client-supplied price is trusted.

### 4. Tenant and operational scope are not yet joined for Primary Distributor finance
The live organization hierarchy table `org_units` contains the operational hierarchy but no Company/Concern ownership columns. `user_scope_assignments` links a user and operational role to an Org Unit but has no Company/Concern pair. The separate Company/Concern membership table exists, but membership alone does not prove Distributor account ownership or Primary submit permission.

Model B remains the approved target. The owner-approved Org Unit → Company/Concern mapping and durable Distributor ownership/scope links remain prerequisites. Do not infer tenant ownership from unit names, codes, geography, Depot, or user membership.

### 5. Depot inventory exists as a read model, not an operational stock writer
The live Depot inventory batch and ledger tables exist, but their current record counts are zero. Earlier source review found the Depot Inventory UI is read-only and no secured receipt/reservation/dispatch writer was identified. Primary stock reservation must remain disabled until all writers share one row-lock and append-only ledger protocol.

## Consequence

A live Primary Submit backend cannot be safely implemented against the current schema without first establishing the missing authoritative finance, payment, Distributor, and tenant ownership records. The correct next implementation is not to reuse legacy Supply Chain demand data or invent client-side balance values.

## Prerequisite sequence

1. Approve the authoritative bank/payment verification source and finance posting workflow.
2. Define the canonical Distributor account and its Company/Concern + DB Point ownership.
3. Define Advance Balance, Unused Credit Balance, formal Credit Limit and Remaining Limit authoritative sources.
4. Define payment posting, allocation, reversal/refund, and duplicate-claim lifecycle.
5. Complete Model B Org Unit tenant mapping with documented business-owner evidence.
6. Build reviewed Primary-specific tables and secured transactional RPCs only after the above sources and policies are established.
7. Test concurrent account reservations, duplicate payment claims, idempotent retry, rollback, cross-tenant denial, and security grants before Production enablement.

## Safety
This document records a read-only schema gap. It is not a migration or approval to change Production. No Production schema or data was changed.
