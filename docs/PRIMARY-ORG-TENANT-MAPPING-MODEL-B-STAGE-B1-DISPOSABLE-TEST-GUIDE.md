# Model B Stage B1 — Disposable Contract Test Guide

Status: Test script authored; not executed.

Test file: `supabase/tests/model_b_stage_b1_org_tenant_columns_contract.sql`

## Coverage

| Case | Expected result |
|---|---|
| B1-01 | Existing unmapped org rows remain present, unchanged in business columns, with NULL Company/Concern |
| B1-02 | Both new composite foreign keys exist as NOT VALID |
| B1-03 | A newly mapped same-tenant Zone and Division are accepted |
| B1-04 | Concern paired with the wrong Company is rejected |
| B1-05 | A child referencing a different-tenant parent is rejected |
| B1-06 | Both expected indexes exist and are valid |
| B1-07 | Entire fixture transaction rolls back |

## Run instructions

1. Create a brand-new disposable PostgreSQL database. Never use Production or the connected live Supabase project.
2. Confirm PostgreSQL version and required permission to create schema, tables, indexes and temporary tables.
3. Run the test file using `psql -v ON_ERROR_STOP=1 -f supabase/tests/model_b_stage_b1_org_tenant_columns_contract.sql`.
4. A successful run exits without an uncaught exception. The final ROLLBACK removes the fixture.
5. Confirm no `model_b_b1_fixture` schema remains after the run.

## What this test does not prove

- It is a schema-isolated contract test, not execution of the actual draft against the full application schema.
- It does not verify deployed Supabase catalog state, RLS, application writes, parent unit-type rules, cycle prevention, effective dates, or Distributor / Depot tenant mapping.
- It does not test concurrent writers or performance at production scale.
- It has not been executed in this work session because no disposable PostgreSQL target is connected.

## Gate before migration promotion

Do not move the draft into `supabase/migrations` or apply it to any Supabase environment until:
- This contract script passes in a disposable PostgreSQL database.
- The exact Stage B1 DDL is tested against a disposable clone of the application schema.
- The target catalog confirms the referenced unique constraints and deployed column definitions.
- Legacy inventory and owner-approved Company/Concern mapping policy are complete.
- A separate explicit approval is received for any staging or Production application.
