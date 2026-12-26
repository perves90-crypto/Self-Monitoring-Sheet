# Primary Financial Import — Approval, Audit & Atomic RPC Contract

Date: 2026-12-26  
Status: design specification only. No RPC deployed, no migration applied, no financial rows imported.

## 1. Purpose and boundary
This contract follows the client-side dry-run validator. It defines the minimum server transaction boundary for a future opening-balance import. The TypeScript approval helper is a fail-closed checklist only; it does not authenticate a user, approve a batch, or execute database writes.

The Primary import must remain independent of Supply Chain Demand, Supply Chain deposits, stock ledgers and existing sales workflows.

## 2. Approval is bound to immutable source content
An approval record must bind all of the following:
- unique import batch ID;
- SHA-256 of the exact original source file;
- dry-run result ID/version and normalized payload hash;
- source system/reference and extraction timestamp;
- row count and per-field/per-tenant totals;
- reconciliation report hash and exception count (must be zero for import);
- effective date;
- approver actor derived from auth.uid();
- server-verified existing Admin/Finance permission;
- approval reference, timestamp and reason.

Any change to the file, normalized rows, tenant mapping, totals, effective date or reconciliation output invalidates the approval and requires a new review. Approval must not be transferable to a different batch with similar values.

No new Finance/Accounts role is introduced. The live authorization predicate must use a verified existing permission mapping; until identified, the RPC must reject all callers.

## 3. Server-side RPC contract
A future narrowly scoped SECURITY DEFINER RPC may be named primary_import_opening_batch. This is a proposal, not deployed SQL.

Inputs should be limited to:
- p_batch_id;
- p_expected_source_sha256;
- an idempotency key.

Do not accept caller-supplied approver ID, role, tenant authority, Distributor ownership, balances, payment verification status, or account activation flag as trusted inputs.

The RPC must derive actor using auth.uid() and independently revalidate:
1. authenticated actor and active Company/Concern membership;
2. existing Admin/Finance permission for this exact action;
3. batch is in an approved, import-ready state;
4. source hash, normalized payload hash, row count, totals and reconciliation report still match approval;
5. every Distributor/Location/DB Point maps to exactly one active Company/Concern;
6. Credit Limit NULL vs 0 and all accounting definitions have approved semantics;
7. no duplicate batch, source record, Distributor opening row or payment reference has already been imported.

## 4. Transaction sequence — all-or-nothing
Inside one database transaction:
1. Lock the import batch row FOR UPDATE; reject if missing, stale, already committed or hash mismatch.
2. Lock relevant tenant and Distributor master rows in deterministic ID order; revalidate active status and canonical mapping.
3. Lock or insert the one Primary credit account per Company/Concern/Distributor under a unique constraint; never overwrite an existing active account.
4. Validate the entire batch again on the server using exact numeric(18,2) arithmetic.
5. Insert immutable import audit header and row-level audit records, including source row ID/hash, normalized payload, validation result and actor/time.
6. Create accounts only as setup_required until a separate activation process is approved and reconciled.
7. Insert opening ledger entries with unique posting keys; insert verified payment evidence with unique provider/reference keys and approved states only.
8. For payments posted to Advance Balance, reconcile the payment posting to the opening Advance Balance without adding it a second time.
9. Verify per-Distributor and per-tenant read-back totals against the approved reconciliation.
10. Mark the batch committed only after all checks pass; commit everything together.

Any error must roll back all account, payment, ledger, audit-row and batch-state writes. Do not allow partial Distributor activation or partial batch import. A retry with the same idempotency key returns the original committed result; a different payload under the same key is rejected.

## 5. Append-only audit model
Proposed Primary-owned audit data:
- primary_import_batches: batch ID, source hash, normalized hash, row count, source reference, effective date, status, totals, created/approved/committed actor and timestamps.
- primary_import_batch_rows: immutable source row ID, row hash, Distributor/tenant mapping snapshot, normalized monetary fields, validation outcome and exception codes.
- primary_import_events: append-only state transitions with actor, server timestamp, prior/new state, reason, approval reference and safe metadata.

Suggested lifecycle:
draft → dry_run_passed → pending_finance_review → approved → committed
Any failed validation moves to rejected; approved content changed moves back to pending_finance_review with prior approval invalidated. No direct client status mutation.

Audit rows/events must deny client UPDATE/DELETE. Corrections after commit require separately approved compensating ledger entries; never rewrite the original import.

## 6. Separation of duties and permission caution
The system must record who prepared, reviewed and committed the batch. Whether preparer and approver must be different people is a business control that has not yet been approved; do not enforce a new separation-of-duties rule until confirmed. The server must nevertheless verify the existing permission required for the action and record the actual actor.

## 7. Operational safeguards
- Dry-run is read-only and repeatable.
- Import is idempotent and atomic.
- No source data is trusted solely because the browser validated it.
- No automatic zero opening balance or inferred credit limit.
- No import against unresolved Distributor/tenant mapping.
- No live payment status or account activation from client-side calls.
- No bypass for Admin/Finance when the hard credit ceiling is enforced later.
- No RPC or policy may modify Supply Chain tables or existing workflows.

## 8. Required database contract tests
- unauthenticated and unauthorized actors cannot approve or commit;
- approval for another batch or another file hash is rejected;
- altered normalized payload invalidates approval;
- source hash, row count, totals and tenant mapping are rechecked inside the transaction;
- duplicate batch/payment/source references cannot be replayed;
- two concurrent import attempts serialize; exactly one commits;
- any row failure rolls back all rows, accounts, ledger entries and audit records;
- account rows remain setup_required;
- opening balances reconcile exactly after read-back;
- posted-to-advance payments are not double-counted;
- audit rows/events reject UPDATE/DELETE;
- no writes occur in the dry-run endpoint;
- no existing Supply Chain/Demand or sales/IMS/stock table is touched.

## 9. Preconditions still blocking executable SQL
- authoritative Finance source and accounting definitions approved;
- exact live Distributor and Location DDL, tenant columns and canonical mapping verified;
- existing Admin/Finance permission function/records verified;
- opening-balance effective date and cutover treatment approved;
- payment evidence and allocation semantics approved;
- approval workflow authority confirmed.

Until all preconditions are satisfied, keep this as a design artifact. Do not add it to supabase/migrations/, deploy an RPC, import financial data, activate accounts, or enable Primary Order submission.
