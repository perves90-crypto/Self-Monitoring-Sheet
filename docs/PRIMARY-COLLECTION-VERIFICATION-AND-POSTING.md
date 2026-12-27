# Primary Collection Verification & Ledger Posting

Date: 2026-12-26  
Status: proposed domain contract only. Collection workflow states and approval authority are not yet user-approved. No collection UI, table, RPC, migration or live transaction was created.

## 1. Proposed lifecycle
Proposed states for discussion: submitted → under_review → verified → cleared. A failed check may be rejected. A previously cleared collection that must be undone is marked reversed through a compensating ledger transaction; the original ledger row is never edited or deleted.

This is a proposed lifecycle, not an approved workflow. Payment channels, required evidence by channel, who may verify/clear, and whether the same or different existing Admin/Finance actors may perform each step remain undecided.

## 2. Ledger credit rule
A collection can create a Primary ledger credit only when:
- it is in cleared state;
- Distributor, Company and Concern mapping are present and independently validated by the server;
- amount is a positive exact integer number of paisa;
- payment reference exists;
- verification actor/time and clearance actor/time are recorded;
- the collection has not already been posted;
- the unique posting key is unused.

Pending, submitted, under-review, merely verified, rejected, failed or reversed collections do not create a credit.

## 3. Exactly-once and concurrency
The server must perform authorization, state re-read, row lock, unique posting-key insert and collection state transition in one database transaction. A unique constraint must prevent the same collection from posting twice even under concurrent requests. Retries with the same idempotency key return the original posting result; a changed payload under that key is rejected.

The TypeScript helper is only a preflight contract. It is not a security boundary and cannot prevent concurrent requests by itself.

## 4. Reversal
A reversal must be a new compensating debit linked to the original collection posting, with a reason/reference, authorized actor and server timestamp. Do not delete or rewrite the original credit. Reversal must be atomic and idempotent, and cannot exceed the original unreversed amount. Partial reversal policy is not yet defined; the proposed helper currently validates full-amount reversal only.

## 5. Statement and credit capacity
Only the cleared collection posting is included as a statement credit. Whether a collection also increases Advance Balance / order capacity depends on the approved financial-account mapping and must not be inferred from statement posting alone. Do not count the same receipt both as a cleared collection and as an online payment available balance.

## 6. Required server/database tests
- unauthenticated and unauthorized users cannot verify, clear or reverse;
- each state transition is enforced server-side;
- payment reference and evidence are validated for the chosen channel;
- duplicate and concurrent posting attempts produce exactly one ledger credit;
- failed transaction rolls back state transition and ledger insert;
- reversal is linked, bounded and compensating; original history remains immutable;
- tenant/Distributor scope cannot be forged;
- only cleared receipts affect statement;
- no double counting between collections, online payment and Advance Balance;
- existing Supply Chain and legacy Demand/collection tables remain untouched.

No migration or production changes are included. Approval authority and collection policy must be decided before implementing executable SQL or UI.
