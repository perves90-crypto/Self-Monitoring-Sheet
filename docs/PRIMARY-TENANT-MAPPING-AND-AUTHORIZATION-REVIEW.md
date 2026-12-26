# Primary Demand — Tenant Mapping and Authorization Review

**Review date:** 2026-12-26  
**Status:** design review only. No shared-master migration, SQL execution, or Production change.

## Repository evidence reviewed

- `supabase/migrations/0031_distributor_auto_code_common_password.sql`
- `supabase/migrations/20261224211500_phase31b_supply_chain_tenant_enforcement.sql`
- `docs/PRIMARY-ROLE-TENANT-PRICE-MAPPING.md`
- `docs/PRIMARY-DEMAND-RLS-AND-AUTHORIZATION-SPEC.md`
- Current Primary order and financial SQL drafts.

## Canonical Distributor-to-tenant path

The tenant migration establishes:

- `supply_chain_locations` has `company_id` and `concern_id`.
- A unique key exists for `(company_id, concern_id, id)` on the location table.
- `supply_chain_distributors.location_id` is the Distributor's linked location.
- The Distributor row also stores DB Point, Area, Region, Division and assigned Depot references.
- `supply_chain_distributors.user_id` is the Distributor login mapping.

Therefore the Primary server must derive the tenant from the Distributor's canonical linked Location, not from client-provided tenant IDs:

1. Resolve the requested active Distributor by its immutable Distributor ID.
2. Resolve its `location_id` and require an active `location_type='distributor'` Location.
3. Read `company_id` and `concern_id` from that Location.
4. Require the Company and Concern to be active and the authenticated user to have an active `user_concern_memberships` row for the exact pair.
5. Validate that Distributor DB Point matches the linked Location's `org_unit_id`, and that Area/Region/Division references form the active canonical hierarchy.
6. Resolve `assigned_depot_location_id` to an active Depot Location in the same Company/Concern. Do not accept a client-selected Depot.
7. Snapshot the resolved Distributor, Location, DB Point, Depot, Company and Concern on each submitted Primary order.

Any missing, inactive, contradictory, or cross-tenant mapping must fail closed.

## Important provisioning compatibility finding

The reviewed `0031_distributor_auto_code_common_password.sql` function `admin_create_distributor_setup` inserts a Distributor Location using:

`(location_type, location_code, location_name, org_unit_id, is_active)`

It does not supply `company_id` or `concern_id`.

The later tenant-enforcement migration adds those columns as `NOT NULL` on `supply_chain_locations`. If both definitions are present in the same live schema without a later replacement of the provisioning function, new Distributor creation will fail after tenant enforcement. The repository excerpt reviewed here did not establish a subsequent replacement that supplies the tenant pair.

This is a **shared-master provisioning compatibility gate**, not permission to modify the existing Supply Chain workflow. Before any Primary activation, the existing provisioning path must be checked in the actual target schema and its tenant context must be established. Do not work around this by inventing tenant IDs in the Primary client.

## Actor authorization model

Tenant membership and operational role are different facts:

- `user_concern_memberships` confirms the user is an active member of a Company/Concern. Its role labels are platform/company/concern membership labels, not RSM/ASM/SO job roles.
- `user_scope_assignments` is the operational role and organization-scope source for Admin/RSM/ASM/SO/Distributor identities. Its role must be intersected with active tenant membership and the requested Distributor's canonical hierarchy.
- Do not treat a client-supplied role, actor ID, region, area, DB Point, or tenant ID as authority.
- Do not reuse Supply Chain role authorization functions for Primary actions. Primary needs separately namespaced authorization helpers with explicit Primary permissions.
- Distributor users must additionally match `supply_chain_distributors.user_id` to `auth.uid()`, and their active Distributor/Location/DB Point/tenant mapping must agree.

Expected scope rules:

- Admin: only tenant(s) authorized by the existing verified Admin permission system.
- RSM: only Distributor orders within the RSM's authorized Region.
- ASM: only Distributor orders within the ASM's authorized Area.
- SO: only Distributor orders within the SO's authorized DB Point/scope as defined by the final permission matrix.
- Distributor: only its own linked Distributor account.

The exact Admin permission function and complete operational role-to-scope resolver still need verification before writing executable authorization RPCs.

## Primary-owned schema implications

- Primary order, invoice, financial account, payment, reservation, allocation, adjustment and ledger rows must carry Company + Concern + Distributor identity where applicable.
- Parent-child references must enforce matching tenant and Distributor identity using composite foreign keys wherever Primary-owned parent tables provide those keys.
- Shared-master foreign keys must not be guessed. Where the existing Distributor master lacks a tenant-composite unique key, a server-side canonical mapping check is required; a future Primary-owned mapping bridge may be considered after its lifecycle and synchronization owner are agreed.
- Financial account/payment/reservation RPCs must lock and validate the account and eligible payment rows in a single transaction.
- All client direct writes remain revoked; default-deny RLS remains in place.

## Required evidence before executable RPC/migration

1. Inspect the actual target database DDL for Distributor, Location, Depot, Company, Concern, membership and scope tables.
2. Confirm the live provisioning function that creates Distributor Location rows supplies tenant IDs after tenant enforcement.
3. Verify active Distributor and linked Location records are correctly tenant-mapped and DB Point hierarchy agrees.
4. Identify the existing Admin permission function and exact Admin/Finance capabilities without creating a new role.
5. Confirm operational role/scope mapping for RSM, ASM, SO and Distributor against real rows.
6. Decide whether Primary stores a synchronized Distributor mapping bridge or relies on transaction-time canonical joins.
7. Add disposable-database contract tests for cross-tenant Distributor, mismatched Location, wrong DB Point, wrong Depot, inactive membership, and forged actor/scope values.

## Decision boundary

This review does not approve or alter the Supply Chain provisioning workflow. It does not approve an order approval chain. It does not create executable RPCs or migrations, activate Distributor accounts, import financial balances, reserve stock, or deploy anything.


## Follow-up audit — Distributor provisioning compatibility and Primary authorization blockers

**Audit date:** 2026-12-26  
**Scope:** Repository migration and Edge Function source on `feature/ims-reminder-voice-alert`. No live database inspection.

### Finding A — Distributor provisioning function is incompatible with tenant-enforced Location rows

Evidence:

- `supabase/migrations/0030_admin_distribution_setup.sql` creates `admin_create_distributor_setup`.
- `supabase/migrations/0031_distributor_auto_code_common_password.sql` replaces that function but still inserts the Distributor Location using only `location_type, location_code, location_name, org_unit_id, is_active`. It does not supply `company_id` or `concern_id`.
- `supabase/migrations/20261224211500_phase31b_supply_chain_tenant_enforcement.sql` adds `company_id uuid not null` and `concern_id uuid not null` to `supply_chain_locations`.
- The later inspected `20261225050000_phase33_secure_supply_chain_master_import.sql` writes tenant values for its own master-import flow, but does not replace `admin_create_distributor_setup`.
- `supabase/functions/distribution-setup/index.ts` invokes `admin_create_distributor_setup` through the service-role client and supplies no tenant pair in its payload.

**Impact:** If the tenant-enforcement migration is applied and the deployed function matches the repository's latest definition, Distributor account provisioning will fail at the Location INSERT because the newly mandatory tenant columns are omitted. This is a repository-level compatibility defect conditional on deployed migration/function state; it is not proof of the live database's current behavior.

**Boundary:** Do not patch the existing Supply Chain provisioning flow as part of Primary Demand work without a separate explicit scope decision. Primary must fail closed if a Distributor's canonical linked Location has no valid Company/Concern pair.

### Finding B — Distributor provisioning does not create active tenant membership

Evidence:

- `0031_distributor_auto_code_common_password.sql` creates the Auth user, profile, `user_scope_assignments` row with role `distributor`, and a Supply Chain role assignment.
- The function does not insert a row into `user_concern_memberships`.
- `20261223100000_concern_tenant_and_password_isolation.sql` defines `user_concern_memberships` as the active Company + Concern membership authority, with a valid Concern-to-Company composite FK.
- `20261224211500_phase31b_supply_chain_tenant_enforcement.sql` uses active tenant membership as a prerequisite for tenant-scoped access.
- Phase 33 master import explicitly checks active Concern membership for imported employee assignments; it does not silently create missing memberships.

**Impact:** Even if a Distributor Auth account and operational role assignment exist, the account cannot satisfy the Primary tenant-membership gate unless a valid active membership is separately provisioned. The Primary authorization resolver must not infer membership from a Distributor row or operational role assignment.

### Finding C — Existing Admin permission source is not yet safe to reuse as a generic Primary authorization rule

Evidence:

- `0004_role_scope_alignment.sql` defines `is_global_admin()` using active `system_admin` or `national_admin` assignments, and `can_access_org_unit(uuid)` for hierarchy scope.
- `0017_central_role_permissions.sql` uses `is_team_admin()` to protect central role-permission configuration and explicitly notes that application/server actions must enforce configured permissions.
- `0030_admin_distribution_setup.sql` and `distribution-setup/index.ts` use an Admin Department / System Admin role check for Distributor provisioning.
- These are different authorization contexts. A permission to configure role settings or provision Distributor accounts is not, by itself, proof of permission to submit, approve, invoice, collect, or view every Primary transaction.

**Impact:** Primary actions need an explicit Primary permission mapping layered on active tenant membership and validated operational scope. Do not treat any broad Admin label, Supply Chain role, client role string, or UI menu visibility as authorization.

### Primary server-side resolution contract

Before a Primary operation, the server must:

1. Resolve the actor from `auth.uid()`; ignore client actor IDs and role strings.
2. Resolve the requested Distributor from its immutable ID and lock/read its canonical master row as required by the transaction.
3. Join Distributor `location_id` to its linked active `supply_chain_locations` row; require `location_type='distributor'`.
4. Derive Company + Concern only from that Location, and require both tenant records active.
5. Require an active `user_concern_memberships` row for the actor and exact Company + Concern pair.
6. For Distributor actors, additionally require `supply_chain_distributors.user_id = auth.uid()`, active Distributor, and consistent linked Location.
7. For employee actors, resolve active operational role/scope from `user_scope_assignments`, then verify the requested Distributor's canonical DB Point lies inside that role's allowed hierarchy.
8. Resolve the Distributor's assigned Depot from the trusted Distributor master; require active Depot, same tenant, and no client-selected override.
9. Resolve Primary action permission separately for the requested operation. Do not infer approval rights from role labels alone.
10. Revalidate these relationships inside every SECURITY DEFINER transaction/RPC; do not trust a prior frontend or Edge Function check.

### Remaining verification gates

- Inspect the actual deployed definition and migration history for `admin_create_distributor_setup`, `supply_chain_locations`, `user_concern_memberships`, `user_scope_assignments`, and Distributor rows.
- Establish an approved owner and workflow for creating/maintaining Distributor tenant memberships; do not silently add one in the Primary order path.
- Verify actual role/scope data for RSM, ASM, SO, Distributor and all intended Admin actors.
- Define Primary action permissions independently of existing Supply Chain permission checks.
- Verify the hierarchy path for DB Point and all org-unit types against the current schema; the initial schema and later hierarchy migrations have evolved.
- Add disposable-database tests for missing membership, inactive tenant, mismatched Distributor Location, wrong DB Point, wrong Depot, forged actor/role/scope, cross-tenant order access, and unauthorized Primary actions.

### Explicitly not done

No Supply Chain provisioning function, Edge Function, shared master, membership, role assignment, SQL migration, or production data was changed. No Primary authorization RPC was created. No live Supabase state was inspected. No tests or deployment are claimed.
