# Primary Distributor Account Readiness & Eligibility Registry Design

Status: design only. No executable migration, live database query, data write, permission grant, or deployment has occurred.

## 1. Purpose and boundary

Provide a Primary-owned, auditable record of whether a canonical Distributor account is currently eligible to submit a Primary Demand / DB Order.

This registry is an eligibility snapshot/control record, not:
- A replacement for canonical Distributor, Location, Company, Concern, membership, operational scope or Depot master data.
- A substitute for the live authorization checks required at every order submission.
- A new Distributor account or a second identity.
- An approval-chain configuration.
- A grant of Supply Chain, Finance, Admin or other operational permissions.

The existing Supply Chain provisioning workflow remains unchanged. The registry reads canonical shared records and stores only Primary-specific verification outcomes.

## 2. Proposed Primary-owned records

### A. `primary_distributor_readiness_checks`

One row per completed verification attempt:
- `id` UUID primary key.
- `company_id`, `concern_id` tenant scope.
- `distributor_id` canonical Distributor FK.
- `user_id` Auth identity checked.
- `location_id` canonical Distributor Location.
- `assigned_depot_location_id` canonical assigned Depot.
- `readiness_status`: READY / BLOCKED / REVIEW_REQUIRED.
- `issue_codes` text array (stable machine-readable codes).
- `check_version` and `policy_version`.
- `source_snapshot_at` and `checked_at`.
- `checked_by` actor or trusted system identity.
- `evidence_reference` opaque reference to audit/report evidence; no secrets or unnecessary PII.
- `supersedes_check_id` optional link to prior check.
- `created_at`.

Immutable history: a new check creates a new row; never overwrite a previous result. Updates/deletes should be denied to application clients and controlled server-side.

### B. `primary_distributor_eligibility`

One current-state row per canonical Distributor and tenant:
- `company_id`, `concern_id`, `distributor_id` composite identity.
- `user_id`, `location_id`, `assigned_depot_location_id`.
- `current_check_id`.
- `eligibility_status`: NOT_CHECKED / READY / BLOCKED / REVIEW_REQUIRED / SUSPENDED.
- `eligible_from`, `eligible_until` (optional bounded freshness).
- `last_verified_at`.
- `invalidated_at`, `invalidation_reason`.
- `updated_at`.

This is a Primary-owned projection of the latest completed check, not an authority to override canonical master state. It must be updated only by a secured server-side process after a complete successful verification. A stale, missing or inconsistent projection fails closed.

### C. `primary_distributor_eligibility_events`

Append-only lifecycle audit:
- Eligibility ID and canonical tenant/Distributor identity.
- Event type: CHECK_COMPLETED / ELIGIBLE / BLOCKED / REVIEW_REQUIRED / INVALIDATED / SUSPENDED / REACTIVATED.
- Previous and new status.
- Check ID, issue codes, reason and evidence reference.
- Actor/system identity and timestamp.
- Request/correlation ID.

Do not store credentials, password material, payment details or bearer tokens.

## 3. Eligibility evaluation rules

A Distributor may become READY only when every required check succeeds against current canonical data:
1. Distributor is active and points to the expected Auth user.
2. Linked Location exists, is active and has `location_type='distributor'`.
3. Company and Concern exist, are active, and the Concern belongs to that Company.
4. Active `user_concern_memberships` exists for the exact user, Company and Concern.
5. Active operational Distributor scope exists and resolves to the canonical DB Point.
6. Active Supply Chain Distributor role assignment matches the canonical Location and exact tenant pair, where required by the verified schema.
7. Division → Region → Area → DB Point ancestry is active and consistent.
8. Assigned Depot exists, is active, is a Depot, and belongs to the same Company/Concern.
9. There are no duplicate or ambiguous active mappings.
10. The audit query/schema/check version is current and every required check ran successfully.
11. The explicit Primary submit permission is independently granted and valid.

Important: a READY registry status is necessary but not sufficient. The authorization helper must re-check current canonical records, scope and explicit permission in the same transaction that submits the Primary order.

If any required source cannot be queried, the schema is unknown, mapping is ambiguous, or audit coverage is partial, status is REVIEW_REQUIRED. Verified invariant failures produce BLOCKED. Administrative suspension is SUSPENDED.

## 4. Freshness and invalidation

A registry result must not remain valid after source changes. Invalidate eligibility when any of the following changes:
- Distributor active state, Auth user linkage or canonical Location.
- Company/Concern pair, Company/Concern active state or user membership.
- Operational scope, DB Point or org hierarchy.
- Distributor role assignment.
- Assigned Depot, Depot active state or Depot tenant pair.
- Explicit Primary submit grant or its validity.
- Readiness policy/check version.
- Relevant tenant provisioning or mapping correction.

The eventual implementation should use database triggers or a transactional source-change event/outbox for immediate invalidation. Do not rely only on a periodic job. If event delivery is delayed or fails, the order-submit transaction must still detect the source mismatch and reject the order.

A periodic full audit may supplement invalidation, never replace transaction-time checks.

## 5. Primary Order submission gate

The future submit transaction must:
1. Authenticate actor using the session identity; ignore client-supplied actor IDs.
2. Resolve the canonical Distributor and its tenant pair.
3. Lock/read the current eligibility row and confirm READY, fresh check version and not suspended/invalidated.
4. Re-check canonical Distributor, Location, membership, operational scope, hierarchy and Depot against the values recorded in the current check.
5. Evaluate the explicit Primary submit permission for the actor and exact Distributor scope.
6. Validate current Depot stock, financial balance, SKU DP price and order totals.
7. Reserve stock and financial capacity atomically with order creation and audit event.
8. Reject and record a safe failure reason if any check fails or any source is unavailable.

No UI state or cached READY badge can authorize submission. A user cannot set or edit readiness status, check ID, tenant IDs, actor, role, Depot or permission through the client.

## 6. Status transitions

Allowed server-controlled transitions:
- NOT_CHECKED → READY / BLOCKED / REVIEW_REQUIRED
- READY → INVALIDATED / SUSPENDED / BLOCKED / REVIEW_REQUIRED
- BLOCKED → READY only after a new complete successful check and required approvals
- REVIEW_REQUIRED → READY only after schema/source ambiguity is resolved and a new complete check succeeds
- SUSPENDED → READY only after an authorized reactivation decision and a new complete successful check

Every transition writes an append-only event. No direct client transition is allowed.

## 7. RLS and security contract

- Enable RLS on all Primary-owned tables.
- Revoke direct INSERT/UPDATE/DELETE from anon and authenticated clients.
- No client policy may allow a user to self-mark READY or alter audit history.
- Read visibility must be separately scoped by the existing approved Primary reporting permissions; do not assume all RSM/ASM/SO/Admin roles may view all tenant data.
- Use narrowly scoped service/server functions with explicit authorization and fixed search_path.
- Avoid broad service-role exposure to browser clients.
- Composite tenant identity must be enforced by foreign keys/unique constraints where possible.
- Keep event history append-only and prevent UPDATE/DELETE, including privileged application paths.
- No Finance/Admin bypass is implied.

## 8. Backfill and activation plan

1. Confirm exact live schema and applied migration set.
2. Run the read-only readiness audit with full population coverage.
3. Review every BLOCKED/REVIEW_REQUIRED account with the data owner.
4. Resolve Company/Concern source and shared provisioning ownership separately.
5. Create registry tables only after schema, key and RLS review.
6. Backfill only from verified canonical source rows, preserving the audit check ID and snapshot; do not infer tenant values.
7. Keep all Distributor eligibility disabled until a new complete audit and required approvals are recorded.
8. Run staging security, invalidation, concurrency, stale-snapshot and order-submit tests.
9. Enable only explicitly approved Distributor identities and scope.
10. Re-run readiness audit and monitor invalidation events.

## 9. Required unresolved decisions

- Confirm authoritative Company/Concern source and authorized Admin tenant-selection rule.
- Confirm live migration state and exact deployed table/column/constraint definitions.
- Confirm whether Distributor role assignment must be present and primary for eligibility, and verify exact role aliases/cardinality.
- Confirm who may view readiness reports and per-Distributor issue details.
- Confirm check freshness policy (event invalidation is primary; optional maximum age is still to be decided).
- Confirm accountable owners and approvers for READY activation.
- Confirm explicit Primary Submit permission grant source and scope.

Until these are resolved, this remains a design only. Do not create the tables, backfill records, grant permissions, modify shared provisioning, enable Primary submission, or deploy to Production.
