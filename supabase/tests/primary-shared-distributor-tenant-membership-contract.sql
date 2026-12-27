-- NON-EXECUTABLE CONTRACT: shared Distributor tenant membership provisioning
-- Review/test plan only. No SQL statements execute in this file.

-- TENANT SOURCE / AUTHORIZATION
-- [ ] Tenant pair comes from a trusted server-side source or authorized selection.
-- [ ] Caller authority to create within the exact Company/Concern is verified.
-- [ ] Missing, inactive, ambiguous or mismatched tenant pair fails closed.
-- [ ] Client-supplied tenant IDs alone never establish authority.

-- ATOMIC LINKAGE
-- [ ] Location, Distributor role assignment and membership use one exact Company/Concern pair.
-- [ ] Location DB Point equals canonical Distributor DB Point.
-- [ ] Depot is active and has the exact same tenant pair.
-- [ ] Distributor, profile, operational scope, role assignment and membership all reference same Auth user.
-- [ ] Any database insert failure rolls back all business-table changes and code sequence update.

-- LEAST PRIVILEGE
-- [ ] Tenant membership role is least-privilege and does not grant operational actions.
-- [ ] Membership alone does not grant Primary Submit, Supply Chain approval, Finance or Admin.
-- [ ] No implied Finance/Admin bypass is created.

-- AUTH ORCHESTRATION
-- [ ] Request idempotency prevents duplicate Auth user, Distributor, Location and code.
-- [ ] Concurrent requests cannot allocate duplicate DB Codes.
-- [ ] Compensation can delete only the Auth user created by the current request.
-- [ ] Failed compensation is recorded for safe operator recovery.
-- [ ] Secrets and credentials never enter logs.

-- LEGACY DATA
-- [ ] Existing Distributor mappings are read-only audited first.
-- [ ] No Company/Concern inferred from names, codes, Depot or geography.
-- [ ] Every correction has authoritative evidence and separate approval.
-- [ ] Full readiness audit is rerun after approved remediation.

-- REGRESSION / RELEASE
-- [ ] Existing Supply Chain demand workflow regression suite is unchanged and passes.
-- [ ] Cross-tenant positive/negative RLS tests pass in staging.
-- [ ] No Production migration, data repair, permission grant or deploy without separate approval.
