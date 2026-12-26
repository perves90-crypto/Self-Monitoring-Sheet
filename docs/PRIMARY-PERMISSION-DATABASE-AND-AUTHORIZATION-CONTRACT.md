# Primary Permission Database Design, RLS & Server Authorization Contract

Date: 2026-12-26  
Branch: `feature/ims-reminder-voice-alert`  
Status: design and non-executable SQL draft only. No migration, live RLS, grants, RPCs or UI changes.

## 1. Design objective

Provide a Primary-owned, tenant-bound permission model that is separate from Supply Chain authorization. The model is deny-by-default and records explicit permission grants independently of operational job titles.

The only user-approved action baseline is `primary.order.submit` for:
- Distributor / DB: own canonical Distributor only.
- SO: Distributor DB Point inside the employee's verified active SO scope.
- ASM: Distributor DB Point inside the verified active Area scope.
- RSM: Distributor DB Point inside the verified active Region scope.

This is an approved capability, not an instruction to seed grants before identity mapping and tenant provisioning are validated.

## 2. Database entities

The review draft `supabase/drafts/primary-permission-registry.sql` defines:

| Table | Purpose |
|---|---|
| `primary_permission_definitions` | Namespaced catalogue of action keys; definitions do not grant access. |
| `primary_permission_grants` | Tenant-bound, time-bounded user/role grants with explicit scope and revocation fields. |
| `primary_permission_grant_events` | Append-only audit history for grant lifecycle changes. |

Grant subject types:
- `user`: a specific authenticated employee/user.
- `operational_role`: an operational role key only after the deployed alias map is verified.
- `distributor_user`: a specific authenticated Distributor account.

Scope types:
- `tenant`, `region`, `area`, `db_point`, `distributor`.

The schema intentionally has no seeded definitions or grants. Permission catalogue rows are not access grants. Role labels in membership tables are not operational job roles.

## 3. RLS and direct table access

- RLS is enabled on all three Primary permission tables in the draft.
- There are no client-facing policies.
- Direct privileges are revoked from PUBLIC, anon and authenticated.
- No authenticated user may create, activate, revoke or inspect grants by writing these tables directly.
- Future access must be through narrowly scoped, reviewed server-side functions; any read policy must be explicitly approved and tested.
- Grant lifecycle events are append-only. A future server function must append the event in the same transaction as the grant mutation.
- No Supply Chain role helper, policy, RPC or role-assignment table is reused.

## 4. Server-side authorization contract

Every Primary operation must use a Primary-namespaced authorization helper with this order:

1. Derive actor exclusively from `auth.uid()`; reject null.
2. Resolve the target Distributor through the canonical shared Distributor master and linked Location. Never trust a client Distributor, DB Point, Depot, Company or Concern ID.
3. Derive Company/Concern from the canonical linked Location and verify both are active.
4. Verify an active `user_concern_memberships` row for that exact Company/Concern pair. Membership `role_key` values are tenant membership labels, not RSM/ASM/SO roles.
5. Resolve identity:
   - Distributor: authenticated user must exactly match the active Distributor's `user_id`.
   - Employee: derive active operational assignment from `user_scope_assignments`; resolve its actual role alias and org scope from deployed schema.
6. Validate hierarchy ancestry against the canonical DB Point and reject out-of-scope or cross-tenant records.
7. Resolve an active grant for the exact tenant, permission key, subject and scope, within its validity window and not revoked.
8. Re-read and lock relevant order, SKU, Depot, stock, financial and workflow rows within the same transaction before mutation.
9. Apply business invariants and append actor/time/action audit events atomically.
10. If any mapping is absent, ambiguous, inactive, conflicting or stale, deny.

The helper must not accept caller-supplied actor ID, role, membership, permission, scope, status, price or amount as proof of authority.

## 5. Submit permission rule

The future server-side submit decision is conceptually:

`authenticated AND active_tenant_membership AND canonical_target_distributor AND
(valid_distributor_ownership OR verified_employee_scope) AND
active_primary_order_submit_grant AND business_validation`

Role/scope matching:
- Distributor: exact own Distributor; no alternate Distributor selection.
- SO: verified DB Point descendant/equal to assigned DB Point scope.
- ASM: selected Distributor DB Point belongs to assigned Area.
- RSM: selected Distributor DB Point belongs to assigned Region.

The precise SQL joins and role alias normalization are intentionally not written until the deployed `user_scope_assignments`, `org_units`, Distributor and membership DDL are rechecked. A guessed column or role alias would create a false authorization guarantee.

## 6. Explicitly not granted

No default or implied rights for:
- Order read beyond separately approved own/scope visibility.
- Review, approve, return, reject, cancel or resubmit.
- Invoice creation, reading outside separately approved scope, or invoice approval.
- Delivery dispatch or confirmation.
- Collection evidence, verification or posting.
- Payment verification.
- Statement/report access beyond separately approved read grants.
- Credit adjustment, credit-limit change or financial ledger mutation.
- Workflow configuration or permission administration.

No Admin/Finance blanket bypass. Existing Admin permission records and tenant/global semantics require verification. No new Finance role is created. No management rank implies approval authority.

## 7. Required preconditions before executable migration

1. Re-read deployed DDL for `user_scope_assignments`, `org_units`, `user_concern_memberships`, Distributor and Location.
2. Normalize actual active SO/ASM/RSM role aliases using live data, not a guessed list.
3. Resolve Distributor account provisioning so each eligible Distributor user has the correct active Company/Concern membership.
4. Confirm active hierarchy and handling of multiple active assignments.
5. Define and review exact scope ancestry joins.
6. Define grant administration authority and its audit trail.
7. Write SECURITY DEFINER helpers with fixed safe search_path, least privilege and explicit EXECUTE grants.
8. Add deny/allow tests for all four submitter types, cross-tenant attempts, scope escape, stale membership, inactive Distributor, role spoofing, ambiguous assignments, revoked/expired grants and direct table writes.
9. Run in a disposable database with the exact target migrations before considering any production rollout.

## 8. Current status

- Permission registry SQL: review draft only.
- Grant seeds: none.
- Permission helper/RPC: not implemented.
- RLS policies: none; default deny.
- Live Supabase inspection: not performed in this step.
- Migrations applied: none.
- Production data or deployment: unchanged.
- Approval chain: still undecided.
