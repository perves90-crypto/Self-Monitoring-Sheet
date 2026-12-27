# Model B — Distributor Provisioning Two-Session Concurrency Runbook

Date: 2026-12-27
Status: Authored; not executed

## Safety

Use only a throwaway PostgreSQL database. Never run this against production or a shared staging database. The setup script commits a dedicated schema:

`supabase/tests/model_b_distributor_provisioning_concurrency_setup.sql`

The fixture is deliberately isolated and is not the production provisioning implementation.

## 1. Prepare

Run the setup script once:

```sh
psql "$DISPOSABLE_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/model_b_distributor_provisioning_concurrency_setup.sql
```

Open two independent psql sessions, Session A and Session B, connected to that same disposable database.

Use the same key in both sessions: `concurrent-db-create-0001`.

## 2. Race: duplicate idempotency-key claim

In Session A, run and leave the transaction open:

```sql
begin;
select model_b_provision_concurrency.claim(
  (select value from model_b_provision_concurrency.test_ids where label='actor'),
  (select value from model_b_provision_concurrency.test_ids where label='company'),
  (select value from model_b_provision_concurrency.test_ids where label='concern'),
  'concurrent-db-create-0001',
  'canonical-payload-001'
) as request_id;
```

In Session B, run the same transaction and query. The claim should wait on the unique-key conflict while Session A remains uncommitted:

```sql
begin;
select model_b_provision_concurrency.claim(
  (select value from model_b_provision_concurrency.test_ids where label='actor'),
  (select value from model_b_provision_concurrency.test_ids where label='company'),
  (select value from model_b_provision_concurrency.test_ids where label='concern'),
  'concurrent-db-create-0001',
  'canonical-payload-001'
) as request_id;
```

Now commit Session A, then allow Session B to finish. Commit Session B. Both returned UUIDs must be identical, and exactly one request row must exist:

```sql
select count(*) as request_count,
       count(distinct id) as distinct_request_ids
from model_b_provision_concurrency.requests
where idem_key='concurrent-db-create-0001';
```

Expected: `1, 1`.

## 3. Race: concurrent completion

Fetch the shared request ID:

```sql
select id from model_b_provision_concurrency.requests
where idem_key='concurrent-db-create-0001';
```

In Session A:

```sql
begin;
select model_b_provision_concurrency.complete('<REQUEST_UUID>');
```

Before committing A, run the same two statements in Session B. B should wait on the request-row lock. Commit A, then commit B. Both calls must return the same Distributor UUID.

Verify exactly one Distributor and one Location exist:

```sql
select
 (select count(*) from model_b_provision_concurrency.distributors) as distributors,
 (select count(*) from model_b_provision_concurrency.locations) as locations;
```

Expected: `1, 1`.

## 4. Payload mismatch under the same key

```sql
select model_b_provision_concurrency.claim(
  (select value from model_b_provision_concurrency.test_ids where label='actor'),
  (select value from model_b_provision_concurrency.test_ids where label='company'),
  (select value from model_b_provision_concurrency.test_ids where label='concern'),
  'concurrent-db-create-0001',
  'different-canonical-payload'
);
```

Expected: exception `Idempotency key payload conflict`.

## 5. Cleanup

After recording results, remove only the disposable fixture schema:

```sql
drop schema model_b_provision_concurrency cascade;
```

## What this test does not prove

- It tests PostgreSQL unique-key and row-lock behavior for a simplified fixture only.
- It does not exercise Supabase Auth, production RLS, production RPC grants, real membership/scope/role tables, audit log, tenant ancestry, Depot validation or Auth compensation.
- It does not prove the real application's provisioning transaction is atomic.
- Run on the exact PostgreSQL major version used by the target Supabase project before relying on results.
- Record both session transcripts, returned IDs, final row counts and PostgreSQL version.

No migration, function deployment, Auth user creation, staging write or Production change is authorized by this runbook.
