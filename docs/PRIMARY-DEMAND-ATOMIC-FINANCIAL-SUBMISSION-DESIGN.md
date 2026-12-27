# Primary Demand — Atomic Financial Submission Design

## Purpose and status

This document defines the server-side transaction contract required before Primary Demand order submission can be enabled. It is a design artifact, not executable SQL, a migration, an RPC implementation, or approval to change Production.

The disposable balance contract is merged in PR #360. It covers formula examples and single-session constraints only. It does not prove concurrent safety. This document specifies the missing production transaction boundary.

## Non-negotiable invariants

1. The server derives the authenticated actor from the verified session. It never trusts a client-supplied user ID, role, Company, Concern, Distributor, DB Point, Depot, balance, payment status, stock amount, SKU DP rate, or total.
2. The actor must have an active exact Company/Concern membership AND an authorized operational scope assignment. The Distributor record, canonical DB Point, selected hierarchy chain, and assigned active Depot must all resolve to the same approved Model B tenant pair.
3. The order, order lines, financial reservation/claim records, idempotency result, and audit events commit together or not at all.
4. An account-level lock serializes all submissions that consume the same Distributor financial balance. No two concurrent orders may reserve more than the authoritative available balance.
5. A verified payment can be consumed by at most one order. Payment status is re-read from the authoritative server-side source while locked; browser-supplied status is ignored.
6. The same idempotency key and same canonical request returns the original result. Reuse of that key with a different canonical payload is rejected.
7. A failed transaction leaves no partial order, payment claim, balance reservation, or stock reservation.
8. Primary order price is read from SKU Master DP Rate and snapshotted by the server. TP Rate is never used for Primary invoice pricing.
9. Depot stock reservation remains disabled until all existing Depot stock writers have been inventoried and brought under the same batch-row locking protocol.

## Required authoritative records

Before implementation, inspect and document the actual live schema for each item. Do not invent table names or assume that a source exists.

- Distributor financial account and its tenant ownership.
- Advance balance and the ledger/posting records from which it is derived.
- Unused credit balance and formal Credit Limit / remaining formal limit source.
- Online payment record, bank verification evidence, status history, reversal/refund state, and posting-to-advance linkage.
- Durable payment-to-order claim/allocation record with unique payment protection.
- Durable order idempotency record.
- Distributor, Company, Concern, canonical DB Point, active membership and role/scope assignment.
- SKU Master DP Rate and the relevant effective-date/status fields.

If any authoritative source is absent or ambiguous, the RPC must fail closed and submission remains unavailable. A client-side balance display is informational only.

## Balance rules

Let:
- A = authoritative Advance Balance.
- U = authoritative Unused Credit Balance.
- L = Remaining Formal Credit Limit, when a formal Credit Limit exists.
- P = sum of verified, eligible online payments not already posted into A and not claimed/reserved by another order.

Then:
- With a formal Credit Limit: Available Balance = A + min(U, L). Do not add P again if those payments are already represented in A or U.
- Without a formal Credit Limit: Available Balance = A + U + P, with P restricted to verified, unposted, unclaimed payments.

The server rejects requested amount greater than Available Balance, including a difference of ৳0.01. Use exact numeric/decimal arithmetic; never floating-point arithmetic.

A payment's verification, posting, reversal, and claim eligibility must be derived from authoritative records inside the transaction. The fixture's `already_posted_to_advance` boolean is illustrative only and must not become a client-controlled production field.

## Transaction and lock protocol

All future writers that affect a Distributor's available balance must follow one shared protocol. A recommended transaction sequence is:

1. Validate request shape and normalize the payload using server-side rules. Compute a canonical payload hash.
2. Acquire or create the durable idempotency record under a unique key scoped to the authenticated actor and intended Distributor. If the key already exists:
   - same payload hash + completed result: return the stored original result;
   - same hash + in-progress: return a retryable in-progress response or safely wait according to the implementation contract;
   - different hash: reject idempotency-key reuse.
3. Lock the authoritative Distributor financial account row with `SELECT ... FOR UPDATE`. Every writer that debits, credits, reserves, releases, or adjusts this balance must lock the same account row first.
4. Lock candidate payment rows in deterministic ascending primary-key order. Re-check verification, amount, currency, expiry if applicable, reversal/refund state, posting-to-advance linkage, and existing claims. Do not accept a payment already claimed by another order.
5. Recompute A, U, L, P from authoritative records after locks are acquired. Never use a balance calculated before the lock.
6. Calculate the requested order amount using server-snapshotted DP Rates and approved tax rules. Tax/VAT handling remains unresolved and must not be guessed.
7. Reject if the requested amount exceeds Available Balance by any amount. If accepted, create durable financial reservation/claim records. Unique constraints must prevent a payment from being claimed twice even if an application bug bypasses the normal check.
8. Create the order and line snapshots, persist the idempotency response, and append audit events in the same transaction.
9. Commit once. Any exception rolls back every write in the transaction.

Lock ordering must be identical across all financial writers to avoid deadlocks. If a transaction touches multiple Distributor accounts, lock account IDs in deterministic ascending order. Payment rows must also be locked in deterministic order. Deadlock/serialization failures may be retried only with the same idempotency key and canonical payload.

## Reservation lifecycle

Financial reservations/claims need explicit states and actor/timestamp audit history. At minimum, define the allowed lifecycle before implementation (for example: reserved, consumed, released, reversed). Do not silently release a reservation based only on client navigation or timeout. Expiry policy, order cancellation, payment reversal after verification, partial payment allocation, and refund/chargeback treatment require separate approved business rules.

A payment claim must be unique at the authoritative payment level. If partial payment allocation is later approved, replace the one-payment/one-order assumption with a rigorously constrained allocation ledger; do not weaken uniqueness without a reviewed allocation model.

## Security requirements

- Keep privileged database functions out of public exposure where possible; if a privileged function is necessary, restrict EXECUTE grants explicitly and validate `auth.uid()` and scope in its body.
- Do not use user-editable JWT metadata for authorization.
- Validate Company/Concern and parent-child hierarchy consistency from authoritative rows, not names or codes.
- Enable RLS on exposed tables and use explicit least-privilege grants and policies.
- Never expose service-role credentials to the browser.
- Return generic safe errors to clients; keep detailed diagnostics in protected audit/log records.
- Add immutable or append-only audit evidence for financial state transitions.

## Required verification before live enablement

1. Two concurrent submissions competing for the same account balance: accepted reservations never exceed balance.
2. Two concurrent submissions attempting to claim the same verified payment: exactly one claim succeeds.
3. Same-key/same-payload retry after a simulated timeout returns the original order without another reservation.
4. Same key with a changed payload is rejected.
5. Pending, unverified, failed, reversed, refunded, expired (if expiry is adopted), and already-posted payments are ineligible as applicable.
6. ৳0.01 over-balance submission is rejected by the server.
7. A forced failure after each write stage rolls back all order, claim, reservation, idempotency, and audit writes.
8. Cross-tenant, inactive-membership, unauthorized-role, invalid hierarchy, inactive Depot, and wrong-DB-Point requests fail closed.
9. Concurrent credit/advance adjustments use the same account lock and cannot race with order submission.
10. Run security advisors and review RLS/grants/function privileges before deployment.

## Explicitly not decided here

- Which bank/payment provider or evidence is authoritative for verification.
- Payment allocation order and partial allocations.
- Refund, chargeback, post-verification reversal, and credit-expiry policy.
- Whether a pending bank deposit can later become advance, and the exact posting workflow.
- Tax/VAT configuration and inclusive/exclusive treatment.
- Credit exposure refresh cadence and whether credit can be manually adjusted.
- Reservation expiry duration and cancellation/release authority.

These are business-policy dependencies. Do not infer them in code.

## Safety boundary

No Production migration, table, RPC, Edge Function, payment record, order, stock reservation, or data was created or changed for this design. Implementation must follow schema discovery, owner-approved business rules, reviewed migrations, disposable tests, and explicit Production approval.
