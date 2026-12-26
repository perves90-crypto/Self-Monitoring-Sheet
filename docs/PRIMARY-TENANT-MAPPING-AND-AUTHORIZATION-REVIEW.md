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
