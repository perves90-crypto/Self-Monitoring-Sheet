# Model B — Disposable PostgreSQL Test and Rollback Runbook

Date: 2026-12-27
Status: TEST HARNESS PREPARED; NOT EXECUTED
Target: throwaway PostgreSQL database only

## Files

- Contract test: `supabase/tests/model_b_tenant_integrity_contract.sql`
- Implementation blueprint: `docs/PRIMARY-ORG-TENANT-MAPPING-MODEL-B-MIGRATION-AND-PROVISIONING-BLUEPRINT.md`

## Important distinction

The SQL file is an isolated contract harness. It creates a temporary `model_b_test` schema with representative constraints and membership validation, exercises positive/negative cases, then rolls the entire transaction back. It does **not** apply or test a real application migration, does not connect to Supabase, and does not prove the current repository migrations are deployable.

The harness intentionally tests the central invariant: every organization unit and its parent share the exact Company/Concern pair, and an operational scope requires active membership in that exact pair.

## Disposable execution procedure

1. Create a new throwaway PostgreSQL database. Do not point the test runner at Production, staging, or a developer database containing useful data.
2. Record the database name, PostgreSQL version, creation time and operator.
3. Confirm the database contains no application data and no production credentials.
4. Execute only `supabase/tests/model_b_tenant_integrity_contract.sql`.
5. Capture the complete output and exit status. Expected outcome: script completes without an exception; the final transaction rollback removes the `model_b_test` schema and all fixture rows.
6. Confirm with a separate catalog query that schema `model_b_test` does not exist.
7. Destroy the throwaway database after preserving the test log.

Do not edit the test to point at `public` tables. Do not add application migrations to this run until a separate migration-test fixture is authored and reviewed.

## Contract cases in current harness

| Case | Expected |
|---|---|
| B01 valid Zone and same-tenant descendants | Accepted |
| B02 cross-tenant parent/child | Rejected by composite FK |
| B03 Concern paired with wrong Company | Rejected by composite FK |
| B04 Zone with parent | Rejected |
| B05 parentless non-root unit | Rejected |
| B06 exact active membership + matching scope | Accepted |
| B07 membership in another Concern | Rejected |
| B08 inactive membership | Rejected |
| R01 whole test transaction rollback | No test schema remains |

## Required additional tests before any real migration

The contract harness is deliberately not the full migration test suite. A later migration-specific disposable fixture must cover:

- Empty and populated legacy hierarchy upgrade paths.
- Nullable-column upgrade with zero unintended data changes.
- Approved mapping manifest only; missing/ambiguous roots blocked.
- Recursive backfill and conflicting pre-existing tenant IDs.
- Invalid unit-type parent relationships and cycle attempts.
- Concurrent parent/tenant changes and scope creation.
- RLS reads for users with one and multiple Concern memberships.
- Distributor Location, canonical DB Point, Division/Region/Area chain and same-tenant active Depot.
- Provisioning idempotency, Auth-user partial failure, retry and compensation.
- Function ownership, fixed `search_path`, EXECUTE grants and service-role boundary.
- Upgrade from the exact current migration baseline and downgrade/forward-recovery behavior.

## Rollback strategy

### Before migration
- No rollback is needed: only the disposable database is affected.
- If the harness fails, preserve logs, drop the disposable database and fix the harness in a new commit.

### For a future staging migration (requires separate approval)
- Take and verify a recoverable backup/snapshot.
- Record exact migration versions and checksums.
- Prefer forward-fix for additive schema changes once application writes depend on them.
- Before any tenant backfill, export a signed/approved mapping manifest and before-image of every affected row.
- If validation fails before application adoption, stop rollout and restore the disposable/staging snapshot; do not run ad-hoc reverse SQL.
- If a partially applied backfill is found, stop all tenant-sensitive writes, preserve audit evidence, compare before/after images and use a reviewed, deterministic repair script.
- Never drop Company/Concern columns or constraints while deployed code or data depends on them.
- Production requires its own explicit approval and tested recovery plan.

## Current result

- Harness committed: yes.
- Harness executed: no.
- PostgreSQL version tested: none.
- Actual application migration tested: no migration exists yet.
- Supabase staging/Production touched: no.
- Rollback verified in a running database: no; transaction-level rollback is encoded but still needs execution in a disposable DB.
