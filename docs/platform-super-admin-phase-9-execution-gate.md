# Phase 9 — Platform Super Admin Foundation: Free-Only Execution Gate

Status: implementation preparation and safety gate; no application, database, or Production changes.

## Purpose

Translate the Phase 8 tenant architecture into the first safe implementation increment without changing existing T.K Food data, login behavior, reporting scopes, or live permissions.

## Current execution findings

- The repository has Supabase migration files, but the live database migration ledger is materially out of sync with repository history. Existing numbered files must not be replayed or renumbered as a shortcut.
- The Supabase project currently used by the app is Production. It is not an isolated test database.
- No additional free Supabase database/branch is available or approved. A paid branch/project is prohibited.
- The available execution environment does not currently provide the Supabase CLI, Docker, or a local PostgreSQL server. Therefore the supported `supabase migration new` workflow and isolated Postgres/RLS integration tests cannot be run here.
- The repository's package manifest has build and Vitest scripts, but no lockfile was found in the earlier Phase 7 review. Dependency installation/testing must not be represented as verified unless a real run is recorded.

These are execution blockers, not reasons to weaken authorization or apply untested SQL to Production.

## First implementation increment (once a free isolated test target exists)

1. Reconcile the full live schema, policies, functions, triggers, views, grants, and migration ledger against the repository again immediately before implementation.
2. Use the supported Supabase CLI workflow to create a fresh migration. Do not hand-invent a migration filename; do not edit or replay historical migration files.
3. Add only the foundational relations:
   - `platform_admin_memberships`
   - `companies`
   - `concerns`
   - `company_memberships`
   - `concern_memberships`
4. Add strict constraints for immutable company/concern codes and same-company concern membership.
5. Keep platform authority separate from `admin`, `system_admin`, business roles, profile metadata, and customer company membership.
6. Keep all new exposed tables RLS-enabled. Deny public self-service platform-admin grants. Add narrowly scoped authorization only after policy recursion, grants, function ownership, and revocation behavior are tested.
7. Do not add tenant IDs to existing sales/stock/report rows or backfill legacy data in this first increment.
8. Test two separate companies and multiple concerns with distinct users, including negative cross-tenant SELECT/INSERT/UPDATE/DELETE tests, revoked memberships, stale JWT behavior, and unauthenticated/anonymous sessions.
9. Run Supabase security advisors and the existing app build/unit tests. Record exact run links and results.
10. Only after the isolated tests pass, submit a migration PR for review. Production application is a separate gated step and requires an explicit rollout plan.

## Identity bootstrap requirement

The initial Platform Super Admin grant must be tied to a verified existing Auth user UUID. Do not infer the owner from an email address, display name, existing `admin` role, or browser state. Before the bootstrap migration is prepared, obtain the intended account's exact Auth user UUID through a read-only, authenticated check. Never request or store a password, OTP, recovery code, or service-role key in chat or repository files.

## Data and behavior preservation

- Do not automatically map current T.K Food records into a guessed Company or Concern.
- Do not alter existing user roles or reporting scopes (SO own, ASM assigned Area, RSM assigned Region, AGM assigned Zone, PM/Head of Sales same as MIS).
- Do not touch sales, approvals, targets, calendars, SKU/stock, supply chain, audit history, or Market Return.
- No migration is to be applied to Production during this phase.

## Free-only rule

No paid Supabase project/branch, paid runner, external subscription, or new billable service. If a safe isolated database cannot be run within the existing free resources, stop before database changes and report the blocker. Do not ask the owner to pay.

## Exit criteria

Phase 9 is ready to move into implementation only when:
- a genuinely isolated, zero-additional-cost PostgreSQL/Supabase test target is available;
- the Supabase CLI workflow can create and validate a new migration;
- the exact intended Platform Super Admin Auth UUID is verified read-only;
- cross-tenant authorization tests can be executed and evidenced.

This document is a preparation gate only. It does not claim that Platform Super Admin or multi-company tenancy is implemented or live.


## Phase 9 CI verification update — 2026-12-23

The documentation-only Phase 9 gate was merged in PR #201 (merge commit `5298a93cd7b7a382cf51b133a53bce6894b5042b`). The following GitHub-hosted Actions runs associated with that merge commit completed successfully:

- Web Build #754: npm install, npm test, and npm run build all succeeded — https://github.com/perves90-crypto/Self-Monitoring-Sheet/actions/runs/51300394690
- Deploy Web Preview #385: build, tests, Pages artifact upload, and deployment job all succeeded — https://github.com/perves90-crypto/Self-Monitoring-Sheet/actions/runs/51300395099
- Web Build #1382: dependency install, TypeScript/Vite build, and unit tests all succeeded — https://github.com/perves90-crypto/Self-Monitoring-Sheet/actions/runs/51300394707

This verifies the existing web application build and unit-test pipeline on the documentation merge. It does **not** verify PostgreSQL migrations, Supabase Auth, RLS policies, tenant isolation, or a new runtime feature.

A fresh read-only Supabase inventory still shows exactly one project (`self-monitoring-sheet`) and zero development branches. The single project is the live app's Production database. No free isolated Supabase target is currently available through the connected account. No branch/project was created, and no Production SQL was executed.

The CI success therefore clears the web-build/test check only. The database authorization implementation remains blocked on a genuinely isolated zero-additional-cost PostgreSQL/Supabase test target and a verified Auth UUID for the intended Platform Super Admin account.
