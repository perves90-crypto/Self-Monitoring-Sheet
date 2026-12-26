# Primary Financial Statement Reconciliation Engine

Date: 2026-12-26  
Status: pure application-domain calculation and tests authored; no ledger data read, no database write, no production integration.

## 1. Calculation
The statement projection uses integer paisa:
Closing Balance = Opening Balance + Posted Debits - Posted Credits.

Included movements:
- approved invoice debit;
- cleared collection credit;
- approved adjustment debit or credit.

Only entries marked posted are included. Pending invoices, pending collections, unapproved adjustments, failed/reversed payments and other unposted events are excluded.

The opening balance is supplied as a signed, already reconciled carry-forward amount. Opening-balance ledger events must not be repeated as in-period movements.

## 2. Integrity checks
- Unique ledger entry IDs and posting keys.
- Non-empty source references.
- Valid timestamps.
- Exactly one positive side (debit or credit) per entry.
- Entry type must agree with debit/credit direction.
- Non-negative safe integer paisa values; fractional paisa and floating point are rejected.
- Arithmetic must remain within safe integer range.
- Optional independent expected closing balance must match exactly.

Invalid entries make the entire projection invalid; no partial statement is represented as reconciled.

## 3. Read-only guarantee
The engine is a pure function. It does not post invoices, clear collections, create ledger rows, approve adjustments, or mutate balances. The database ledger remains the source of truth. Server-side SQL must independently calculate the same projection and apply tenant/Distributor authorization.

## 4. Important accounting boundary
This is a statement movement calculation, not the spendable order-capacity calculation. Available order capacity still follows the separately approved Credit Limit / Advance / Unused Credit / verified-payment rules. A receivable statement closing balance must not be substituted for the credit-account capacity fields without an approved accounting mapping.

## 5. Required server tests before integration
- tenant and Distributor statement isolation;
- only approved invoices post exactly once;
- only cleared collections credit exactly once;
- approved adjustments require existing authorized permission and compensating audit;
- duplicate posting keys rejected under concurrency;
- opening carry-forward cannot be posted twice;
- expected closing balance and ledger totals reconcile;
- unposted events excluded;
- immutable ledger history and read-only client access;
- no access to Supply Chain or existing sales/IMS ledgers.

No SQL migration, RPC, UI, data import or deployment is included in this work.
