# Primary Finance Approval Audit Event & Secure RPC Design

Date: 2026-12-26  
Branch: `feature/ims-reminder-voice-alert`  
Status: design only / no migration or RPC / Finance approval and import remain blocked

## 1. Objective

Persist an explicit approve/reject decision for one exact Finance source batch and candidate revision. The decision must be attributable to an authenticated actor, bound to immutable evidence, tenant-scoped and append-only.

This is separate from the TypeScript eligibility evaluator. That evaluator produces an audit-event intent only; it is not a durable approval and must never be treated as an import token.

## 2. Proposed Primary-owned records

The companion comments-only SQL draft proposes:

### `primary_finance_approval_reviews`
One terminal decision for one exact candidate revision. It binds:
- Company and Concern;
- source and candidate batch IDs;
- original source and candidate SHA-256 hashes;
- normalized candidate payload hash;
- reconciliation report hash;
- effective date and row counts;
- zero-exception assertion;
- approved/rejected decision;
- approval reference and reason;
- actor ID and server timestamp.

A uniqueness key prevents a second competing decision for the same exact candidate revision. If any evidence changes, create a new candidate revision and repeat review; never edit the previous review.

### `primary_finance_approval_events`
Append-only event history for approval, rejection and later invalidation. Each event stores review ID, event key, actor, server timestamp, reason and bounded evidence metadata. Invalidation appends a new event; it does not erase or rewrite the prior decision.

The exact tenant/batch foreign keys are deliberately not specified as executable constraints until the canonical live schema and unique keys are verified.

## 3. Secure approval RPC contract

A future narrow RPC (name illustrative: `primary_record_finance_review_decision`) may accept only:
- candidate batch/revision identifier;
- expected source and candidate hashes;
- expected normalized payload and reconciliation report hashes;
- effective date;
- decision (approve/reject);
- reason and approval reference;
- idempotency key.

It must not trust caller-supplied actor ID, role, permission flags, Company/Concern, source totals, row counts, exception count or tenant mapping.

Inside one transaction, the RPC must:
1. Derive actor exclusively from `auth.uid()`; reject anonymous callers.
2. Resolve active Company/Concern membership from authoritative records.
3. Resolve the existing permission for this exact Finance approval action from verified permission records. No new Finance role; no generic Admin/Finance label bypass.
4. Lock the exact candidate batch, source evidence and reconciliation/dry-run records in deterministic order.
5. Recompute or independently verify file hashes, normalized payload hash, report hash, effective date, row counts and zero exceptions.
6. Revalidate canonical Distributor/Location/DB Point tenant mapping and Finance source authority.
7. Verify accounting definitions and payment allocation/double-count reconciliation evidence.
8. Reject stale, already-decided, changed, duplicate, cross-tenant or incomplete evidence.
9. Insert the immutable review and its first audit event atomically.
10. Return the durable review ID only after commit.

A retry with the same idempotency key and identical payload may return the original decision. Reusing that key with a different payload must fail. A rejected review cannot be silently changed to approved; a new review revision and explicit decision are required.

## 4. Audit and immutability

- Actor comes from `auth.uid()`; timestamp comes from the database clock.
- Client roles receive no direct INSERT/UPDATE/DELETE on either table.
- No client RLS policies are proposed.
- Future trigger protection must reject UPDATE/DELETE, including attempts by ordinary application roles.
- Corrections or invalidations append events; they never rewrite history.
- Audit evidence must avoid storing payment secrets, bank credentials or unnecessary personal data.
- Approval and audit event insertion must be in the same transaction.

## 5. Separation from import

A durable approved review is not itself permission to import. A separate atomic import RPC must recheck the persisted review, all evidence, current tenant mappings, duplicate posting keys and account state before any financial write. It must create accounts only as `setup_required`; activation remains a separately gated action.

The current domain evaluator always returns `importAllowed: false`, `accountsMayActivate: false`, and `writesPerformed: false`. Those safeguards remain.

## 6. Blocking prerequisites

- Live Company/Concern, batch and candidate schema/unique keys verified.
- Existing Admin/Finance permission source and exact action scope verified.
- Active tenant membership and canonical Distributor mapping verified.
- Authoritative Finance source, accounting definitions and cutover date approved.
- Payment reference verification/allocation and double-count reconciliation evidenced.
- Exact approval authority confirmed by the system owner.
- Disposable PostgreSQL tests pass for RLS, authorization, hash binding, idempotency, stale revision, concurrency and append-only behavior.

Until then, no executable migration, SECURITY DEFINER function, permission grant, import, account activation or production change is permitted.

## 7. Verification boundary

The accompanying SQL file is comments-only and therefore non-executable. It is a schema/security proposal, not a migration. No database connection or SQL execution was performed. No tests were run. No live permission was granted, no Finance approval was persisted, and no financial data was imported.
