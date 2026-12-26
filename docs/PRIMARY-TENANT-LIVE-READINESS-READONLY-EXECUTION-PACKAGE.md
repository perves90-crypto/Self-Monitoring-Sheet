# Primary Tenant & Organization — Read-only Live Readiness Execution Package

Date: 2026-12-26
Branch: `feature/ims-reminder-voice-alert`
Status: PREPARED — NOT EXECUTED — NO LIVE DATABASE RESULTS

## 1. Purpose and safety boundary

This package provides an ordered, read-only procedure for checking the actual target Supabase schema, migration history and Primary authorization source rows before any Submit authorization work proceeds.

**Nothing in this package authorizes or performs a migration, repair, permission grant, reservation, financial posting, deployment or production release.** Do not run any `supabase/migrations/*.sql` or `supabase/drafts/*.sql` migration candidate as part of this package.

No database was connected or queried while preparing this package.

## 2. Before connecting

1. Identify the exact Supabase project and environment (development, staging or production) from the project's trusted records. Do not infer it from a browser tab or a copied URL.
2. Confirm the project owner has authorized a read-only inspection of that environment.
3. Use a dedicated database role that has SELECT/catalog visibility only. Do not use the `service_role`, a service-role key, an owner credential or an account with write privileges.
4. Prefer a direct PostgreSQL connection using a locally protected connection string. Never paste a database password, access token, service-role key or full connection URI into chat, GitHub, a SQL file or a screenshot.
5. Keep the target project reference, environment name, operator, date/time (Asia/Dhaka) and role name in the private audit record. Do not publish credentials or sensitive row-level personal data.
6. If a read-only role cannot inspect required catalogs/tables, stop and request a least-privilege grant from the project owner. Do not temporarily elevate the audit account.

## 3. Verify migration history without applying migrations

From a trusted local checkout of this repository, first confirm the intended branch and project link. Then use the Supabase CLI's migration-list command to compare local and remote migration history:

```bash
git status --short --branch
git branch --show-current
supabase migration list --linked
```

The migration-list command is an inspection step; do not run `supabase db push`, `supabase migration up`, `supabase db reset`, `supabase link` to a different project, or any command that applies/repairs schema.

Record the local and remote migration identifiers exactly as shown. In particular, confirm whether the target has the tenant, Phase 31B and Depot foundation migrations referenced by the audits. A local file existing in GitHub does not prove it was applied remotely. If the CLI cannot establish the linked target unambiguously, stop; do not guess the project.

## 4. SQL execution protocol

Run the catalog preflight first, using a PostgreSQL client connected as the read-only role. Each SQL file should be executed as a separate read-only transaction:

```sql
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
-- Paste the contents of exactly one approved read-only audit SQL file here.
ROLLBACK;
```

If the client or SQL editor does not support a read-only transaction, do not run the scripts there. Do not convert a failure into a write-capable session.

### Required execution order

| Step | File | Purpose | Stop condition |
|---|---|---|---|
| 1 | `supabase/drafts/primary-company-concern-org-depot-schema-preflight.sql` | Catalog: relations, columns, constraints, foreign keys, indexes and migration-table shape | Any schema mismatch, ambiguous duplicate relation, or missing required catalog evidence |
| 2 | `supabase/drafts/primary-distributor-tenant-schema-preflight.sql` | Required Distributor, tenant, membership, role, profile and org columns | Any required column missing or unexpected type/schema |
| 3 | `supabase/drafts/primary-distributor-dbpoint-depot-consistency-audit.sql` | Distributor / canonical DB Point / hierarchy / assigned Depot row consistency | Any finding, or Phase 31B tenant columns absent |
| 4 | `supabase/drafts/primary-distributor-membership-operational-role-audit.sql` | Distributor tenant membership and operational role alignment | Any mismatch, duplicate active assignment, or prerequisite mismatch |
| 5 | `supabase/drafts/primary-employee-operational-role-scope-audit.sql` | SO / ASM / RSM and other active employee role/scope consistency | Any issue code; SO semantics and role aliases still require owner review |
| 6 | `supabase/drafts/primary-distributor-tenant-readiness-dry-run.sql` | Consolidated per-Distributor readiness result | Any BLOCKED row, REVIEW REQUIRED state, or incomplete Distributor population |

Do not skip a failed prerequisite. Do not edit a query against a different schema by guessing column names. Capture the exact catalog output and prepare a reviewed target-specific query only after the actual schema is understood.

## 5. Interpreting results

- **READY / NO_OBVIOUS_CONFLICT** means only that the specific query predicates found no issue. It is not a permission grant or a complete security certification.
- **BLOCKED** means the affected account or gate must remain unavailable for Primary Submit.
- **REVIEW REQUIRED** means the result is ambiguous or needs an owner decision; it is not equivalent to READY.
- **Zero rows** is not proof that there are no accounts, assignments, or issues. Confirm the population and query scope independently.
- A schema preflight success is not proof that a migration was applied through the expected migration process. Compare remote migration history separately.
- Repository SQL assumptions must be compared with the exact target schema before running any row-level audit.

## 6. Required evidence record

For each step, record:
- Environment label and verified project reference (keep credentials private).
- Read-only database role and confirmation that the transaction is read-only.
- Query file path and Git commit/ref used.
- Execution timestamp in Asia/Dhaka.
- Row counts and aggregate issue counts.
- Exact issue codes and affected stable IDs in a restricted audit record.
- Migration identifiers reported locally and remotely.
- Operator and independent reviewer sign-off.

Do not upload raw personal data, phone numbers, credentials, payment details or full account exports to GitHub. Share only sanitized aggregate outcomes for follow-up design.

## 7. What this package does not authorize

- No applying tenant/Phase 31B or other migrations.
- No changing Distributor/Location tenant values.
- No creating or backfilling `user_concern_memberships`.
- No changing SO/ASM/RSM role aliases or assignments.
- No activating Primary permission grants or Submit RPC.
- No Depot reservation, stock movement or dispatch.
- No credit, advance balance, payment or financial ledger writes.
- No change to existing Supply Chain workflows.
- No Production deployment or release.

## 8. Exit criteria

The live-readiness audit is complete only after the owner/reviewer confirms:
1. Correct target environment and remote migration history.
2. Exact target catalog compatibility.
3. Full Distributor population and all row-audit outputs accounted for.
4. Every issue resolved only through an approved source and separately authorized change.
5. Employee role aliases, SO scope semantics and assignment cardinality explicitly approved.
6. Depot writers and shared locking protocol inventoried beyond repository-only evidence.
7. Authoritative financial balance/payment source reconciled independently.

Until these criteria are met, Primary Order Submit remains **NOT READY**.

## 9. Preparation verification

This package is documentation-only. Its referenced SQL files are read-only drafts, but they have not been executed against PostgreSQL/Supabase. No live readiness result, test pass, data repair or deployment is claimed.
