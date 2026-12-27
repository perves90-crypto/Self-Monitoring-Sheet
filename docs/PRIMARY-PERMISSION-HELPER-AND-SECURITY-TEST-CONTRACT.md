# Primary Permission Helper & Security Test Contract

Date: 2026-12-26  
Branch: `feature/ims-reminder-voice-alert`  
Status: implementation contract only. No executable helper, migration, RLS policy or test execution was added.

## 1. Why the helper is not yet executable

Repository inspection confirms the Depot inventory migration permits Supply Chain role keys including `distributor`, `asm`, `rsm`, and other department roles, but this is not a complete or safe Primary role resolver. It does not establish the authoritative current `user_scope_assignments` columns, role alias normalization, active-assignment cardinality, org-unit ancestry joins, or Admin permission semantics.

The tenant authorization review also records two unresolved Distributor provisioning blockers:
- Distributor Location provisioning does not supply the tenant pair required by the later tenant-enforcement schema.
- Distributor provisioning does not create the active `user_concern_memberships` row required by tenant access.

These are repository findings, not a claim about the live database. No live Supabase DDL/data was inspected. Writing a permissive SECURITY DEFINER function against guessed fields would be unsafe.

## 2. Required future helper interface

The eventual helper should be Primary-namespaced and expose a narrow operation, for example:

`primary_can_submit_order(p_distributor_id uuid) returns boolean`

Contract:
- Actor is always `auth.uid()`; no actor ID or role argument.
- Target Distributor ID is only a lookup key, never proof of access.
- Company/Concern, Location, DB Point, Depot, role, scope and permission are server-derived.
- Verify active tenant membership and active tenant records.
- Distributor actor must match the Distributor's canonical `user_id`.
- Employee actor must resolve to one unambiguous active operational assignment and verified hierarchy scope.
- Require an active, unexpired, unrevoked `primary.order.submit` grant for that tenant and effective scope.
- Revalidate inside the order submission transaction.
- Missing or ambiguous mapping always denies.
- Helper must not call Supply Chain authorization functions or infer Primary rights from generic Admin/Finance labels.

Do not create this function until the deployed DDL and Distributor provisioning/membership blockers are resolved. A placeholder function that always returns false is also intentionally omitted because it could be mistaken for a completed authorization API.

## 3. Required RPC transaction boundary

The eventual `primary_submit_order` transaction must:
1. Derive actor from `auth.uid()`.
2. Lock/re-read Distributor and canonical Location/tenant mapping.
3. Revalidate active membership and employee scope/permission grant.
4. Validate active SKU and server-derived DP Rate.
5. Validate available Depot batch stock and Primary active reservations under the shared stock-writer locking protocol.
6. Validate financial available balance and reserve it atomically.
7. Insert order, order lines, stock reservations, financial reservation and audit events together.
8. Reject the entire transaction if any validation fails; never partially submit.

This is an architectural contract only. The stock-writer coordination gate and financial balance reconciliation gate remain unresolved.

## 4. Security test contract

`supabase/tests/primary-permission-authorization-contract.sql` lists 24 required deny scenarios, four submitter allow scenarios, two concurrency scenarios and three audit scenarios. It is intentionally comments-only and not executable pgTAP.

Minimum coverage includes:
- Distributor own-account restriction.
- SO/ASM/RSM hierarchy scope.
- Missing/inactive tenant membership.
- Cross-tenant Location, DB Point, Depot and child-record references.
- Forged actor/role/scope/tenant input.
- Unknown/ambiguous aliases and multiple active assignments.
- Missing, expired, revoked or wrong-scope grant.
- No implied Admin/Finance bypass.
- Approval, invoice, delivery, collection, payment and ledger actions remain denied without their own grants.
- Direct permission-table writes are denied.
- Concurrent revocation/deactivation is rechecked transactionally.
- Append-only grant audit events.

Every test must record fixture IDs, authenticated actor, expected/actual result, SQLSTATE and migration set. Run only in a disposable database using the authenticated role and real RLS behavior.

## 5. Next blockers

1. Inspect exact deployed schema/migration state for `user_scope_assignments`, `org_units`, Distributor, Location, membership and tenant records.
2. Establish the owner-approved repair for Distributor tenant Location + membership provisioning.
3. Verify active real role aliases and whether multiple active assignments are supported.
4. Verify hierarchy ancestry and Admin permission resolver.
5. Confirm all Depot stock writers use a shared row-locking protocol.
6. Reconcile financial account/payment source before any submit RPC can reserve funds.

## 6. Change boundary

No live Supabase query, schema change, migration, RLS policy, permission seed, SECURITY DEFINER helper, production data mutation, UI, deploy or release was performed. No tests are claimed as run.
