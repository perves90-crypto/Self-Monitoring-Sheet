# Primary Finance disposable PostgreSQL test harness

**Status: infrastructure smoke test only.** The Finance schema fixture, accounting routines, RLS model, seed data and assertion suite are not implemented yet.

## Run the isolated PostgreSQL smoke test

From the repository root:

```bash
PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE=1 bash tests/primary-finance/runner/run-disposable-postgres-smoke.sh
```

The script:
- requires an explicit disposable-test opt-in;
- starts a temporary PostgreSQL 16 container with Docker;
- uses Docker `--network none`, publishes no ports, and stores data only in temporary tmpfs;
- runs a version/readiness check from inside the container;
- removes the container on exit, including failure/interruption.

It does not accept a database URL, connect to Supabase, use project secrets, or access an existing database.

## URL preflight utility

`runner/preflight.sh` is a separate fail-closed validator for a future local-only PostgreSQL endpoint. It performs no connection or SQL. The automated negative/positive URL tests are in `runner/preflight.test.sh`.

## Not implemented

- Finance logical schema executable DDL and canonical master-key FKs
- synthetic Company/Concern/Distributor data
- source/candidate revisions, mapping snapshots and payment allocations
- reconciliation, approval and idempotency routines
- tenant isolation, immutability and concurrency assertions
- evidence reporter and full disposable test runner

These remain gated on verified canonical master keys, authoritative Finance source definitions, Used Credit meaning, payment allocation policy, accounting rounding, and storage/retention decisions. No production or Supabase migration is authorized by this harness.
