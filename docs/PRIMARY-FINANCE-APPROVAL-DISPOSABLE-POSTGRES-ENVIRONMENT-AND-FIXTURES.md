# Primary Finance Approval — Disposable PostgreSQL Environment & Synthetic Fixture Design

Date: 2026-12-27  
Branch: `feature/ims-reminder-voice-alert`  
Status: environment/fixture design only / no database created or connected

## 1. Purpose and safety boundary

Prepare an isolated PostgreSQL environment for future executable tests of the Primary Finance approval review RPC. All fixture identities and values below are synthetic. They must never be copied into Production or used as real Distributor/accounting records.

This artifact does not create a Supabase project, database, schema, user, permission or financial record. No credentials are requested or stored.

## 2. Environment isolation

Use a disposable local PostgreSQL instance or a dedicated non-production Supabase project only after explicit environment authorization.

Required controls:
- Distinct project/database name visibly marked `primary-finance-approval-test`.
- No Production connection string, Production JWT, service-role key, bank feed or real file.
- Network access restricted to the test runner and authorized developers.
- Synthetic Auth users only; no reused real user UUIDs or email addresses.
- Snapshot/seed reset between test suites.
- Short statement timeout and bounded test data.
- No scheduled jobs, external webhooks, email, payment or storage integrations.
- Test credentials held in local secret storage; never committed to Git.
- Record PostgreSQL version, Supabase platform/version if applicable, migration commit, schema snapshot hash and test-run ID.

If exact candidate migrations are not yet approved, run only schema-independent harness tests. Do not invent missing production table definitions merely to make fixtures pass.

## 3. Synthetic tenant and actor matrix

Use deterministic fixture labels; generate UUIDs at test runtime rather than hard-coding identifiers that could collide with real records.

| Label | Synthetic identity | Tenant | Membership | Exact review permission |
|---|---|---|---|---|
| TENANT-A | Test Company A / Concern A | A | Active | N/A |
| TENANT-B | Test Company B / Concern B | B | Active | N/A |
| ACTOR-APPROVER-A | Synthetic approver | A | Active | Granted only in isolated fixture |
| ACTOR-NO-PERMISSION-A | Synthetic user | A | Active | None |
| ACTOR-INACTIVE-A | Synthetic user | A | Inactive | None |
| ACTOR-APPROVER-B | Synthetic approver | B | Active | Granted only in tenant B |
| ANONYMOUS | No authenticated identity | None | None | None |

Do not map these identities to existing Admin, Finance, RSM, ASM, SO or Distributor users. This test suite does not establish any real user's authority.

## 4. Synthetic Finance batch

Use one synthetic source batch and multiple immutable candidate revisions. Example values are deliberately artificial:

- Currency: BDT.
- Effective date: 2099-01-15 (future test date; never a real cutover date).
- Source batch: `SRC-TEST-A-001`.
- Candidate revision: `CAND-TEST-A-001-R1`.
- Tenant: TENANT-A.
- Source rows: 2.
- Candidate rows: 2.
- Synthetic Distributor labels: `DIST-TEST-A-001`, `DIST-TEST-A-002`.
- Example balances: Advance ৳12,345.67 and ৳0.00; Unused Credit ৳50,000.00 and ৳10,000.00.
- Credit Limit/Used Credit and verified payment allocations must be independently labelled and constructed to avoid double counting.
- Exception count: 0 for the positive case.
- Source, candidate, normalized payload and report hashes: generated from exact fixture bytes/canonical payload during test setup; never hand-author expected hashes.

Create separate altered revisions for changed source bytes, changed candidate bytes, changed normalized payload, changed report, changed effective date, nonzero exceptions, cross-tenant Distributor mapping and stale membership/permission.

These values validate technical behavior only. They do not define the Company's accounting policy, opening balances, credit eligibility or cutover date.

## 5. Fixture lifecycle and test isolation

1. Start from a clean disposable database snapshot.
2. Apply only the exact reviewed test schema/migrations for the current test version.
3. Create synthetic Auth identities and tenant fixtures through the approved test harness.
4. Create source bytes and candidate payload; compute SHA-256 in trusted test setup.
5. Persist immutable source/candidate/report fixtures using the final reviewed storage model.
6. Record baseline row counts for reviews, events, idempotency records and all financial/operational tables.
7. Run one test group in a transaction or reset snapshot between tests.
8. Capture SQLSTATE, response category, transaction ID and before/after row counts.
9. Verify no forbidden side-effect tables changed.
10. Destroy the database and test secrets after evidence export.

Do not run test fixtures against any shared staging or Production environment.

## 6. Required scenario fixture sets

| Fixture set | Mutation | Expected outcome |
|---|---|---|
| CLEAN-A | Tenant A, active membership/permission, matching hashes, clean report | Approve or reject decision may persist |
| NO-PERMISSION | Active member but no exact grant | Denied |
| INACTIVE-MEMBER | Membership inactive | Denied |
| TENANT-MISMATCH | Candidate or Distributor row belongs to B | Denied without leaking B data |
| SOURCE-ALTERED | Source bytes changed after candidate preparation | Hash mismatch |
| CANDIDATE-ALTERED | Candidate payload changed | Hash mismatch |
| REPORT-ALTERED | Reconciliation report changed | Stale evidence |
| EXCEPTIONS | Exception count greater than zero | Denied |
| DATE-ALTERED | Effective date differs | Stale evidence |
| DUPLICATE | Second terminal decision for same candidate revision | Conflict |
| IDEMPOTENT-RETRY | Same actor/key/fingerprint repeated | Original result, no duplicate rows |
| IDEMPOTENCY-CONFLICT | Same actor/key with changed fingerprint | Conflict |
| CONCURRENT | Two independent sessions approve same revision | Exactly one terminal decision |
| ROLLBACK | Force event insert failure after review insert | Neither review nor event persists |
| PERMISSION-RACE | Revoke permission while approval attempts | Transaction serialization/recheck prevents stale grant |
| SIDE-EFFECT | Snapshot ledger/account/import/stock/Supply Chain counts | No change from approval RPC |

## 7. Hash and canonicalization contract

Before tests can be executable, define and version canonicalization:
- character encoding (UTF-8);
- deterministic row ordering by stable business key;
- exact decimal representation for BDT values (integer paisa preferred);
- explicit null representation;
- normalized date/time zone rules;
- Unicode normalization policy;
- exclusion/inclusion of metadata fields;
- canonical JSON or binary serialization version.

Hash the exact source bytes separately from the normalized candidate payload. A report hash must bind the report's underlying snapshot identity, query/code version and result rows, not merely its display text.

Changing canonicalization version invalidates existing candidate review evidence.

## 8. Test evidence package

For every run capture:
- unique run ID and UTC timestamp;
- environment label and PostgreSQL/Supabase version;
- migration commit and schema snapshot hash;
- test code commit and fixture version;
- synthetic actor label and JWT claim summary (never the token);
- test ID, SQLSTATE and stable response category;
- transaction/session IDs for concurrency cases;
- before/after counts for review/event/idempotency tables;
- before/after counts for forbidden financial/operational tables;
- pass/fail result and sanitized log reference.

A test is not passed merely because a fixture was authored or a static source scan succeeded.

## 9. Readiness exit criteria

Environment is ready only when:
- isolation is demonstrated and Production credentials are absent;
- exact schema/migration set is reviewed;
- synthetic Auth and tenant fixtures are repeatable;
- hashes are generated by the test harness;
- positive and negative cases have deterministic expected results;
- two-session concurrency and forced rollback can be executed;
- test evidence can be exported without secrets or personal data.

Approval RPC remains NOT READY until the executable security suite passes on this disposable environment and an independent security review accepts the results. Import, account activation and Production deployment remain separately gated.

## 10. Current verification boundary

This is a design and synthetic-data specification only. No PostgreSQL instance or Supabase project was provisioned. No SQL was executed, no fixtures were inserted, no credentials were accessed, and no tests were run.
