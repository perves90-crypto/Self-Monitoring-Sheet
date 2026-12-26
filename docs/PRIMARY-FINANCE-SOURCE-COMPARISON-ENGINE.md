# Primary Finance Source vs Candidate Comparison Engine

Date: 2026-12-26
Status: pure TypeScript comparison engine and contract tests authored; no source data or live balances read.

## Purpose

Compare a Finance-authoritative source batch against a staged candidate opening-balance batch, matched only by the canonical Company + Concern + Distributor IDs. It produces a per-Distributor variance report and batch totals. It is a read-only calculation, not a database integration or approval.

## Compared fields

- DB Code and Company / Concern identity cross-checks.
- Credit Limit, preserving NULL (no formal limit) versus 0.00 (formal zero limit).
- Advance Balance, Unused Credit Balance and Used Credit.
- Verified, unallocated online payments that are not already included in Advance Balance.
- Calculated Available Capacity.

## Capacity calculation

Formal Credit Limit (including zero):
`Advance Balance + min(Unused Credit Balance, max(Credit Limit - Used Credit, 0))`

No formal Credit Limit (NULL):
`Advance Balance + Unused Credit Balance + Verified Unallocated Online Payments`

Amounts are parsed as exact integer paisa from decimal BDT strings. A one-paisa difference is reported as a mismatch.

## Row outcomes

- `matched`: all compared fields and capacity match.
- `mismatch`: at least one field/capacity differs.
- `missing_candidate`: Finance source has a Distributor absent from candidate batch.
- `extra_candidate`: candidate contains a Distributor absent from source batch.
- `invalid`: malformed amounts, invalid capacity, or duplicate/invalid identity data.

Batch status is `reconciled` only when every row matches and there are no batch validation errors. Otherwise it is `mismatch` or `invalid`.

## Safety boundaries

- No DB reads or writes, account activation, payment verification or order submission.
- No identity is inferred from DB Code alone.
- This pure engine cannot prove that Company/Concern/Distributor IDs are canonical or active; live server-side mapping audit remains mandatory.
- Payment status and `alreadyIncludedInAdvance` must be resolved by the upstream controlled intake validator. The comparison input includes only the verified unallocated amount; do not derive it from an arbitrary client CSV.
- It does not authenticate Finance approval or replace the atomic import gate.
- A reconciled comparison is a prerequisite report only, not authorization to import or activate.

## Tests authored

The Vitest contract covers exact match, per-field variance, NULL-vs-zero Credit Limit, missing/extra Distributor rows, duplicate identities, malformed decimal precision and one-paisa mismatch. Tests have not been run in this task.
