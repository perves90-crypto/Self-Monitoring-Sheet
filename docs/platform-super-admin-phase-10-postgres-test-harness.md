# Phase 10 — Free PostgreSQL Tenant Test Harness

## Purpose

Provide a disposable PostgreSQL 17 environment on GitHub-hosted runners so database-level tenant-isolation contracts can be exercised without creating a Supabase branch/project or connecting to Production.

## What was added

- `.github/workflows/postgres-tenant-harness.yml`: a manually runnable workflow and a pull-request check scoped to the harness files.
- `supabase/tests/tenant_rls_harness.sql`: a synthetic two-company fixture that checks PostgreSQL RLS for Company A, Company B, and an authenticated user with no company membership.

The workflow starts an ephemeral PostgreSQL 17 service container, runs the fixture, and discards the service when the job ends. It uses no Supabase credentials, production secrets, database URL, or application data.

## Safety boundaries

- This fixture is a test of PostgreSQL RLS mechanics, **not** proof that the application's future tenant policies are correct.
- It does not apply any file under `supabase/migrations`.
- It does not read or write the live Supabase project.
- No Supabase branch/project is created.
- The repository is public; GitHub-hosted standard runners are used for this public repository workflow. No paid database or external service is provisioned.

## Required next validation

After this harness passes, the next stage must add tests against the actual proposed tenant schema and policies, including Platform Super Admin separation, Company Admin isolation, Concern Admin membership, legacy/unassigned records, service-role Edge Function filtering, and existing SO/ASM/RSM/AGM/MIS/PM/Head of Sales scope rules. Those tests must run before any production migration is considered.
