-- NON-EXECUTABLE APPROVAL-GATE CONTRACT
-- Review checklist only. No SQL statements are executable in this file.

-- REPORT PROVENANCE
-- [ ] Report includes environment, timestamp, snapshot, commit, query hash and confirmed migration state.
-- [ ] Missing provenance or schema uncertainty forces REVIEW REQUIRED.
-- [ ] Report evaluated every canonical Distributor or explicitly lists excluded rows.

-- RESULT CLASSIFICATION
-- [ ] READY requires full check coverage and zero unresolved issue codes.
-- [ ] Any verified failed invariant yields BLOCKED.
-- [ ] Partial/failed query, unknown migration state or ambiguous mapping yields REVIEW REQUIRED.
-- [ ] Empty result set with incomplete coverage is never treated as READY.

-- AGGREGATION
-- [ ] READY + BLOCKED + REVIEW REQUIRED equals evaluated canonical Distributor count.
-- [ ] Issue occurrence counts and unique affected Distributor counts are separately reported.
-- [ ] All counts derive from one consistent snapshot.

-- GLOBAL GATE
-- [ ] Any BLOCKED or REVIEW REQUIRED account keeps global submission gate CLOSED.
-- [ ] Zero issues alone moves gate only to CANDIDATE FOR APPROVAL.
-- [ ] Gate cannot become APPROVED/ENABLED without attributable owner approvals and separate release approval.
-- [ ] Approval evidence binds to exact report ID, environment, commit and migration version.
-- [ ] Material data/code/schema change invalidates prior approval.

-- RUNTIME ENFORCEMENT
-- [ ] Submission re-checks current actor, tenant membership, Distributor, operational scope, hierarchy, Depot and explicit Primary permission.
-- [ ] A stale READY report cannot authorize a transaction.
-- [ ] Missing or unavailable security check fails closed.
-- [ ] Client cannot spoof actor, role, tenant, Distributor, Depot or readiness status.

-- CHANGE SAFETY
-- [ ] Audit process performs no tenant backfill, membership creation, account activation or Depot reassignment.
-- [ ] All remediation is separate, approved and auditable.
-- [ ] No production migration, grant or release occurs without explicit authorization.
