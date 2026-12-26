# Primary Opening Balance Import — Dry-run Contract

Date: 2026-12-26  
Status: local validation contract only; no data imported.

## Scope
This dry-run validator checks a supplied opening-balance batch before Finance review. It is pure TypeScript and performs no database writes, payment verification, account activation, or order authorization. It is not a substitute for server-side validation or a transactional import RPC.

## Required controls
- A unique batch ID, authoritative source reference, SHA-256 source-file hash and exact declared row count.
- One opening row per Distributor, with stable Distributor ID, DB Code, Company ID, Concern ID and valid effective date.
- BDT amounts are non-negative decimal strings with at most two fractional digits. Floating-point input is intentionally not accepted.
- Credit Limit NULL (no formal limit) is distinct from 0.00 (formal zero limit).
- Batch advance, unused-credit and used-credit totals must exactly match the supplied source totals.
- Source record IDs and provider/payment references must be unique within the batch.
- Verified payment records require a positive verified amount, verifier and timestamp.
- A payment posted to Advance Balance must be explicitly reconciled as included there; it cannot also be counted as separately available.
- Missing, pending, failed, reversed or otherwise ineligible payment evidence does not become available funds.

## Dry-run outcomes
- `ready_for_finance_review`: structural checks and declared totals pass. This is not financial approval and does not activate an account.
- `rejected`: one or more validation errors exist. No partial acceptance.

Every result explicitly reports `writesPerformed: false` and `accountsMayActivate: false`.

## Still required before real import
1. Identify and approve the authoritative Finance source and accounting definitions.
2. Confirm the exact Distributor-to-Company/Concern mapping against live schema.
3. Implement server-side dry-run and immutable import-batch audit.
4. Implement an atomic, idempotent import RPC with row locks, tenant validation, duplicate protection and full rollback.
5. Require authorized Finance verification and read-back reconciliation.
6. Resolve all open balance/payment semantics and approval workflow before enabling Primary order submission.

No production schema, records, payment statuses or account balances were changed by this work.
