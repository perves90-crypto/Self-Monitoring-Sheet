-- NON-EXECUTABLE SECURITY TEST PLAN
-- Primary Distributor Tenant Provisioning
-- This file intentionally contains no SQL statements to execute.
-- It is a review checklist only. Do not run it as a migration or test script.

-- A. Tenant source and authorization
-- [ ] Provisioning actor is derived from a validated session; spoofed actor ID is rejected.
-- [ ] Actor lacks required Admin authorization: operation denied before Auth user creation.
-- [ ] Client changes Company/Concern IDs to another tenant: server rejects.
-- [ ] Selected Concern does not belong to selected Company: server rejects.
-- [ ] Inactive Company or Concern: server rejects.
-- [ ] Ambiguous/multiple authorized tenant contexts: require explicit authorized selection; never guess.

-- B. Organization and Depot integrity
-- [ ] Division -> Region -> Area -> DB Point ancestry is exact and active.
-- [ ] DB Point from another Area/Region/Division is rejected.
-- [ ] Assigned Depot is active, type=depot, and belongs to the exact same Company/Concern.
-- [ ] Inactive or cross-tenant Depot is rejected.

-- C. Atomic relational creation
-- [ ] Distributor Location receives the verified Company/Concern pair.
-- [ ] Distributor master agrees with its linked Location tenant pair.
-- [ ] Operational user_scope_assignments row is created with the intended DB Point scope.
-- [ ] Supply Chain role assignment agrees with Location and tenant pair.
-- [ ] user_concern_memberships row is created for exact user/company/concern and approved least-privilege membership role.
-- [ ] Duplicate membership or conflicting primary membership is rejected or safely reconciled according to approved cardinality policy.
-- [ ] Any relational insert failure rolls back every relational row in the operation.
-- [ ] No row is created with missing tenant identity.

-- D. Auth lifecycle and idempotency
-- [ ] Auth creation failure leaves no relational rows and no consumed DB code.
-- [ ] Relational failure triggers compensation only for the Auth user created by this operation.
-- [ ] Compensation failure leaves a recoverable, auditable incomplete-operation state.
-- [ ] Retry with same request key does not create a second Auth user, Distributor, Location, membership or code allocation.
-- [ ] Concurrent requests cannot allocate the same DB Code/Login ID.
-- [ ] Existing Auth user is never deleted by a retry or by an unrelated operation.
-- [ ] Completed request replay returns the original committed Distributor result.

-- E. Primary authorization deny cases
-- [ ] Missing/inactive tenant membership denies Primary submission.
-- [ ] Membership tenant differs from Distributor Location tenant: deny.
-- [ ] Distributor master tenant differs from Location tenant: deny.
-- [ ] Inactive Distributor, Location, Company, Concern, DB Point or Depot: deny.
-- [ ] Missing/ambiguous/inactive operational Distributor assignment: deny.
-- [ ] User cannot submit for another Distributor by changing distributor_id.
-- [ ] Tenant membership alone does not grant Primary operational permissions.
-- [ ] Supply Chain role assignment alone does not grant Primary permission.
-- [ ] No implicit Admin/Finance bypass.
-- [ ] Unknown role alias or permission key fails closed.

-- F. Backfill and operations
-- [ ] Dry-run is read-only and reports every missing/mismatched tenant pair.
-- [ ] Dry-run reports missing/duplicate active membership and invalid hierarchy/Depot.
-- [ ] No tenant mapping is inferred from names, codes, region or profile.
-- [ ] Primary submit permission remains disabled while unresolved rows exist.
-- [ ] Audit logs contain actor, target, tenant, operation ID and result, but no credentials or secrets.
