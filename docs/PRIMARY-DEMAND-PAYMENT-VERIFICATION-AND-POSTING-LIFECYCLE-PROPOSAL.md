# Primary Demand — Payment Verification and Posting Lifecycle (Proposal)

**Status:** Design proposal only — not an approved finance policy or implementation specification.  
**Scope:** Primary Demand / DB Order System only. The legacy Supply Chain demand workflow remains separate and must not be reused as Primary payment infrastructure.

## 1. Purpose and safety boundary

Define the minimum auditable lifecycle required before a payment can contribute to a Distributor's Primary Demand available balance. The live project schema currently has no verified Primary payment, allocation, or financial-account source. Therefore this document does not identify any existing bank integration as authoritative and does not authorize payment posting, order submission, or stock reservation.

A payment marked pending, submitted, uploaded, or merely visible in a bank-slip attachment is **not spendable**. Client-provided status, amount, account, timestamps, or verification flags are never authoritative.

## 2. Proposed lifecycle states

The following states are a proposed workflow vocabulary, subject to Finance/management approval:

| State | Meaning | Spendable? |
|---|---|---:|
| `submitted` | Distributor submitted payment claim and supporting evidence | No |
| `under_review` | Authorized Finance reviewer is checking it | No |
| `verified` | Authoritative source evidence and required reconciliation checks passed | Only after an atomic posting/allocation record exists |
| `rejected` | Claim failed verification; reason recorded | No |
| `posted` | Verified funds were posted to the Distributor's advance balance or allocated under an approved policy | Yes, only the unconsumed posted amount |
| `partially_allocated` | A verified payment has been split under an approved allocation policy | Only the posted, unconsumed allocation |
| `reversed` | Previously posted funds were reversed through an authorized compensating transaction | No for reversed amount |

State transitions must be append-only audit events with actor, role, timestamp, reason, and source reference. A state label alone must never change the financial balance.

## 3. Proposed transition controls

- `submitted → under_review`: only an authorized Finance reviewer or approved automated reconciliation process.
- `under_review → verified`: only after the source of truth, receiving account, payer/reference, amount, currency, settlement date, and duplicate checks are satisfied.
- `under_review → rejected`: reviewer must provide a reason code and explanatory note.
- `verified → posted`: one atomic server-side operation creates the corresponding immutable financial ledger entry and allocation record. Verification alone does not credit a balance.
- `posted → reversed`: only a separately authorized reversal operation; never edit or delete the original posting.
- Reopening rejected or reversed claims requires a new claim or a controlled correction event; do not silently rewrite history.

## 4. Evidence and reconciliation requirements

Before implementation, the business owner must nominate the authoritative payment source and define how it is queried or reconciled. Candidate evidence may include a bank statement/feed, approved bank API, payment gateway settlement report, or Finance-confirmed bank portal record. A bank slip image or distributor-entered reference is supporting evidence only, not proof of settlement.

Every claim should be checked against:
- the exact company/concern receiving account;
- bank transaction/reference identifier and settlement status;
- amount and currency;
- payer identity/reference where available;
- transaction/settlement date;
- duplicate use across claims, accounts, or orders;
- reversals, chargebacks, failed settlements, and corrections.

Do not assume that an uploaded slip can be independently verified. If no authoritative source is connected, the claim remains non-spendable and requires an explicitly approved manual Finance verification procedure with dual-control/audit requirements.

## 5. Allocation and balance rules

The approved financial formula remains:
- Available Balance = Advance Balance + Unused Credit Balance.
- If a formal Credit Limit applies, unused credit is capped by the remaining formal credit limit.
- If no formal Credit Limit applies, verified online payments may contribute only after they are posted/allocated and only if not already represented in advance balance or another balance component.
- Pending, unverified, rejected, failed, reversed, or unposted amounts contribute zero.
- The same payment amount must never be counted in both advance balance and a separate payment pool.
- The same payment must not be allocated or reserved more than once.

Partial allocation, payment carry-forward, allocation priority, refund handling, chargeback handling, and reversal impact on existing orders remain **business decisions requiring approval**. Until decided, implementation must not invent defaults.

## 6. Required data and server-side invariants

A future Primary-specific implementation is expected to provide:
- immutable payment-claim identity and idempotency key;
- authoritative receiving-account identity bound to Company/Concern;
- verified source transaction identity with uniqueness constraints;
- append-only verification and posting audit events;
- immutable ledger postings and explicit allocation rows;
- explicit reversal/compensating entries;
- tenant and operational-scope authorization on every read and write;
- row-level locking or equivalent serialization for payment claims, financial account balances, and order submission;
- server-calculated DP pricing and server-calculated available balance;
- a single atomic submit path that prevents concurrent double-spend and duplicate payment allocation.

No client-supplied `verified`, `posted`, `available_balance`, or credit-limit value may be trusted. Replays with the same idempotency key and same payload must return the original result; reuse with a different payload must fail.

## 7. Required decisions before implementation

Finance/management must confirm:
1. The authoritative bank/payment source for each receiving account and whether any API/feed is available.
2. Whether manual verification is allowed when no source integration exists, and the required reviewer/approver separation.
3. Whether a verified payment is posted immediately to Advance Balance or first held in an unapplied-payment pool.
4. Whether partial allocation across multiple orders is allowed and the allocation priority.
5. Treatment of refunds, failed settlements, chargebacks, reversals, and corrections after an order has been approved or delivered.
6. Whether payment carry-forward has an expiry date or other restrictions.
7. Applicable currency, fees, tax/VAT treatment, and rounding rules, if any.

## 8. Explicit non-goals

This proposal does not:
- create or alter database tables, functions, RLS policies, Edge Functions, or Storage buckets;
- connect to or select a bank/payment provider;
- reuse `supply_chain_demands` or its deposit fields;
- mark any existing payment as verified or spendable;
- authorize Production migration, deployment, order submission, or Depot stock reservation.

## 9. Acceptance tests required before go-live

- A pending or unverified claim contributes exactly zero to available balance.
- A verified claim without a committed posting/allocation contributes exactly zero.
- Duplicate source transaction identifiers cannot be credited twice.
- Duplicate idempotency replay returns the original result without a second posting.
- Same payment cannot be allocated to two orders beyond its unconsumed amount.
- Reversal creates a compensating ledger event and prevents further use of the reversed amount.
- Concurrent submissions cannot spend the same payment or balance twice.
- Cross-Company/Concern access and cross-Distributor allocation are denied.
- Client-tampered amounts, statuses, DP rates, and balance values are ignored.
- Every verification, posting, allocation, and reversal is traceable to an actor and timestamp.

**Gate:** No Primary payment posting or spendable online-payment balance should be implemented until the required business decisions and authoritative source are approved and documented.
