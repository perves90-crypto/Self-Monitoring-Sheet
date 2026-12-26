# Primary Financial Opening Balance & Payment Import Contract

Date: 2026-12-26
Status: implementation contract / preflight; no source data imported.

## 1. Verified current-state finding

The reviewed migrations establish:
- `supply_chain_distributors` as the shared DB identity and account link (user, location, DB code, org hierarchy).
- `user_scope_assignments` as an operational role/scope source.
- `user_concern_memberships` as Company/Concern membership.
- `sku_items.dp_rate` as the approved Primary base price.
- `sku_stock_ledger` as inventory movement only.

The reviewed schema does not establish an authoritative Primary financial account, Credit Limit register, Advance Balance, Unused Credit Balance, Used Credit account, Primary collection/payment allocation ledger or opening financial balance. Existing Supply Chain deposit evidence is not a reusable Primary payment ledger.

## 2. Do not infer or auto-create balances

Until an authoritative finance source is identified:
- Do not initialize any Distributor with a guessed zero or non-zero opening balance.
- Do not treat SKU stock, Supply Chain deposit, legacy sales totals, manual notes or frontend values as a financial balance.
- Do not infer Credit Limit from past order volumes.
- Do not convert pending/unverified payments into available funds.
- Do not allow Primary order submission against an account whose opening reconciliation is incomplete.

New account rows may be provisioned in a non-operational `setup_required` state only after the schema is approved. They must not imply that the Distributor has spendable funds.

## 3. Required source record contract

A future controlled import must identify, per Distributor and Company/Concern:
- Stable Distributor master ID and DB Code.
- Company ID and Concern ID, verified against the linked active Distributor location.
- Effective opening date and Bangladesh timezone interpretation.
- Advance Balance as a separately reconciled amount.
- Unused Credit Balance as a separately reconciled amount.
- Credit Limit, including explicit distinction between no limit (NULL) and zero limit (0).
- Used Credit / outstanding credit as a separately reconciled amount.
- Verified, unallocated online payment items, each with unique bank/payment reference, gross amount, verified amount, verification actor/time and allocation state.
- Source system/export identifier, extraction timestamp, source file hash and reconciliation batch ID.
- Finance verifier, approval reference, review timestamp and exception notes.

All money is normalized to BDT with two decimal places. Reject negative or malformed values unless a separately approved adjustment policy explicitly permits a signed ledger correction. Preserve source values and normalized values for audit.

## 4. Reconciliation controls

Before an account becomes operational:
1. Match every imported row to exactly one active Distributor master and one valid Company/Concern pair.
2. Reject duplicate DB Code, duplicate source record, duplicate payment reference or duplicate import batch replay.
3. Independently reconcile the opening values against the authoritative source report.
4. Reconcile payment evidence and prevent amounts already included in Advance Balance from being counted again.
5. Reconcile Used Credit against the agreed accounting definition and Credit Limit.
6. Compare source totals to imported totals by Concern and batch.
7. Produce an exception report for missing DBs, duplicate references, tenant mismatch, negative values, missing verification and arithmetic variance.
8. Require an authorized existing Admin/Finance permission to sign off; do not create a new Finance/Accounts role.
9. Record the approval, source hash, row counts, totals and reconciliation results in an immutable import audit.
10. Activate spendable capacity only after the full batch passes and the approval is recorded.

No automatic partial activation. A failed batch remains non-operational and is rolled back or quarantined.

## 5. Payment lifecycle

Proposed Primary-only lifecycle:
- `submitted`: evidence received; contributes zero available funds.
- `under_review`: being verified; contributes zero.
- `verified`: independently verified, but still contributes zero until posted to the appropriate financial source.
- `posted_to_advance`: posted once to Advance Balance; it must not also be counted as a separate verified payment.
- `available_unallocated`: permitted only for no-Credit-Limit calculation and only if not already represented in Advance Balance.
- `reserved`: atomically reserved for one Primary order; unavailable to other orders.
- `allocated`: consumed/allocated according to approved financial policy; unavailable for reuse.
- `reversed` / `failed`: contributes zero; reversal must create a compensating audit/ledger record.

State changes require server-side authorization, actor, timestamp, source reference and append-only event history. Client status updates are prohibited.

## 6. Credit account activation gate

A Primary credit account can become `active` only if:
- Distributor and tenant mapping are valid and active.
- Opening balances are sourced and reconciled.
- Credit Limit NULL-vs-zero semantics are explicit.
- Payment allocation reconciliation has no unresolved duplicate/double-count issue.
- Finance verification is recorded through existing authorized permissions.
- The calculated available amount matches the approved reconciliation.
- Account version and activation event are written atomically.

Until then status is `setup_required` or `suspended`; order reservation RPC must reject it.

## 7. Runtime balance calculation guard

Credit Limit present:
`available = advance_balance + min(unused_credit_balance, max(credit_limit - used_credit, 0))`

Verified payments already posted to Advance Balance are not added again.

Credit Limit absent:
`available = verified_unallocated_online_payments + advance_balance + unused_credit_balance`

Exclude pending, unverified, failed, reversed, reserved, allocated and already-advance-posted payments. All calculations use exact paisa precision.

A requested amount greater than available by even ৳0.01 is rejected. Admin/Finance approval cannot bypass the hard cap.

## 8. Import execution restrictions

When eventually implemented, import must be a dedicated, audited, idempotent server-side operation:
- Dry-run preview first; no writes during preview.
- Explicit approved source batch and hash.
- Transactional batch commit with row-level validation.
- Unique constraints prevent duplicate batch and payment application.
- No overwrite of an active account's balances; corrections use approved compensating ledger entries.
- Full rollback on unexpected failure.
- Read-back reconciliation after commit.
- No client-side direct writes to account, payment, reservation or ledger tables.

This document does not authorize a production import, data migration, account activation or live order processing.

## 9. Blocking accounting definitions

The following must be defined by the business/accounting owner before the import contract can be implemented:
- Exact meaning and source of Advance Balance.
- Exact meaning and source of Unused Credit Balance.
- Exact meaning of Used Credit (issued invoices, delivered invoices, outstanding receivables, or another defined basis).
- Whether verified online payments are always posted to Advance Balance or can remain a separate available balance when no Credit Limit exists.
- Whether a Distributor with a zero Credit Limit is treated as having a Credit Limit (hard cap zero) or as having no Credit Limit. The database must distinguish NULL from 0.
- Who currently owns and verifies the authoritative opening balance/payment report under existing Admin/Finance permissions.
- Opening balance effective date and treatment of in-flight orders/receipts during cutover.

Do not implement assumptions for these items. The Primary Order submission endpoint must remain disabled until they are resolved and opening reconciliation is complete.
