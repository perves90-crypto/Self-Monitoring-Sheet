-- NON-EXECUTABLE CONTRACT: Primary authorization helper and atomic order submit
-- Checklist only. No SQL statements execute here.

-- AUTHENTICATED IDENTITY / TENANT
-- [ ] Null auth.uid() is denied.
-- [ ] Spoofed actor, tenant, role, DB Point, Area, Region, Depot and grant IDs are ignored/denied.
-- [ ] Distributor user can submit only for their canonical active Distributor.
-- [ ] SO/ASM/RSM can submit only within verified DB Point/Area/Region scope respectively.
-- [ ] Missing or duplicate active assignments fail closed.
-- [ ] Missing tenant membership, inactive tenant, mismatched Location or Depot tenant is denied.
-- [ ] Unknown role aliases and unverified Admin mapping are denied.
-- [ ] No implicit Finance/Admin bypass exists.

-- ELIGIBILITY / PERMISSION
-- [ ] NOT_CHECKED, BLOCKED, REVIEW_REQUIRED, SUSPENDED, expired or invalidated eligibility is denied.
-- [ ] Stale readiness snapshot compared with changed source records is denied.
-- [ ] Missing, expired, revoked or wrong-scope explicit Submit grant is denied.
-- [ ] READY state alone does not grant permission.

-- PRICING / TAX / FINANCE
-- [ ] Server reads SKU Master DP Rate; TP Rate and client price are ignored.
-- [ ] DP Rate and SKU identity are snapshotted.
-- [ ] Unresolved VAT inclusion/exclusion or tax configuration blocks submission; absent applicable rule means VAT zero.
-- [ ] Money uses integer paisa; over-limit by ৳0.01 is denied.
-- [ ] Pending, failed, reversed and unverified payments are unavailable.
-- [ ] Payment already posted to Advance Balance is not counted twice.
-- [ ] Concurrent submissions cannot reuse payment allocations or overspend account capacity.

-- DEPOT STOCK
-- [ ] Client Depot and stock figures are ignored; Depot is resolved from canonical Distributor.
-- [ ] Expired, damaged, blocked and otherwise ineligible batches are excluded per approved policy.
-- [ ] Carton quantities accept no more than 3 decimal places.
-- [ ] Available quantity subtracts source reservations and active Primary reservations.
-- [ ] Primary reservation rows do not overwrite Supply Chain quantity_reserved.
-- [ ] Batch locks coordinate with every source stock writer.
-- [ ] If writer/lock compatibility is unverified, reservation is denied.
-- [ ] Approval reclassifies the same reservation; no second reservation is created.

-- ATOMICITY / CONCURRENCY
-- [ ] Order header, lines, stock reservations, financial allocations and audit event commit together or all roll back.
-- [ ] Duplicate idempotency key + identical payload returns original result.
-- [ ] Duplicate key + changed payload is rejected.
-- [ ] Concurrent stock and financial submissions cannot oversubscribe.
-- [ ] Deterministic lock ordering and bounded retry handle serialization/deadlock safely.
-- [ ] Business-rule denials are not automatically retried.
-- [ ] Audit captures actor, scope, decision code and correlation ID without secrets.

-- RLS / FUNCTION HARDENING
-- [ ] SECURITY DEFINER (if used) has fixed safe search_path and schema-qualified references.
-- [ ] PUBLIC execute is revoked; only intended entry path can execute.
-- [ ] No dynamic SQL from client input; no service-role secret in browser.
-- [ ] Direct client writes to order, reservation, allocation and audit tables are denied.
-- [ ] Cross-tenant reads/writes and direct RPC invocation without required auth are denied.

-- RELEASE GATES
-- [ ] Live schema, role aliases, tenant membership, Depot writer inventory and lock protocol verified.
-- [ ] Staging tests pass before any production consideration.
-- [ ] Supply Chain workflows and data remain unchanged.
-- [ ] No production migration, permission grant or deploy without separate explicit approval.
