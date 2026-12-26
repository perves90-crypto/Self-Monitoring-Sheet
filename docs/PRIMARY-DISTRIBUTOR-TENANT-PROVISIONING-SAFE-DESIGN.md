# Primary Distributor Tenant Provisioning — Safe Design

Status: design only; not executable implementation. No database migration, live query, account creation, Supply Chain workflow change, or production change is authorized by this document.

## 1. Findings from repository source

Reviewed on the feature branch:
- `supabase/migrations/0030_admin_distribution_setup.sql`
- `supabase/migrations/0031_distributor_auto_code_common_password.sql`
- `supabase/migrations/20261224211500_phase31b_supply_chain_tenant_enforcement.sql`
- `supabase/migrations/20261223100000_concern_tenant_and_password_isolation.sql`
- `supabase/functions/distribution-setup/index.ts`

The current Distributor provisioning path is owned by the existing Distribution/Supply Chain setup:
1. Edge Function authenticates the caller and checks an active profile plus one of the existing Admin role aliases.
2. It creates an Auth user.
3. It calls `admin_create_distributor_setup`.
4. That database function creates a Supply Chain Location, Distributor row, profile, operational `user_scope_assignments` row and Supply Chain role assignment, then writes an audit event.
5. If the RPC fails, the Edge Function attempts to delete the newly created Auth user.

Two concrete compatibility gaps are present in the reviewed source:
- Phase 31B adds mandatory `company_id` and `concern_id` columns to `supply_chain_locations` and `supply_chain_role_assignments`, with no defaults. The later `0031` replacement of `admin_create_distributor_setup` still inserts into those tables without either tenant value. If Phase 31B is applied as written, this provisioning function cannot complete those inserts.
- The provisioning function creates no row in `user_concern_memberships`. The Phase 31B Supply Chain membership helper requires an active membership for the same user/company/concern. A successfully provisioned account therefore cannot satisfy that tenant-membership gate unless another trusted process creates the membership.

The tenant-enforcement migration itself is guarded to abort when legacy Supply Chain rows exist; it is explicitly a candidate requiring deliberate mapping. This repository inspection does not establish which migrations are applied in the live Supabase project or whether an external process performs additional provisioning.

## 2. Ownership boundary

The existing provisioning function writes shared Distributor and Supply Chain records. It must not be silently repurposed for Primary Demand.

A Primary-only mapping/bridge is not sufficient to repair the existing shared Distributor record: the canonical Supply Chain Location and Distributor row still need valid tenant identity, and the authenticated Distributor must have the corresponding active tenant membership before Primary authorization can rely on them.

Therefore the safe path is:
- Keep the existing Supply Chain workflow and its provisioning UI/function unchanged for now.
- Treat a correction to shared Distributor provisioning as a separately scoped and approved change.
- Primary may consume the canonical Distributor, Location, tenant membership and operational scope as read-only identity inputs only after their consistency has been verified.
- Do not create a parallel Primary Distributor master or infer tenant identity from DB code, region, user profile, or client payload.

## 3. Required provisioning contract (future implementation)

A future approved provisioning operation must obtain tenant identity from trusted server-side context:
- Resolve the authenticated provisioning actor from the validated bearer token.
- Resolve and verify the actor's active Admin authorization using the canonical server-side policy.
- Resolve the selected active Company and Concern from authorized server-side context; validate that the Concern belongs to the Company.
- Treat any client-supplied Company/Concern IDs as selection hints only. Re-check authorization and the Company–Concern relationship server-side. Never accept an untrusted tenant pair as authority.
- Validate active Division → Region → Area → DB Point ancestry and an active assigned Depot in the same Company/Concern.
- Validate uniqueness and idempotency for DB ID, generated DB Code/Login ID, user, Distributor Location and membership.
- Create or reconcile the Auth user, Distributor Location, Distributor master, profile, operational assignment, Supply Chain role assignment, and active `user_concern_memberships` row as one controlled provisioning operation with an auditable outcome.
- Membership must use the exact Company/Concern pair attached to the canonical Distributor Location; role must be the least-privilege membership role defined by the tenant model. Do not infer that tenant membership itself grants operational permissions.
- Preserve a separate operational role/scope assignment for Distributor; tenant membership and operational role are distinct controls.
- Record actor, target user, Distributor ID, Company, Concern, DB Point, Depot, operation ID, result and timestamps. Never log passwords, password hashes, ciphertext or bearer tokens.

## 4. Transaction and Auth-user lifecycle

PostgreSQL cannot atomically commit a Supabase Auth Admin API user creation and ordinary application-table inserts as one native database transaction. The implementation must not claim otherwise.

Preferred safe orchestration:
1. Create an idempotent provisioning operation record with a unique request key and status.
2. Validate actor, tenant, hierarchy, Depot and all uniqueness constraints before creating an Auth user.
3. Create or identify the Auth user through the secured server-side Auth Admin API.
4. Execute one database transaction/RPC that locks the operation and creates all relational rows, including tenant membership, with the same verified tenant pair.
5. Mark the operation complete and return the created Distributor identity.
6. On relational failure, perform a compensating Auth-user deletion only if the user was created by this operation and is not linked to any committed application records. Record compensation success/failure. A failed compensation must leave an explicit recoverable operation state and alert; do not silently swallow it.
7. Retries with the same request key must return the existing completed result or safely resume/compensate an incomplete operation; they must not create duplicate accounts or advance the code sequence twice.

The existing sequence allocation currently occurs in a database function that locks the sequence row and advances it in the same transaction as Distributor inserts. Preserve that atomic sequence property; do not replace it with an unreserved read followed by a separate write.

## 5. Existing Distributor backfill and validation

Before enabling Primary authorization:
- Produce a read-only inventory of every Distributor and its linked Location.
- Report missing tenant pair, Company/Concern mismatch, inactive or missing Company/Concern, missing or duplicate active tenant membership, mismatched DB Point, invalid hierarchy, inactive/wrong-tenant Depot, missing/inactive profile, and missing/duplicate operational assignment.
- Report counts and stable record identifiers; do not guess or auto-assign tenant values.
- Resolve every exception with an explicitly approved mapping source and an auditable owner decision.
- Validate that every Distributor's Location, Distributor row, role assignment and membership agree on the same Company/Concern.
- Re-run the dry-run and require zero unresolved records before enabling the Primary submit permission.
- Do not apply Phase 31B or any backfill to production as part of this design task.

## 6. Primary authorization consumption

Primary authorization must independently check:
- Authenticated actor from `auth.uid()`.
- Active canonical Distributor account and matching `supply_chain_distributors.user_id`.
- Distributor's linked active Location and matching tenant pair.
- Active `user_concern_memberships` for the same user, Company and Concern.
- Active operational Distributor assignment and DB Point scope.
- Active Company, Concern, DB Point ancestry and assigned Depot in the same tenant.
- Explicit Primary permission grant for the requested action.

Do not reuse Supply Chain role authorization functions as Primary permission grants. Do not treat `user_concern_memberships.role_key` as an operational role. No Admin/Finance bypass or workflow action is implied.

## 7. Approval gates and next implementation order

1. Confirm the live migration state and whether the reviewed tenant migration is applied. Read-only inspection only, with project access and explicit authorization.
2. Approve the owner and scope for correcting the shared Distributor provisioning path. This is a separate Supply Chain/shared-master change.
3. Approve the exact tenant-selection and Admin authorization source.
4. Approve the membership role and operational-scope cardinality rules.
5. Prepare migration/function changes and rollback plan on a non-production branch.
6. Run a read-only backfill dry-run and reconcile all exceptions.
7. Run security, idempotency, retry, Auth compensation and tenant-isolation tests in a non-production environment.
8. Only after explicit approval, apply migrations and enable Primary submit permission.

Until these gates are satisfied, Primary Distributor submission must fail closed for accounts whose tenant identity or membership cannot be verified.
