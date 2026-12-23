# Phase 20 — Sales, Calendar and Audit Security Regression Harness

## Purpose
Turn confirmed Phase 19 live catalog observations into executable regression contracts in a disposable PostgreSQL 17 service on GitHub-hosted runners. This is a synthetic hardening target, not an import or replay of Production schema.

## Contracts covered
- SECURITY DEFINER tenant helper has a fixed trusted search_path and is not executable by PUBLIC or anon.
- Trigger-only routine has no direct PUBLIC, anon or authenticated EXECUTE grant, while the trigger still runs through the table trigger.
- Daily sales, legacy sales calendar, work calendar and audit log SELECT policies are Company-membership scoped; Company A cannot read Company B and vice versa; unassigned users see no rows.
- Audit and daily-sales table ACLs are read-only for authenticated and unavailable to anon; authenticated direct audit writes are denied while a dedicated service role can append an audit event.
- The former globally readable calendar pattern is explicitly guarded against.

## Test isolation and limits
The workflow provisions only an ephemeral PostgreSQL 17 service container. It uses synthetic UUIDs and rows, no Supabase credentials, no Production URL, no T.K. Food business data, and no migration files. The service is discarded when the job ends. No paid database, Supabase branch, or additional project is created.

This is a focused contract harness, not an exact replay of the live application schema, a penetration test, or proof that current Production policies have been remediated. It does not validate every workflow RPC, every org hierarchy predicate, Supabase JWT verification, Storage, Edge Function service-role filtering, or concurrency. Phase 11 remains the separate role/hierarchy contract. A passing result proves only these synthetic PostgreSQL contracts.

## Production safety gate
No Production DDL/DML, grant, policy, function, Auth or deployment change is authorized by this phase. Live findings remain open until actual schema/migration reconciliation, owner decisions, role-by-role application tests, and a separately reviewed migration/rollback plan are complete. Existing T.K. Food records remain untouched and must not be assigned to a guessed Company/Concern. Market Return remains paused.
