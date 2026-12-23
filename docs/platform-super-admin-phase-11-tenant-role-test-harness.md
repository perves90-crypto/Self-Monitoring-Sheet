# Phase 11 — Application-Informed Tenant and Role Contract Harness

**Status:** Isolated test fixture added for review; it is not a production migration.

## Purpose

Extend the Phase 10 generic PostgreSQL RLS proof with a synthetic schema reflecting the application's documented tenant architecture and existing sales hierarchy. The fixture runs only in the ephemeral PostgreSQL 17 GitHub Actions service used by the public repository.

## Contracts exercised

- Platform authority is a separate active platform-operator relation.
- Company Admin is limited to its assigned Company, across that Company's concerns.
- Concern Admin is limited to the explicitly assigned Concern.
- SO sees only the assigned SO hierarchy node; ASM sees its assigned Area subtree; RSM sees its assigned Region subtree; AGM sees its assigned Zone subtree.
- MIS, PM and Head of Sales have identical fixture visibility: the assigned Company/Concern, consistent with the approved manual.
- Existing business-role strings `admin` and `system_admin` do not create Platform Super Admin access.
- A Company B administrator cannot see Company A; an unassigned user sees no records.
- Composite tenant foreign keys reject a record that attempts to combine a Company A key with a Company B Concern.

## Important limitations

This is an **application-informed synthetic contract**, not a replay of the live application's SQL migrations and not proof of current production RLS. It uses synthetic UUIDs and a minimal hierarchy. The role contract is derived from the repository's documented role model and reviewed source:
- `0001_initial_schema.sql` and `0004_role_scope_alignment.sql` establish recursive organization-subtree scope and legacy global business roles.
- `0008_central_sales_entry_workflow.sql` establishes the SO/ASM/RSM workflow direction.
- Phase 2/6/8 architecture documents define tenant authority separation and tenant-constrained existing roles.
- The user-approved manual defines AGM as Zone-only and PM/Head of Sales as MIS-equivalent visibility.

The fixture deliberately does not simulate Supabase Auth, JWT signature verification, Edge Function service-role code, storage policies, every SECURITY DEFINER RPC, or all operational tables. Service-role functions must still be independently audited and tested with an actor-aware authorization contract. It does not validate legacy data mapping or the intended Platform Super Admin Auth UUID.

## Run and safety

The existing PostgreSQL 17 workflow runs both the Phase 10 base RLS mechanics fixture and this Phase 11 role/tenant fixture. No Supabase credentials, production connection, paid service, branch, or database is used. No `supabase/migrations` file is executed.

## Exit gate

A passing run proves only that this isolated SQL contract behaves as expected. It is not authorization to apply Production DDL. Before implementation, the actual current schema, all relevant policies/functions, migration drift, Edge Function authorization, and role scopes must be reconciled against this contract. Legacy Company/Concern mapping and Platform Super Admin bootstrap identity remain explicit owner decisions.
