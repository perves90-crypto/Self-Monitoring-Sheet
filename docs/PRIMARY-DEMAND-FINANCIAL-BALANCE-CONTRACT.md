# Primary Demand — Disposable Financial Balance Contract

## Scope
This is a disposable SQL contract fixture only. It creates TEMP tables inside a transaction and ends with ROLLBACK. It is not a production schema, migration, RPC, Edge Function, or live payment integration. It does not alter Supabase or production data.

## Encoded business rules
- Only verified online payments are eligible; pending, unverified, failed, and reversed payments contribute zero.
- A verified payment already posted into Advance Balance must not be added a second time.
- With a formal Credit Limit, Available Balance = Advance Balance + least(Unused Credit Balance, Remaining Formal Credit Limit).
- Without a formal Credit Limit, Available Balance = Advance Balance + Unused Credit Balance + eligible verified online payments not already posted to advance.
- Submission must reject any amount greater than Available Balance, including an overage of ৳0.01.
- A verified payment may be claimed by only one order; an idempotent retry with the same key must not create a second claim.

## Important boundaries / unresolved implementation contract
- The fixture uses a boolean `already_posted_to_advance` solely to express the no-double-count rule. Production must derive this from authoritative finance posting/reconciliation records, not accept a client-supplied flag.
- The fixture's unique payment claim is a simple single-session uniqueness contract. Production must enforce this under transaction/row locks or an equivalent serializable atomic RPC, with durable idempotency and an immutable audit trail.
- It does not decide payment allocation order, partial payment allocation, refunds/chargebacks after verification, credit expiry, currency conversion, tax/VAT, or whether a particular bank confirmation source is authoritative.
- It does not prove real concurrent execution or production authorization/RLS.

## Run
Run `supabase/tests/primary_financial_balance_disposable_contract.sql` in one SQL Editor session. Expected result: DO block completes without exception; transaction rolls back. Do not run against production as a migration or apply it with `apply_migration`.

## Required production tests before enabling submission
1. Concurrent orders competing for the same verified payment: exactly one claim succeeds.
2. Concurrent orders competing for the same available balance: total accepted reservations never exceed balance.
3. Idempotent retry after timeout/unknown response: return the original order result without duplicate claim or debit.
4. Pending/unverified/failed/reversed payment cannot be claimed, even if client marks it verified.
5. A verified payment posted to advance is not counted twice.
6. Formal credit cap and ৳0.01 over-balance rejection are enforced server-side.
7. Tenant, distributor account, active membership, and operational submitter scope are checked server-side.
