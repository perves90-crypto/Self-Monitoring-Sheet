# Primary Finance Approval — Schema Dependency & Migration Preflight

Date: 2026-12-27  
Branch: `feature/ims-reminder-voice-alert`  
Status: read-only preflight authored / NOT executed / implementation blocked

## Purpose

Before implementing the Finance approval RPC, establish what schema and routines actually exist in the selected database. The preflight inventories catalog metadata only. It does not infer canonical Finance sources from table names and does not authorize a migration.

## Files

- `supabase/drafts/primary-finance-approval-schema-dependency-preflight.sql` — SELECT-only catalog inventory.
- This document — execution sequence, dependency matrix and stop conditions.

## Dependency matrix

| Dependency | Evidence required | Current state |
|---|---|---|
| Target identity | Explicit project/ref, environment and database identity | Not verified |
| Migration history | Linked project migration list compared to repository migration files/checksums | Not verified |
| Finance review/event schema | Exact tables, columns, types, constraints, FKs and indexes | Draft only |
| Permission registry | Exact deployed definitions/grants/events schema and grant lifecycle | Draft only; no grants |
| Candidate/source/reconciliation | Canonical source tables, immutable revision IDs and report provenance | Unknown; names intentionally not guessed |
| Tenant membership | Company/Concern and active membership schema, constraints and revocation semantics | Not verified live |
| Actor and approval authority | Existing exact permission key, scope, owner approval and revoke protocol | Unresolved |
| RLS and privileges | RLS/force-RLS, policies, table grants, function execute grants | Not verified live |
| Audit immutability | Trigger/function definitions, owner and UPDATE/DELETE restrictions | Not implemented |
| Hash trust | Immutable source bytes, trusted hashing location, canonicalization version | Unresolved |
| Idempotency | Durable unique key and request fingerprint schema | Design choice pending |
| Disposable test database | Exact schema + synthetic fixtures + independent test sessions | Not provisioned |

## Safe execution sequence

1. Identify the exact non-production target project/ref out of band. Do not put credentials or tokens in GitHub or this file.
2. Confirm the database name and server version from a read-only connection. Stop if the project identity is uncertain.
3. Compare repository migration files with the remote applied migration history using read-only inspection. Do not run migration push/up, reset, relink or repair commands.
4. Connect with a read-only database role and run the SQL preflight in a read-only transaction with a bounded statement timeout.
5. Review result sets 1–10. Result set 6/7 is discovery only: verify candidate source objects by their columns, constraints, provenance, data ownership and authoritative business process before accepting any as canonical.
6. Export a sanitized schema snapshot and evidence record. Exclude secrets, row-level financial data and unnecessary personal information.
7. Only after schema evidence is reviewed, update the dependency matrix and design exact FK/permission/idempotency contracts.
8. Build a disposable database from the exact candidate migration set and run executable security tests there.

## Mandatory stop conditions

Stop and mark NOT READY if:
- target project/ref or environment cannot be independently verified;
- migration history is incomplete or differs from the reviewed repository without explanation;
- a proposed review/event/permission relation is missing or has incompatible columns/constraints;
- source, candidate and reconciliation records cannot be bound through immutable canonical keys;
- active membership, Company/Concern tenant identity or approval permission cannot be resolved unambiguously;
- actor identity depends on a client-supplied ID or role label;
- RLS, grants, trigger behavior, function owner or SECURITY DEFINER settings are unknown;
- source bytes cannot be verified by a trusted server-side process;
- there is no isolated disposable database for executable tests.

Do not patch production schema merely to satisfy this preflight. A mismatch triggers a new reviewed design and separate approval.

## Migration discipline

- Draft SQL stays in `supabase/drafts`; tests stay non-executable until exact schema and fixtures are verified.
- Never edit an already-applied migration.
- Any eventual migration must be additive, narrowly scoped, dependency-ordered, reviewed, and accompanied by a rollback/forward-fix plan.
- No direct client table writes; no generic Admin/Finance bypass; no new role is introduced here.
- Approval decision persistence remains separate from balance import, account activation and ledger posting.
- Existing Supply Chain/Demand, Distributor provisioning, stock and IMS workflows remain untouched.

## Verification boundary

This commit adds only a SQL catalog-query draft and documentation. The SQL has not been run against PostgreSQL or Supabase. No live schema, migration state, row data, grants or policies were inspected. No migration, RPC, permission grant, import, account activation, Production data change or deployment occurred.

**Readiness: NOT READY.** The next implementation step is gated on an authorized read-only schema/migration evidence package and a disposable PostgreSQL environment.
