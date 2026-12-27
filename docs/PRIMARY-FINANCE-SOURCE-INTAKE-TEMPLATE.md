# Primary Finance Source Intake Template

Date: 2026-12-26
Status: template only / no financial data supplied / not an import authorization.

## Purpose

This template standardizes the evidence Finance must provide for a future Primary opening-balance dry-run. It is not a balance register, payment processor, or live import file. Do not populate it with estimates. Use only values extracted from the Finance-approved authoritative source.

## Files

- `docs/templates/primary-finance-source-intake-template.csv` — header-only UTF-8 CSV.
- `src/domain/primaryOpeningBalanceImport.ts` — existing pure local dry-run validator contract.
- `docs/PRIMARY-OPENING-BALANCE-DRY-RUN.md` — existing validation outcomes and controls.

## Grain and row rules

One row represents one Distributor opening-balance source record, optionally joined to one payment record. If a Distributor has multiple online payment references, repeat the opening fields only in a normalized payment-detail file in the actual controlled import design; do not duplicate the Distributor opening row in the current single-file validator. The CSV header is an intake field dictionary, not a promise that the current TypeScript validator directly parses this flat format.

For a batch with no online payment references, leave payment-specific columns empty. A Distributor must appear exactly once in the opening-balance dataset.

## Field dictionary

| Field | Required | Meaning / validation |
|---|---|---|
| batch_id | Yes | Unique Finance-approved batch identifier |
| source_reference | Yes | Exact Finance report/export identifier |
| source_sha256 | Yes | SHA-256 hash of the original source file, 64 hex characters |
| source_record_id | Yes | Stable row ID in the source export |
| distributor_id | Yes | Canonical shared Distributor UUID; never use DB Code as the key |
| db_code | Yes | Human-readable cross-check against Distributor master |
| company_id / concern_id | Yes | Must match the canonical active Distributor and Location mapping |
| effective_date | Yes | ISO date YYYY-MM-DD; agree Bangladesh cutover date |
| currency | Yes | BDT only |
| credit_limit_bdt | Yes | Decimal amount, or literal NULL for no formal limit; 0.00 means formal zero limit |
| advance_balance_bdt | Yes | Reconciled posted Advance Balance |
| unused_credit_balance_bdt | Yes | Reconciled Unused Credit Balance before applying formal remaining-limit cap |
| used_credit_bdt | Yes | Finance-sourced value; accounting definition must be approved |
| provider_key / payment_reference | Conditional | Unique bank/provider and transaction reference |
| payment_amount_bdt | Conditional | Gross amount from bank/provider evidence |
| verified_amount_bdt | Conditional | Independently verified amount, not greater than gross amount |
| payment_status | Conditional | Existing contract states only verified, unallocated payments can be separately available; posted-to-advance amounts must be marked included in Advance Balance |
| verified_by / verified_at | Conditional | Existing authorized verifier identity and timestamp |
| already_included_in_advance | Conditional | Explicit true/false; true excludes the payment from separate available-payment total |
| finance_approval_reference / finance_approver_id / finance_approved_at | Yes before approval gate | Evidence of authorized review; identity/permission must be checked server-side, not trusted from CSV |

## Monetary and status conventions

- Use plain decimal BDT strings with no currency symbols, commas, whitespace, or more than two fractional digits (e.g. `1250.50`).
- Do not use spreadsheet formulas as submitted values.
- Blank Credit Limit is not equivalent to zero. In the eventual normalized dataset, encode no limit explicitly as NULL; preserve 0.00 as a formal zero cap.
- Submitted, under-review, failed, reversed, reserved and allocated payments contribute zero to available funds.
- A payment already posted to Advance Balance must not be separately counted.
- No payment can be both included in Advance Balance and marked available_unallocated.
- Preserve original source file, source hash, source totals, extraction time and reviewer evidence outside this template.

## Required batch-level reconciliation companion

Finance must provide, separately:
1. Source report name, owner, export timestamp, effective date and currency.
2. Declared Distributor row count and unique Distributor count.
3. Sum of Advance Balance, Unused Credit Balance and Used Credit.
4. Sum of verified payment amounts by status and posting/allocation state.
5. List of payment references already included in Advance Balance.
6. Credit Limit total and count of NULL / zero / positive limits.
7. Unmatched DBs, duplicate DBs, duplicate payment references and tenant mismatches.
8. Finance reviewer and approval reference.

## Calculation reminder

For a formal Credit Limit (including 0.00):
`available = advance_balance + min(unused_credit_balance, max(credit_limit - used_credit, 0))`

For no formal Credit Limit (NULL):
`available = advance_balance + unused_credit_balance + verified_unallocated_online_payments`

The second formula excludes payments already represented in Advance Balance and all ineligible statuses. Use integer paisa in the actual validator/server transaction. A one-paisa overspend is rejected.

## Safety / handling

- Do not upload real customer balances or bank references into public GitHub.
- Do not commit a populated CSV, source export, bank statement, customer payment proof or personal data to this repository.
- Transfer real Finance files only through an approved private channel with access controls.
- The template is header-only and contains no customer data.
- The template does not authorize a data import, account activation, Primary order submission, schema migration or production change.
