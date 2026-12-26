# Primary Demand / DB Order System

## Architecture boundary
This is a new, standalone module under the Primary menu. It is not the existing Supply Chain Management demand workflow and must not reuse, rename, redirect to, or mutate `supply_chain_demands`, `supply_chain_demand_lines`, their approval RPCs, role assignments, or Supply Chain navigation.

Existing Supply Chain Management and all other Demand-sector modules remain unchanged.

Shared read-only masters may be reused: Distributor/DB master, organization hierarchy, SKU master and approved product pricing. Primary Demand owns its own order headers, order lines, credit reservations, invoice workflow, delivery records, collection records, financial ledger and audit events.

## Authorized submitters
- RSM
- ASM
- SO
- DB / Distributor

Every submitter is restricted to their currently assigned organization scope. DB/Distributor accounts may submit only for their linked DB point. RSM/ASM/SO must select only a DB point inside their assigned scope. The server resolves actor identity and scope; it never trusts a client-supplied actor role or DB ownership.

## Primary order workflow
1. Create a draft Primary Order with one or more active SKU lines.
2. On submit, validate tenant, active DB, SKU, quantity, price, idempotency key and current credit capacity in one database transaction.
3. Reserve the financial capacity atomically so simultaneous orders cannot overspend.
4. Route to the configured Primary approval chain. Approval roles and exact routing must be mapped to existing authorized role/scope controls before database implementation; do not assume Supply Chain roles.
5. Approved orders may be invoiced. Invoice approval is a separate mandatory gate.
6. Only an approved invoice posts to Primary Sales.
7. Delivery and collection are separate records and must never post a second sale.
8. Primary Statement is derived from posted invoice debit, cleared collection credit, approved adjustments and opening balance.

## Credit control (paisa precision)
All values are stored/calculated in integer paisa or PostgreSQL NUMERIC(18,2); no JavaScript floating-point comparison is authoritative.

### Distributor has an assigned Credit Limit
- Calculate remaining formal credit as max(Credit Limit - used Credit, 0).
- Cap ledger Unused Credit Balance at that remaining formal limit.
- Available amount = posted Advance Balance + allowed Unused Credit Balance.
- Online payment must be posted into Advance Balance before being available here; do not count it again as a separate amount.

### Distributor has no assigned Credit Limit
- Available amount = verified, cleared, unallocated Online Payment + posted Advance Balance + Unused Credit Balance.
- A payment already represented in Advance Balance must not be counted again as unallocated Online Payment.
- Pending, failed, reversed or unverified payments are unavailable.

### Hard enforcement
- Requested order amount must be less than or equal to available amount.
- Any excess, including exactly ৳0.01, is rejected.
- Enforcement must occur inside a single server-side database transaction with row-level locks/atomic reservations, not only in React.
- Concurrent submissions must not spend the same advance/payment/credit twice.
- Admin/Finance approval cannot bypass this hard financial cap.
- A submitted order's reservation is released only through a permitted audited cancellation/rejection/expiry path.

## Conditional VAT calculation

- The SKU Master DP Rate remains the base price snapshot for each order/invoice line.
- VAT is optional by applicability: when no authorized applicable VAT rule applies, VAT is recorded as zero and the payable amount remains the DP-based line amount.
- When a VAT rule applies, the invoice must snapshot its applicability, rate, and DP price treatment (`inclusive` or `exclusive`) and show VAT separately.
- Exclusive treatment calculates VAT on the DP-based taxable amount and adds it to the line total. Inclusive treatment extracts VAT from the DP-based amount without adding it again.
- Amounts use integer paisa and round half-up to the nearest paisa. The helper in `src/domain/primaryVat.ts` is a frontend/domain calculation aid only; the eventual database RPC must independently recalculate using the same rule and must not trust client-supplied VAT.
- No VAT rate, tax classification, effective date, or DP inclusive/exclusive treatment is assumed. Those must come from an authorized tax configuration before live invoicing.

## Primary Sales
- Draft, submitted, pending, returned or rejected invoices do not count as Primary Sales.
- Only an invoice in `approved` status posts to the Primary Sales register.
- Approval and sales posting must be atomic and idempotent; a repeated approval request cannot duplicate sales.

## Primary Statement
Statement is read-only and generated from the Primary financial ledger:
- Opening balance
- Approved invoice debit
- Cleared collection credit
- Approved credit/debit adjustments
- Closing balance = opening + debit - credit

No manual statement transaction is allowed. Financial corrections use separately approved and audited ledger adjustments.

## Required independent data model (design target)
- primary_orders
- primary_order_lines
- primary_order_events (append-only)
- primary_credit_accounts
- primary_credit_reservations
- primary_online_payments (verified/cleared state)
- primary_invoices
- primary_invoice_lines
- primary_invoice_events
- primary_deliveries
- primary_collections
- primary_ledger_entries (append-only)
- primary_credit_adjustments (approved only)

These are design targets, not deployed database objects. Confirm existing financial/tenant schema and exact approval authority before writing production migrations.

## Security and audit
- RLS and server-side RPC validation for every write.
- Tenant/company/concern and organization-scope checks.
- Unique order/invoice numbers and idempotency keys.
- Immutable financial posting history; no hard deletion of posted records.
- Audit actor, role, timestamp, reason and before/after data.
- No production migration, Edge Function deployment, data mutation or release without explicit approval.

## Explicit non-goals
- Do not alter Supply Chain Management or its existing Demand workflow.
- Do not alter current Daily Sales / IMS / Target & Achievement approval flows.
- Do not implement Market Return as part of this work.
- Do not create a new Finance/Accounts role unless separately approved.
