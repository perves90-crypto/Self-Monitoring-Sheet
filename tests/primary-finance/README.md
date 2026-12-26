# Primary Finance disposable PostgreSQL test harness

**Status: safety preflight scaffold only.** No schema fixture, database, test suite or SQL runner exists yet.

## Safety boundary

This harness is for synthetic-only disposable PostgreSQL. Never use a Supabase project, shared staging database, production database, real Distributor/payment data or real provider credentials. Do not set Supabase credentials for this harness.

## Preflight

Run from the repository root:

```bash
bash tests/primary-finance/runner/preflight.sh
```

Required environment:
- `PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE=1`
- `PRIMARY_FINANCE_TEST_DATABASE_URL` pointing to a local database whose database name starts with `primary_finance_test_`

The preflight checks Docker availability and refuses non-loopback hosts or non-test database names. It does not open a database connection, create containers, run SQL or change files.

Example shape only (replace password locally; never commit it):
`postgresql://test_user:local_only_password@127.0.0.1:5432/primary_finance_test_sandbox`

## Not implemented

- PostgreSQL container lifecycle / volume cleanup
- synthetic tenant and Finance schema
- seed data, assertions and concurrency tests
- evidence reporter
- package scripts or CI workflow

These remain blocked pending approved accounting limits/rounding rules, payment allocation semantics, canonical master key mapping and storage/retention policy. The eventual test environment must have no route to Supabase and no Supabase secrets.
