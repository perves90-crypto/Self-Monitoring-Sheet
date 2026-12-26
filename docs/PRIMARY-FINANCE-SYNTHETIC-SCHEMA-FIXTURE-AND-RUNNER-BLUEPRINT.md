# Primary Finance — Synthetic Schema Fixture & Automated Test Runner Blueprint

Date: 2026-12-27
Branch: feature/ims-reminder-voice-alert
Status: design only; no executable fixture or runner; no database created.

## 1. Objective and hard isolation boundary

Define how a future disposable PostgreSQL test harness will instantiate a synthetic-only representation of the revised Primary Finance schema, run referential-integrity/security/concurrency tests, retain evidence, and destroy the environment.

This blueprint is not a Supabase migration, not a production schema, and not permission to connect to any shared database. The test harness must have no Supabase URL, service-role key, production connection string, or network route to Supabase.

## 2. Proposed repository layout

| Path | Responsibility | Current status |
|---|---|---|
| tests/primary-finance/README.md | Safety, prerequisites, commands and cleanup | Proposed |
| tests/primary-finance/fixture/00_extensions.sql | Only approved test extensions, if required | Not created |
| tests/primary-finance/fixture/01_tenant_master.sql | Synthetic tenant and Distributor master tables | Not created |
| tests/primary-finance/fixture/02_finance_schema.sql | Synthetic Finance entities and composite keys | Not created |
| tests/primary-finance/fixture/03_constraints.sql | FKs, unique/check constraints and child indexes | Not created |
| tests/primary-finance/fixture/04_test_only_routines.sql | Minimal routines for atomicity/concurrency simulation | Not created |
| tests/primary-finance/seed/01_synthetic_seed.sql | Deterministic fake tenants, Distributors and records | Not created |
| tests/primary-finance/assertions/ | Catalog, FK, tenant, immutability and accounting assertions | Not created |
| tests/primary-finance/concurrency/ | Two-session race scripts | Not created |
| tests/primary-finance/runner/ | Local runner and evidence capture | Not created |
| tests/primary-finance/evidence/ | Local-only test output; never commit secrets/data | Not created |

Do not place this test fixture under supabase/migrations. It must remain clearly separate from deployable schema.

## 3. Synthetic schema fixture composition

### 3.1 Test-only master layer
Create artificial Company, Concern, Distributor and Location relations solely to satisfy tenant composite keys. Use deterministic UUIDs and names such as TEST-ONLY-COMPANY-A and TEST-ONLY-DB-A1. No real company, Distributor, user or organization record may be copied.

The fixture should enforce tenant identity and canonical composite uniqueness, but must not pretend to prove that the real application's live master schema has the same columns or keys. That requires a separate read-only live-schema audit and approved mapping.

### 3.2 Finance layer
Represent the logical relations from the revised blueprint:
- source_batches and source_records
- candidate_batches and candidate lifecycle events
- distributor_mapping_snapshots and candidate_distributor_rows
- payment_evidence, payment_evidence_events and payment_allocations
- reconciliation_runs, reconciliation_exceptions and reconciliation_exception_events
- finance_approval_reviews, finance_approval_events and finance_approval_idempotency

The fixture must implement only the relationships needed to exercise the reviewed contracts. Every table and routine must be marked test-only in comments and metadata.

### 3.3 Constraint layer
- Add parent composite UNIQUE keys before child FKs.
- Add child-side indexes in exact FK column order.
- Use RESTRICT/NO ACTION for immutable evidence lineage.
- No cascading deletes.
- Add checks for nonnegative integer paisa and positive row sequence where specified.
- Do not invent Finance maximum amounts, currencies, row-count caps, or rounding policy. Keep those as required configuration inputs; runner should refuse to start if unresolved.
- Add cross-row invariants only through test-only routines that mirror the documented lock/atomicity contract. Do not claim a declarative CHECK can enforce aggregate allocations or mapping completeness.

### 3.4 Test-only routines
Routines may be added only inside the disposable database to model:
- candidate finalization and one-way freeze
- payment status transition plus event append in one transaction
- payment allocation under a payment-row lock
- approval decision serialization and idempotency
- immutable event insertion rules

These are harness models, not production-ready SECURITY DEFINER functions. Their behavior must not be copied into application migrations without separate authorization and security review.

## 4. Runner architecture

Use a local shell entrypoint plus a small test coordinator (language/tooling to be selected after checking repository package scripts and available PostgreSQL tooling). Do not assume a specific test framework or add dependencies without inspecting the project first.

Required stages:
1. Environment guard: require an explicit disposable-test flag and a local-only database endpoint; reject Supabase hostnames, non-loopback hosts and connection strings containing production markers.
2. Start an isolated PostgreSQL container with no published external port unless the runner needs a loopback-only port.
3. Wait for database readiness with a bounded timeout.
4. Record PostgreSQL version, database name, timezone, collation and extension list.
5. Apply fixture files in deterministic lexical order.
6. Seed deterministic synthetic data.
7. Run catalog assertions and all sequential test layers.
8. Run concurrency tests with independent sessions and explicit synchronization barriers.
9. Export machine-readable JSON plus human-readable Markdown summary, including failed/not-run cases.
10. Stop and destroy the container and ephemeral volume even after failure; preserve only sanitized evidence artifacts.

The runner must fail closed if Docker/PostgreSQL is missing, the target is not demonstrably local and disposable, any required policy input is unset, or cleanup cannot be confirmed.

## 5. Runner command contract (proposed, not implemented)

Future interface:
- `pnpm primary-finance:test:preflight` — inspect environment only; no database write.
- `pnpm primary-finance:test:up` — create disposable container.
- `pnpm primary-finance:test:fixture` — apply test-only fixture and synthetic seed.
- `pnpm primary-finance:test:run` — execute sequential and concurrency suites.
- `pnpm primary-finance:test:report` — render retained evidence.
- `pnpm primary-finance:test:down` — destroy container and volume.
- `pnpm primary-finance:test:all` — guarded orchestration with unconditional cleanup.

These names are proposals only. Do not add package scripts until package.json and repository CI conventions have been inspected and the user approves implementing the runner.

## 6. Environment and secret policy

Allowed:
- local loopback connection to a disposable container
- generated synthetic UUIDs and fake payment references
- ephemeral database password generated at runtime and never committed
- sanitized test logs

Forbidden:
- SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, production database URLs
- shared staging database, Supabase local project connected to remote services
- real customer/Distributor/payment records
- real payment provider webhooks or credentials
- upload of evidence containing secrets or personal data

The runner should scan environment variable names and target hostname before opening a connection. It must not print full connection strings or credentials in logs.

## 7. CI policy

Initial execution should be local-only in an isolated disposable environment. A future CI job may run only after:
- runner and fixture are implemented and reviewed;
- CI service networking is isolated;
- no repository secrets or Supabase credentials are available to the job;
- test evidence is retained without sensitive values;
- container cleanup is verified.

Do not add CI workflow, dependency, package script, Dockerfile or executable SQL as part of this blueprint.

## 8. Evidence and reporting contract

Each run should emit:
- run ID, commit SHA, schema fixture hash and test suite hash
- PostgreSQL version, OS/container image digest, timezone and collation
- test ID, requirement/finding ID, expected result, actual result
- SQLSTATE or routine error code
- session IDs and transaction outcomes for race tests
- invariant query results and before/after row counts
- pass/fail/blocked/not-run classification
- cleanup result and timestamp

A test is PASS only when it was executed and evidence supports the expected outcome. Design review or static source inspection is not a test execution.

## 9. Build sequence after approval

1. Inspect package.json, lockfile, CI workflows and available container tooling.
2. Implement environment guard and cleanup first; test rejection against fake remote connection strings without connecting.
3. Create test-only master fixture.
4. Create Finance fixture and composite constraints.
5. Add deterministic synthetic seed.
6. Add catalog/FK/tenant tests.
7. Add immutability and lifecycle tests.
8. Add payment allocation and approval routines/tests.
9. Add concurrency harness and repeat race tests.
10. Add evidence reporter and local operator instructions.
11. Independent review; only then consider isolated CI.

## 10. Current gate

- Blueprint authored: yes.
- Repository package/CI inspected for implementation: no.
- Executable schema fixture created: no.
- Runner or package scripts created: no.
- Docker/PostgreSQL instance created: no.
- SQL executed: no.
- Tests executed: no.
- Supabase/Production accessed or changed: no.

**Gate: DESIGN COMPLETE; IMPLEMENTATION NOT STARTED; NOT READY FOR MIGRATION OR DEPLOYMENT.**
