# Primary Finance Test Infrastructure Compatibility Audit

Date: 2026-12-27
Branch: feature/ims-reminder-voice-alert
Status: read-only repository audit; no files changed by this audit; no workflow dispatched.

## 1. Executive result

**Compatibility: PARTIAL.** The repository already has a Vite/TypeScript/Vitest test stack and a GitHub Actions PostgreSQL 16 service pattern that can inform a future disposable Primary Finance suite. A separate Primary Finance runner is not yet safe to implement because dependency reproducibility is incomplete and the current Web Build is failing on a pre-existing TypeScript error in the Finance comparison helper.

No package scripts, dependencies, lockfiles, Docker configuration, workflows, migrations or application files were changed.

## 2. Package and dependency findings

Inspected `package.json` at the audited branch:
- package: `self-monitoring-system`, private ESM application.
- scripts: `dev`, `build` (`tsc -b && vite build`), `preview`, `test` (`vitest run`).
- Runtime stack includes React 18, Vite 6, TypeScript 5.7, Supabase JS and SheetJS.
- Test framework: Vitest 5.1.2 in devDependencies.
- No PostgreSQL driver or test database library is declared in package.json.

Repository root listing contains no `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock` or npm shrinkwrap file. Current Web Build and Pages workflows use `npm install`; without a committed lockfile the dependency graph is not reproducible/locked across runs. The dependency audit workflow creates a package lock only in the ephemeral runner using `npm install --package-lock-only --ignore-scripts`; it does not commit that lockfile.

Recommendation: before adding any new test tooling, choose the repository's package manager and commit its lockfile under a separately reviewed change. For npm, use `npm ci` in CI after the lockfile is committed. Do not add a new dependency for the Primary Finance harness until the current native PostgreSQL service pattern has been evaluated.

## 3. Existing CI workflow compatibility

### Web Build
File: `.github/workflows/build.yml`
- Runs on push to all branches, PR to main, and manual dispatch.
- Node.js 24.
- Runs `npm install`, `npm run build`, then `npm test`.
- Build step precedes unit tests; TypeScript/Vite failure skips tests.
- Workflow injects VITE Supabase URL and anon key as build environment secrets. A new Finance database test job should not inherit these secrets.

### Dependency Security Audit
File: `.github/workflows/dependency-security-audit.yml`
- Node.js 24.
- Resolves dependencies without committing a lockfile; runs npm audit.
- Recent run completed successfully, but that is not evidence that application build/tests pass.

### Existing isolated PostgreSQL workflow
File: `.github/workflows/ims-migration-sql-parse.yml`
- Uses GitHub Actions service container `postgres:16`, a local job-network database, health check and `psql`.
- Bootstraps a minimal schema, applies IMS migrations and runs SQL contracts.
- This is a useful repository-native pattern for disposable PostgreSQL tests.
- It is IMS-specific: it applies IMS bootstrap/migrations and is path-filtered to IMS files. It must not be reused as a Primary Finance runner or modified to apply Finance schema without a distinct test-only fixture and separate workflow.
- It demonstrates that a separate PostgreSQL service can be used without connecting to Supabase; it does not prove the proposed Primary Finance schema is executable.

### Other workflows
- Founder migration parser uses pinned `pglast==7.25` for static SQL parsing only.
- Pages deployment is restricted to main push/manual dispatch and includes Pages deployment permissions. Primary Finance test design must not be coupled to this deployment workflow.
- Android APK workflow is separate; this audit does not alter or trigger release behavior.

## 4. Live CI evidence and blocking build issue

Inspected GitHub Actions runs and fetched job logs:
- Web Build for commit `3f81b77c3c84e2f453e01b1d7c8f970f8825014e` failed in `TypeScript and Vite build`.
- Job log identifies:
  `src/domain/primaryFinanceComparison.ts(112,21): error TS18047: 'limit' is possibly 'null'.`
  `src/domain/primaryFinanceComparison.ts(112,36): error TS18047: 'limit' is possibly 'null'.`
- The relevant code narrows `row.creditLimit`, but TypeScript does not infer that the separately stored `limit` variable is non-null at the subsequent comparison. This requires a type-safe local correction and regression test before a passing build can be expected.
- The Web Build for commit `eb0bfb9942b46919171132c0a1b293a8496bf1d7` also failed at the TypeScript/Vite build step; no claim is made about its exact error because its log was not inspected here.
- For the latest commit `a6f7a4668651e1528b850b5169d71232386f7f82`, Web Build and Android APK Build were still in progress at the time of the final status query; Dependency Security Audit completed successfully. Their final outcomes are not asserted here.
- The failed Web Build skipped the subsequent `npm test` step. Therefore these runs do not establish Vitest status.

The Finance helper error is a real build blocker, not a compatibility issue caused by the proposed synthetic harness. This audit does not patch it because the promised scope was read-only compatibility review.

## 5. Compatibility decision for the future Primary Finance harness

Recommended architecture:
1. Keep Finance harness in a dedicated path such as `tests/primary-finance/`, outside `supabase/migrations`.
2. Use a separate GitHub Actions job with `postgres:16` service and no Supabase environment secrets.
3. Use `psql` and SQL assertions initially; no additional Node PostgreSQL dependency is necessary unless a concrete test requirement demands one.
4. Add a strict synthetic-only bootstrap and deterministic fake tenant fixtures.
5. Run only test fixture SQL and synthetic assertions; never apply production migrations or use real tenant/payment data.
6. Keep Finance suite path filters isolated to its own fixture/test paths and workflow.
7. Preserve the existing application build/test workflow independently.
8. Require a committed package lock and resolve the current TypeScript build error before claiming CI is green.

## 6. Findings and severity

| ID | Severity | Finding | Required action |
|---|---|---|---|
| COMP-01 | High | No committed package lockfile; CI uses npm install | Select package manager, commit lockfile, move CI to deterministic install |
| COMP-02 | High | Current Web Build fails on nullable `limit` at Finance comparison line 112 | Type-safe fix and regression test; rerun build |
| COMP-03 | Medium | Existing PostgreSQL 16 workflow is IMS-specific | Create a separate Finance-only disposable workflow |
| COMP-04 | Medium | Existing build workflow injects Supabase URL/anon key | Ensure Finance DB job receives no Supabase secrets |
| COMP-05 | Low | Web Build runs unit tests only after build; build failure skips tests | Consider independent test job after dependency reproducibility is fixed |
| COMP-06 | Medium | No declared PostgreSQL driver in package | Prefer native `psql` service pattern initially; avoid unnecessary dependency |

## 7. Current status

- Repository package/scripts inspected: yes.
- Root lockfile presence checked: yes; none found.
- Relevant workflow files inspected: yes.
- Existing PostgreSQL 16 CI pattern identified: yes.
- Web Build logs inspected: yes; confirmed TypeScript failure.
- Latest Web/APK run final status: pending at last query.
- Package/dependency/workflow changes: none.
- Test runner implemented: no.
- PostgreSQL instance created: no.
- SQL executed: no.
- Supabase or Production accessed/changed: no.
- Deployment: no.

**Gate: COMPATIBILITY REVIEW COMPLETE; IMPLEMENTATION BLOCKED UNTIL LOCKFILE AND BUILD ERROR ARE ADDRESSED.**
