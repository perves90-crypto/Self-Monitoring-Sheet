# Primary Finance Reconciliation Exception Report

Date: 2026-12-26
Status: read-only report projection authored; no Finance source records imported or changed.

## Purpose

Convert the Primary Finance source-vs-candidate comparison into an actionable exception list. Each exception identifies a Distributor (where possible), DB Code, affected field, Finance source value, candidate value, exact candidate-minus-source variance and severity.

## Severity

- Critical: invalid row, missing/extra Distributor, or batch-level validation error.
- High: identity or available-capacity mismatch; opening-balance field mismatch.
- Medium: Credit Limit or verified-unallocated-payment mismatch.

Every exception blocks import. Severity is for triage only and does not grant override permission.

## Exception codes

- `INVALID_SOURCE_OR_CANDIDATE`
- `DISTRIBUTOR_MISSING_FROM_CANDIDATE`
- `UNEXPECTED_DISTRIBUTOR_IN_CANDIDATE`
- `IDENTITY_MISMATCH`
- `CREDIT_LIMIT_MISMATCH`
- `OPENING_BALANCE_MISMATCH`
- `ONLINE_PAYMENT_MISMATCH`
- `AVAILABLE_CAPACITY_MISMATCH`
- `BATCH_VALIDATION_ERROR`

Variance is candidate minus Finance source in BDT, formatted to two decimals. Non-monetary and absent values have no numeric variance.

## Safety

- Pure transformation of an existing comparison result; no database, file, payment provider or auth calls.
- Every exception has `blocksImport: true`.
- No override workflow or exception-resolution write is implemented.
- Even a zero-exception report returns `importAllowed: false`, `accountsMayActivate: false`, and `writesPerformed: false`. A separate Finance approval and server-side atomic import gate remain mandatory.
- The report does not prove canonical live tenant mapping or source authority.
