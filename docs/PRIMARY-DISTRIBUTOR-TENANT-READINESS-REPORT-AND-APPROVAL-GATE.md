# Primary Distributor Tenant Readiness Report & Approval Gate

Status: design specification only. No live Supabase query, SQL execution, data repair, permission grant, migration, or production action has occurred.

## 1. Report objective

Provide an auditable decision record for whether Distributor accounts may use the new Primary Demand / DB Order System. The report must distinguish:
- What was actually checked.
- What could not be checked because schema or migration state was unavailable.
- Which Distributor records have specific exceptions.
- Whether the overall Primary Distributor submission gate may be considered for approval.

The report is not an approval workflow for Primary orders and does not change the previously unapproved order-approval chain.

## 2. Report header and provenance

Every generated report must include:
- Report ID and generation timestamp (UTC and Asia/Dhaka display).
- Environment identifier (development / staging / production); never expose secrets or connection strings.
- Repository commit SHA and SQL draft version/hash.
- Confirmed migration identifiers and actual applied status, especially Phase 31B.
- Read-only execution identity/role and confirmation that write privileges were unavailable.
- Data snapshot timestamp or transaction snapshot reference.
- Total Distributor rows evaluated and any rows excluded, with exclusion reasons.
- Query/schema validation status and reviewer notes.

If any provenance field needed to interpret the results is unavailable, mark the report **REVIEW REQUIRED**, not READY.

## 3. Per-Distributor result

One row per canonical Distributor:
- Distributor ID, user ID, DB ID/name/code and linked Location ID.
- Company ID and Concern ID.
- Assigned Depot Location ID.
- Overall result: READY / BLOCKED / REVIEW REQUIRED.
- Issue codes and issue count.
- Check coverage: complete / partial / not run.
- Approved exception reference, if one exists; an exception must not silently convert a failed security invariant into READY.

Avoid displaying passwords, authentication tokens, phone numbers, payment details or other unnecessary personal data.

### Result definitions

**READY**
- Every required schema object/column has been confirmed.
- Every required check ran successfully.
- Tenant pair, membership, active status, hierarchy, operational scope, Distributor role and Depot relationship are all consistent.
- No unresolved issue code exists.
- No unresolved exception or ambiguous mapping exists.

**BLOCKED**
- At least one verified account-level invariant failed (missing membership, cross-tenant mismatch, inactive account, invalid hierarchy, missing assignment, invalid Depot, etc.).
- The Distributor cannot submit Primary orders.

**REVIEW REQUIRED**
- The query could not be safely run or validated.
- Migration state is unknown, required columns are absent, schema differs from the reviewed source, a role alias/cardinality rule is ambiguous, or the report lacks complete coverage.
- This status is not equivalent to READY and must fail closed.

## 4. Aggregate summary

The report summary must show:
- Total Distributor accounts.
- READY count.
- BLOCKED count.
- REVIEW REQUIRED count.
- Total issue occurrences by issue code.
- Unique affected Distributor count by issue code.
- Missing tenant-pair count.
- Missing/mismatched tenant-membership count.
- Invalid hierarchy count.
- Missing/duplicate operational scope count.
- Missing/duplicate Distributor role count.
- Invalid/missing/cross-tenant Depot count.
- Accounts not evaluated and reason.

Counts must be calculated from the same consistent snapshot. Do not infer total readiness from an empty issue list if the audit did not evaluate every canonical Distributor.

## 5. Global Primary submission gate

The global gate has three states:

| Gate state | Condition | Runtime behavior |
|---|---|---|
| CLOSED | Any BLOCKED Distributor, unresolved REVIEW REQUIRED result, incomplete audit coverage, or unapproved provisioning dependency | Distributor submission denied; do not issue submit grants |
| CANDIDATE FOR APPROVAL | Full audit coverage, zero BLOCKED and zero REVIEW REQUIRED, but required owner approvals are not recorded | Submission remains disabled |
| APPROVED / ENABLED | All technical checks pass, required owners explicitly approve, provisioning dependency is resolved, and an authorized release is separately approved | Enable only the approved Primary submit permission and only for READY Distributor identities |

A zero-issue report is necessary but not sufficient to enable submission.

## 6. Approval evidence required

Record explicit approvals as separate, attributable decisions:
1. **Data ownership approval:** confirms Company/Concern mapping and all exception resolutions are sourced and correct.
2. **Identity/provisioning approval:** confirms the shared Distributor provisioning path creates consistent Location, Distributor, profile, operational assignment, role assignment and tenant membership.
3. **Security approval:** confirms Primary authorization independently checks authenticated identity, tenant membership, operational scope and explicit Primary permission; all deny tests pass.
4. **Business approval:** confirms which Distributor accounts are eligible to submit and the intended operational scope.
5. **Release approval:** explicit authorization to apply the approved migration/configuration and enable the permission in the named environment.

These are approval evidence categories, not newly created application roles. The actual approving people and authority must be supplied by the organization; this design does not invent an approver or grant authority to Admin/Finance.

Each approval record must contain decision (approve/reject), approver identity, authority basis, timestamp, environment, report ID, commit/migration references, scope, comments and revocation/supersession link. Approval must be invalidated if the underlying mapping, schema, provisioning code or report snapshot changes materially.

## 7. Safe remediation loop

1. Generate a read-only report.
2. Assign each issue to an authorized data owner outside this automated gate.
3. Resolve mapping using documentary/authoritative evidence; no guessing from DB code/name, profile or region.
4. Make corrections only through a separately approved and audited change process.
5. Re-run the complete audit on a new snapshot.
6. Compare before/after counts and record every changed Distributor.
7. Obtain required approvals against the final report ID and exact code/migration version.
8. Keep the gate closed until explicit release authorization is given.

No automatic backfill, membership creation, tenant reassignment, Depot reassignment, or account activation is allowed in this audit process.

## 8. Runtime enforcement contract

The report is not a substitute for transactional authorization. At every Primary order submission, the server must re-check:
- Authenticated actor from the session (never trust client actor/role IDs).
- Canonical active Distributor and linked Location.
- Exact Company/Concern pair and active membership for the authenticated user.
- Active operational Distributor assignment and canonical DB Point scope.
- Active hierarchy and assigned same-tenant Depot.
- Explicit Primary submit permission and READY eligibility.
- Order stock and financial limits using authoritative server-side data.

If any check fails or cannot be completed, reject the transaction. Never rely on a stale UI report as authorization. Changes to tenant mapping or account status should immediately invalidate eligibility until a new successful verification is recorded.

## 9. Current status and next technical prerequisites

At the time of this design:
- The readiness SQL exists only as a draft; it has not been executed.
- Live Supabase migration state is unconfirmed.
- Phase 31B's source migration is guarded to abort when legacy Supply Chain rows exist and requires explicit mapping first.
- The existing shared Distributor provisioning path has identified tenant-pair and tenant-membership gaps.
- No executable Primary permission helper, live grants, or enabled submit gate exists.
- No owner approval or release authorization is recorded.

Next technical step: schema-validate and harden the SELECT-only audit query against the exact live schema in a read-only environment. Do not run it against production or change any data without explicit authorization.
