# Primary Order System — Database Transaction Implementation Blueprint

Status: NON-EXECUTABLE IMPLEMENTATION BLUEPRINT. No migration, RPC, policy, grant, live query, or deployment is included.

## 1. Purpose and hard boundary

Implement the standalone Primary Demand / DB Order System without repurposing Supply Chain Demand or modifying its existing workflow. Shared Distributor, tenant, organization, SKU, and Depot batch records remain canonical shared masters/sources. Primary owns its order, invoice, financial reservation, stock allocation, lifecycle and audit records.

This blueprint is conditional. It is not authority to apply SQL or change Production.

## 2. Transaction entry points

Future database entry points must be narrow, authenticated, idempotent and fail closed:

- `primary_submit_order`: create an order, order lines, stock allocations, financial capacity allocations, idempotency result and audit event in one transaction.
- `primary_transition_order`: perform only an explicitly granted and configured workflow transition.
- `primary_create_invoice` / `primary_approve_invoice`: separate creation and approval authority; invoice approval alone makes Primary Sales count.
- `primary_dispatch_order`: later, only after shared Depot stock writers use a verified common lock protocol.
- `primary_post_collection`: only after payment verification and financial ledger contracts are approved.

These are proposed names/contracts, not implemented functions. Do not expose generic client-controlled status or balance update RPCs.

## 3. Submit transaction — required sequence

1. Validate request envelope, bounded line count, idempotency key and canonical payload fingerprint.
2. Obtain actor exclusively from `auth.uid()`; reject unauthenticated sessions.
3. Resolve canonical Distributor, linked Location, Company/Concern, DB Point, hierarchy and assigned Depot server-side.
4. Verify active tenant membership, one unambiguous active operational assignment, exact authorized scope, current READY eligibility, and explicit `primary.order.submit` grant. No implicit Admin/Finance bypass.
5. Resolve active SKU records and server-side DP Rate. Ignore client-supplied price, tax, stock, balance, role, tenant, Depot and status.
6. Resolve the authoritative active VAT configuration. VAT is zero when no applicable approved rule exists. If a rule applies but its inclusive/exclusive treatment or effective rate cannot be established, reject submission; never infer treatment.
7. Calculate monetary values in integer paisa and quantity in Cartons with numeric(18,3). Reject zero, negative, excessive precision and duplicate/invalid SKU lines.
8. Lock the canonical Distributor/account guard row and relevant verified financial/payment allocation rows in a globally documented lock order. Recalculate available capacity from ledger entries; do not trust cached UI totals.
9. Lock eligible Depot batch rows in ascending UUID order. Re-read tenant, Depot, SKU, expiry and eligibility fields. Compute available quantity as on-hand less source reservations less active Primary remaining reservations.
10. Allocate all lines using an explicitly approved FIFO/FEFO or other policy. If any line cannot be fully allocated, reject the entire order unless a separately approved partial-order policy exists.
11. Insert Primary order header/lines, Primary-owned batch allocations, financial reservations/payment allocations, immutable event records and idempotency result.
12. Commit only when every check and insert succeeds. Any error rolls back all changes; return a stable error code without leaking cross-tenant data.

## 4. Financial capacity invariants

- Formal Credit Limit is a hard cap and cannot be bypassed by Admin/Finance.
- Credit-limit account: remaining formal limit = max(0, limit - used credit). Unused Credit Balance is capped by this remaining limit; Available Balance = Advance Balance + capped Unused Credit Balance.
- No-credit-limit account: maximum submission = verified online payment + Advance Balance + Unused Credit Balance, excluding any online payment already posted into Advance Balance.
- Pending, unverified, failed or reversed payments are unavailable.
- A verified payment can be allocated only once. Allocation totals and reservation totals must be serialized under the same account/payment locks.
- Reject an over-limit request by even ৳0.01. Store money in integer paisa or an equivalently exact numeric representation; do not use floating-point arithmetic.

## 5. Stock reservation invariants

- Canonical quantity unit: Carton, precision 3 decimal places.
- Depot is derived from canonical Distributor mapping; client cannot choose a Depot.
- Per-batch available = max(0, on-hand - source quantity_reserved - active Primary remaining).
- Primary active remaining includes unapproved demand, approved-undelivered and partially-dispatched remainder.
- Approval changes the existing reservation state; it does not create a second reservation.
- Rejection/cancellation releases only remaining quantity and is idempotent.
- Dispatch must reduce physical on-hand and Primary reservation remaining in the same transaction.
- Never overwrite Supply Chain's source `quantity_reserved`.
- No reservation or dispatch writer may be enabled until every writer of the shared batch source participates in the same lock protocol.

## 6. Locking and idempotency

Provisional global lock order, to be confirmed against every existing writer:
1. tenant/distributor/account guard rows in stable key order;
2. financial account/payment rows in stable key order;
3. Depot batch rows in ascending UUID order;
4. Primary reservation rows in ascending UUID order;
5. append-only ledger and event inserts.

All stock writers must lock the same batch row before changing on-hand or any reservation affecting availability. A Primary-only lock is insufficient if legacy receipt, adjustment, reservation, release or dispatch writers bypass it.

Idempotency key uniqueness must be scoped to authenticated actor + tenant + operation. Store a request fingerprint. Same key + same payload returns the original result; same key + different payload is rejected. Retry only recognized serialization/deadlock failures with bounded attempts and the same key.

## 7. Order and invoice lifecycle separation

Order submit, order approval, invoice creation and invoice approval are distinct transitions. Approval chain is not configured by this blueprint; no proposed SO/DB → ASM → RSM → Admin/Finance sequence is approved by implication. No approval permission is seeded until the user approves the chain and source role mapping is verified.

Primary Sales reporting includes only invoices with `approval_status = approved`. Order approval or invoice draft creation alone must not count as sales.

## 8. Audit and authorization

Every state transition records actor from `auth.uid()`, effective permission/grant reference, prior/new status, reason, tenant and timestamp. Event history is append-only. Direct authenticated writes to authoritative tables remain revoked; access is through narrowly scoped RPCs after RLS and privilege review.

Do not use Supply Chain role resolvers as Primary authorization. Do not accept client actor, role, scope, tenant, eligibility, price, VAT, balance, payment verification or stock values.

## 9. Failure and recovery behaviour

- Validation failure: no writes.
- Insufficient financial capacity or stock: no order or partial reservations.
- Any insert/event/idempotency failure: full rollback.
- Duplicate idempotency request: return original completed result only if fingerprint matches.
- Reversal/collection reconciliation: separate approved ledger transaction; never rewrite historical invoice/order snapshots.
- Operational repair: audited compensating transaction, never silent row edits.

## 10. Explicitly unresolved — block implementation

1. Live Supabase migration state and exact deployed schema.
2. Company/Concern and active membership source for each Distributor.
3. Corrected Distributor provisioning path (tenant columns + membership) and legacy backfill.
4. Actual role aliases, assignment cardinality, hierarchy resolver and Admin permission semantics.
5. Whether eligibility registry tables/policies exist and source snapshot invalidation strategy.
6. All Depot receipt/adjustment/reservation/release/dispatch writers and shared lock adoption.
7. Depot batch expiry, damage, quality-hold and blocked-stock source fields.
8. FIFO vs FEFO, expiry cutoff, partial allocation and stock shortage policy.
9. Financial account/ledger authoritative source, opening balance approval and payment posting/deduplication.
10. Approved VAT classification, rate, effective dates and DP inclusive/exclusive treatment.
11. Approval chain and each action's permission grants.
12. Invoice numbering, rounding and cancellation/credit-note rules.

Until each relevant gate is evidenced and approved, keep the affected SQL in `supabase/drafts` and do not enable the RPC.

## 11. Delivery boundary

This document is design only. No migration was moved, no SQL was executed, no live Supabase state was read, no test was run, no UI was changed, and no Production deployment occurred.
