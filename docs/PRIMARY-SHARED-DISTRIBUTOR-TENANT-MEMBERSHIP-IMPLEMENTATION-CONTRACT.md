# Shared Distributor Tenant Membership Provisioning — Implementation Contract

Status: implementation-ready design only. No executable migration or Edge Function change is included. No live database inspection, write, migration, or deployment has occurred.

## 1. Exact source-code gap

Repository review of `0031_distributor_auto_code_common_password.sql` confirms the current `admin_create_distributor_setup(p_user_id,p_actor_user_id,p_data)` function:
- Creates `supply_chain_locations` without `company_id` or `concern_id`.
- Creates `supply_chain_role_assignments` without `company_id` or `concern_id`.
- Creates no `user_concern_memberships` row.
- Receives Division, Region, Area, DB Point and Depot IDs from the Edge Function payload.
- Does not establish a trusted Company/Concern source for the new Distributor.

The Phase 31B source migration adds required tenant identity to shared Supply Chain Location and role records. The tenant membership table uses `user_id`, `company_id`, `concern_id`, `role_key`, `is_primary`, `is_active`, and `created_by`; the membership constraint is unique by (user_id, concern_id).

This means simply inserting a membership row is not a sufficient fix. The canonical tenant pair must first be selected and authorized, then written consistently to the Location, Distributor role assignment and membership.

## 2. Ownership boundary

This is a shared Distributor master/provisioning correction, not a Primary-only data patch. It must be separately approved by the owner of Distribution/Supply Chain provisioning.

Do not:
- Modify Supply Chain demand workflows, existing demand records, role permissions or navigation.
- Create a second Primary Distributor identity or duplicate Location.
- Infer Company/Concern from DB name, code, phone, region or Depot.
- Trust Company/Concern IDs supplied by a browser without server authorization.
- Backfill existing records automatically.
- Treat tenant membership as an operational Distributor permission.

## 3. Required tenant selection contract

Before coding, the business/data owner must identify the authoritative Company and Concern for this Distributor-creation process and the exact authority by which the Admin actor may create a Distributor in that pair.

The server must:
1. Authenticate the caller and verify the existing Distribution Setup authorization.
2. Resolve the permitted Company/Concern pair from a trusted server-side source or a narrowly authorized selection validated against the actor's current permissions.
3. Confirm Company active and Concern active and that Concern belongs to Company.
4. Confirm selected Division → Region → Area → DB Point chain is active and belongs to the approved organizational tenant, if the organization maintains such a relationship.
5. Confirm selected Depot is active and belongs to exactly the same Company/Concern.
6. Reject missing, ambiguous, multiple, inactive or mismatched mappings. No fallback to a default tenant.

No such authoritative actor-to-tenant mapping has yet been proven in the inspected repository. Do not implement tenant resolution until the owner specifies it.

## 4. Atomic database transaction contract

Once tenant selection is approved, one database function transaction must create all canonical records together:
- `supply_chain_locations` distributor row with Company/Concern.
- `supply_chain_distributors` row referencing that Location and approved DB Point/Depot.
- `user_profiles` row.
- `user_scope_assignments` Distributor operational assignment.
- `supply_chain_role_assignments` Distributor role with the same Company/Concern and Location.
- `user_concern_memberships` row for the same Auth user and exact Company/Concern.

Tenant membership role should be the least-privilege `member` value unless the tenant/security owner approves a different membership role. It must not imply Primary submit, Supply Chain approval, Finance, Admin or any other operational action.

The function must verify before commit:
- Every record references the same newly created Auth user.
- Location, Distributor and role assignment have exactly the same tenant pair.
- Membership has exactly the same tenant pair.
- Distributor operational scope equals the canonical DB Point on the Location.
- Depot is active and has the same tenant pair.
- No duplicate user, DB ID, generated code, Location or membership exists.
- The DB Code sequence update and all database records commit or roll back together.

The service-role function must derive tenant IDs from its validated server-side inputs and independently re-check Company/Concern, hierarchy and Depot relationships. It must not accept an arbitrary actor ID as proof of authorization merely because the caller has service_role.

## 5. Auth user orchestration and idempotency

Supabase Auth Admin API user creation cannot be part of the PostgreSQL transaction. Preserve an explicit orchestration state:
- PRECHECKED
- AUTH_USER_CREATED
- DATABASE_COMMITTED
- COMPLETED
- COMPENSATION_REQUIRED
- FAILED

Use a unique request/idempotency key. Retries must return the same completed result or resume safely; they must not create a second Auth user, Distributor, Location or code allocation.

If database commit fails after Auth user creation, delete only the Auth user created by this exact operation and only after verifying it is not linked to any committed business record. If compensation fails, retain a recoverable operation record and alert an authorized operator. Never delete an existing or reused Auth identity.

Do not log password, password hash, ciphertext, access token or refresh token.

## 6. Existing Distributor migration/backfill plan

Existing rows need a separate read-only exception inventory first. For each Distributor, record:
- Distributor, Auth user and Location IDs.
- Existing tenant pair on Location/role assignment, if present.
- Company/Concern evidence and authoritative source reference.
- Existing active memberships and mismatches.
- DB Point and hierarchy mapping.
- Assigned Depot and its tenant pair.
- Proposed correction, owner, approval reference and status.

No automatic mapping from Depot or org hierarchy. Rows with unknown or conflicting tenant identity remain blocked. Apply only individually approved corrections through a separately reviewed, audited migration or repair procedure. Re-run the full readiness audit afterwards.

## 7. Required tests before any release

- Correct authorized Admin + approved tenant pair provisions all linked rows.
- Unauthorized Admin cannot create in another Company/Concern.
- Inactive/missing Company or Concern is rejected.
- Concern belonging to a different Company is rejected.
- Cross-tenant or inactive Depot is rejected.
- Wrong DB Point hierarchy is rejected.
- Membership uses the exact Location tenant pair.
- Tenant membership alone does not grant operational or Primary permissions.
- Duplicate/retry request is idempotent.
- Concurrent code allocation produces unique codes.
- Database failure rolls back every business-table insert and sequence update.
- Auth cleanup only removes the Auth user created by that request.
- Cleanup failure is recoverable and auditable.
- Existing Supply Chain demand workflow regression tests remain unchanged and pass.
- RLS and cross-tenant negative tests deny access.

## 8. Approval gates before implementation

Required before executable changes:
1. Name the shared Distribution/Supply Chain provisioning owner and approve the scope of change.
2. Confirm the authoritative Company/Concern selection source and Admin authorization rule.
3. Confirm whether Division/Region/Area/DB Point have tenant ownership columns or a trusted mapping table; do not assume they do.
4. Confirm the least-privilege tenant membership role (`member` is proposed).
5. Confirm live applied migration state and exact deployed function signature/schema.
6. Approve a staging implementation and test plan.

Until these are answered, keep existing provisioning code unchanged and Primary Distributor submission disabled. No Production migration, data repair, grant, or deployment is authorized by this design.
