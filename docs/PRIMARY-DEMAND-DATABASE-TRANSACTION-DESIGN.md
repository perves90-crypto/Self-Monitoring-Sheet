# Primary Demand / DB Order System — Database & Transaction Design

Design date: 2026-12-26
Branch: `feature/ims-reminder-voice-alert`
Status: design specification only; no migration applied and no production data changed.

## 1. Isolation boundary

This is a new standalone Primary Demand / DB Order System under the Primary menu. It must not reuse, rename, extend, or repurpose the existing Supply Chain Demand workflow.

Do not write to or alter:
- `supply_chain_demands`, `supply_chain_demand_lines`, `supply_chain_demand_events`
- Supply Chain workflow RPCs or `supply_chain_role_assignments`
- Existing Daily Sales, IMS, Order Entry, Target, Stock, or Market Return workflows.

Permitted shared read-only masters:
- `supply_chain_distributors` and its linked `supply_chain_locations`
- `org_units` and active `user_scope_assignments`
- `companies`, `concerns`, active `user_concern_memberships`
- active `sku_items`, especially `dp_rate`

## 2. Tenant and actor authorization

Every Primary-owned record carries immutable `company_id` and `concern_id`. Add composite foreign keys to `concerns(id, company_id)` and tenant-bound distributor/location keys where supported.

At every server mutation:
1. Require `auth.uid()`; never accept actor identity as a trusted client parameter.
2. Resolve the selected active Distributor and linked Location from the shared master.
3. Verify Distributor, Location and DB Point hierarchy agree; do not trust client-supplied DB Point, Company or Concern.
4. Resolve Company/Concern from the linked location and require active Company, active Concern and active `user_concern_memberships` for the authenticated employee.
5. For RSM/ASM/SO, resolve active operational role and scope from `user_scope_assignments`; require the selected DB Point to be within that scope. Normalize only documented role aliases.
6. For a Distributor actor, require the active distributor account's `user_id` to equal `auth.uid()`, its linked DB Point to match the selected distributor, and the active distributor scope assignment to agree.
7. Do not infer approval authority from membership `role_key`; those values are tenant membership labels, not operational job roles.
8. Do not implement an approval chain until the user approves its stages and permission mapping.

## 3. Proposed isolated Primary tables

All tables below are new Primary-owned tables. Names are design proposals and require migration review.

### Orders
- `primary_orders`: tenant, distributor, order number, idempotency key, submitter, submitter role snapshot, DB Point snapshot, status, requested/approved totals, timestamps.
- `primary_order_lines`: order, SKU, SKU code/name snapshot, quantity, DP rate snapshot, base line amount, VAT rule snapshot if applicable, VAT amount, total.
- `primary_order_events`: append-only event history with actor, action, prior/new status, reason, and timestamp.

Unique key: (company_id, concern_id, submitted_by, idempotency_key). Replays return the same order only when the request fingerprint matches; a mismatched replay is rejected.

### Financial account and reservation
- `primary_credit_accounts`: one account per tenant + Distributor; configured credit limit (nullable), advance balance, unused credit balance, used credit, status, version.
- `primary_online_payments`: payment evidence and verification lifecycle; amount, verified amount, allocation state, payment reference, verifier and timestamps. Only verified, unallocated funds count when the Distributor has no Credit Limit.
- `primary_credit_reservations`: order-bound reserved amount, source split, status (reserved/consumed/released), idempotency guard and timestamps.
- `primary_credit_adjustments`: controlled, approved account adjustments with reason and actor. No direct balance editing.

The exact accounting source and meaning of Advance Balance, Unused Credit Balance and Used Credit must be finalized before enabling live account writes.

### Invoice, delivery, collection and statement
- `primary_invoices` and `primary_invoice_lines`: immutable DP/VAT/quantity/amount snapshots; invoice approval state and posting key.
- `primary_invoice_events`: append-only invoice audit history.
- `primary_deliveries`: dispatch/delivery references and quantities; delivery does not create a second Sales posting.
- `primary_collections`: received amount, payment channel/reference, verification and posting state.
- `primary_ledger_entries`: append-only financial ledger; invoice debit, cleared collection credit, approved adjustments, reservation settlement/release references.
- Statement is a read-only projection of ledger entries, not a manually editable balance document.

### Tax configuration
- A separate authorized tax-rule source is required before non-zero VAT can be charged. It must identify tenant applicability, tax category, rate, effective dates and whether DP Rate is inclusive or exclusive.
- If no applicable authorized rule exists, VAT is zero.
- The invoice snapshots the exact rule/version and calculation. No VAT rate or DP tax treatment is assumed in this design.

## 4. Money and price invariants

- Primary base price is the current active SKU Master `sku_items.dp_rate`; never use TP Rate.
- Server reads DP Rate and snapshots it at order creation. Client-supplied price fields are ignored or rejected.
- Use integer paisa in application calculations and `numeric(18,2)` for persisted currency values with explicit conversion/validation.
- Reject non-positive quantities, inactive SKUs, missing DP Rate, invalid currency precision and any over-limit order.
- VAT is conditional, separately represented and rounded half-up to paisa. Inclusive/exclusive treatment must come from an active authorized tax rule.
- Historical order/invoice amounts never change when SKU price or tax configuration later changes.

## 5. Credit capacity and reservation invariants

For a Distributor with an assigned Credit Limit:
- Remaining formal credit = max(Credit Limit - Used Credit, 0).
- Eligible unused credit = min(ledger Unused Credit Balance, Remaining formal credit).
- Available capacity = Advance Balance + Eligible unused credit.
- Verified online payments must already be posted into Advance Balance before counting; never add them a second time.

For a Distributor without a Credit Limit:
- Available capacity = verified, unallocated online payments + Advance Balance + Unused Credit Balance.
- Payments already included in Advance Balance are not counted again.
- Pending, unverified, failed, reversed or already allocated payments contribute zero.

Hard cap:
- Reject if requested amount exceeds available capacity by even ৳0.01.
- Admin/Finance approval cannot bypass the cap.
- No client-side calculation is authoritative.

Atomic reservation transaction:
1. Lock the Distributor's Primary credit account row with `SELECT ... FOR UPDATE`.
2. Lock eligible payment allocation rows in deterministic order when no Credit Limit applies.
3. Recompute balances from authoritative ledger rows inside the same transaction.
4. Verify available capacity and idempotency fingerprint.
5. Create order, lines and reservation atomically.
6. Mark payment amounts reserved/allocated atomically where relevant.
7. Commit all writes together; any failure rolls back all.
8. On approval, rejection, cancellation or expiry, consume or release reservation exactly once according to the eventual approved workflow policy.

No order may be accepted based only on a frontend balance display.

## 6. RPC and database security boundary

All financial mutations are RPC-only. Revoke direct INSERT/UPDATE/DELETE on financial tables from `anon` and `authenticated`. Use narrowly scoped SECURITY DEFINER functions with fixed safe search_path, explicit auth checks, tenant checks and least-privilege grants.

Expected transaction functions (names provisional):
- create Primary order and reserve capacity
- submit/transition an order (only after approval stages are specified)
- approve/reject/return an order (only after approval stages are specified)
- create invoice from approved order with immutable line snapshots
- approve invoice and post Sales exactly once
- record and clear collection, posting one ledger credit exactly once
- record delivery without duplicate Sales posting
- release/consume reservations idempotently
- generate read-only tenant- and scope-filtered statements

Every posting function must use unique source references / idempotency keys to prevent duplicate ledger entries. Events and ledger rows are append-only; corrections use compensating entries, not destructive edits.

## 7. Invoice and Sales posting

- An invoice is the only Primary event that contributes to Primary Sales.
- Sales posting occurs only when the invoice reaches exact approved status.
- Approval and Sales ledger posting happen in one database transaction.
- A unique posting key on invoice ID guarantees exactly-once Sales posting.
- Draft, pending, returned, rejected or cancelled invoices contribute no Primary Sales.
- Delivery status changes do not post Sales again.

## 8. Statement equation

For the selected Distributor and statement period:

Opening Balance
+ Approved Invoice Debits
- Cleared Collection Credits
+/- Approved Adjustments
= Closing Balance

Only posted ledger entries are included. Pending collection receipts and pending invoices do not affect the statement. The statement is a read-only generated view/report.

## 9. RLS and tests required before UI integration

Deny by default. Tenant and scope checks must apply to reads as well as writes. A user must never read another Concern's Primary data, another Distributor's private financial account, or a peer SO's restricted data.

Required automated tests:
- cross-Company and cross-Concern foreign-key rejection
- inactive tenant/member/distributor rejection
- RSM/ASM/SO scope boundary and Distributor own-account boundary
- client actor/tenant/DB Point spoof rejection
- no reuse of Supply Chain role or approval route
- DP Rate used; TP Rate ignored; old snapshots immutable
- conditional VAT: no rule = zero; inclusive/exclusive require explicit rule
- 1-paisa-over-cap rejection
- credit-limit and no-limit calculations, including no double-counting
- concurrent order reservations cannot overspend
- online payment cannot be allocated twice
- idempotent retry returns same order and does not duplicate reservation
- invoice approval posts Sales once; all other statuses post zero
- collection and ledger idempotency
- statement equation and tenant isolation
- direct financial table writes denied to authenticated clients

## 10. Decisions still required before live workflow

Do not guess or implement these as defaults:
- Primary order approval stages, assignment and return/reject permissions.
- Existing Admin/Finance permission mapping for financial verification and invoice approval; do not add a new Finance/Accounts role.
- DP Rate tax-inclusive or tax-exclusive treatment, applicable VAT rates/classification/effective dates and authoritative tax-rule owner.
- Whether DP Rate varies by Concern/effective date/distributor type.
- Whether any price override is allowed and who may approve it.
- Discount, freight, surcharge and other invoice adjustment rules.
- Exact accounting definitions/source-of-truth and opening migration for Advance Balance, Unused Credit Balance, Used Credit and online payments.
- Reservation expiry and release policy.
- Delivery stock ownership, allocation and integration policy.

## 11. Safe implementation status

This document is a design artifact only. It does not create tables, alter navigation, modify Supply Chain, apply migrations, deploy Edge Functions, or write production data. Implement migrations only after the unresolved financial/accounting and workflow decisions are approved and the SQL security model is reviewed.
