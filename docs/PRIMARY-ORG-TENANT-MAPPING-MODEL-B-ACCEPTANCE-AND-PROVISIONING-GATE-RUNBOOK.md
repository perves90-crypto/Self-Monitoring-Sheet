# Model B — Organization Mapping Acceptance and Provisioning Gate Runbook

**Status:** Operational runbook proposal. It does not constitute owner approval of any mapping.  
**Applies to:** Primary Demand / DB Order System and its Distributor provisioning prerequisites.  
**Tenant model:** Approved Model B — Company → Concern → Zone → Division → Region → Area → DB Point → SO.

## 1. Purpose

Provide a controlled process for turning the blank evidence-intake register into an owner-approved, validated mapping without guessing tenant ownership or exposing employee/business records in the public repository.

The historical 947 Organization Unit count is a baseline only. Re-read the live catalog at execution time; never assume the count, names, codes, or hierarchy have remained unchanged.

## 2. Non-negotiable mapping invariants

Every operational Organization Unit must resolve to exactly one Company and exactly one Concern. The Concern must belong to that Company. Every parent-child edge in the operational hierarchy must preserve the exact same Company/Concern pair.

The accepted hierarchy is:

`Company → Concern → Zone → Division → Region → Area → DB Point → SO`

For each Distributor/DB record:
- the Division, Region, Area, and DB Point identifiers must form one real parent chain;
- all nodes must belong to the same Company/Concern pair;
- the canonical Distributor location must reference that exact DB Point;
- the assigned Depot must be active and belong to the same Company/Concern pair;
- the Distributor's Company/Concern membership and the user's operational scope assignment are separate checks; neither alone grants Primary submit permission.

Do not derive Company/Concern from names, codes, geography, Depot labels, email domains, or a current user's membership.

## 3. Controlled evidence intake

1. Re-read the live Organization Unit catalog and export a dated baseline under restricted business access.
2. Reconcile the baseline against the evidence-intake template. Every live unit must be accounted for exactly once.
3. For each proposed mapping, capture the source document/reference, accountable owner, approval date, and the exact Company and Concern identifiers.
4. Record parent and child identifiers, not just display names.
5. Keep unresolved, disputed, inactive, duplicate, or missing-evidence records explicitly marked as exceptions. Do not silently omit them.
6. Obtain written approval from the accountable business owner for the complete mapping package and from the Company/Concern authority for tenant ownership.
7. Store the completed mapping register and source evidence in an approved restricted business location. Do not commit real employee, Distributor, account, or ownership data to this public repository.

## 4. Required validation outcomes

The validator must produce a deterministic report with totals and row-level exception identifiers. It must not auto-correct or infer mappings.

| Check | Pass condition | Failure action |
|---|---|---|
| Catalog coverage | Every current live unit is represented once | Stop; reconcile missing/extra rows |
| Tenant assignment | Exactly one valid Company and Concern per in-scope unit | Stop; owner evidence required |
| Concern ownership | Concern belongs to the assigned Company | Stop; resolve with owner |
| Parent chain | Every parent exists and matches the expected hierarchy | Stop; correct source evidence |
| Tenant continuity | Parent and child have identical Company/Concern pair | Stop; no partial acceptance |
| Duplicate assignment | No unit has conflicting or repeated mappings | Stop; resolve duplicate |
| Distributor DB Point | Exact DB Point is in the selected Area chain | Stop; correct ownership/location |
| Depot assignment | Depot is active and in same tenant | Keep Distributor provisioning blocked |
| Approval traceability | Required owner approvals and evidence references exist | Keep package pending |
| Exception handling | Every exception has an owner and disposition | Keep package pending |

The report must distinguish **PASS**, **FAIL**, and **UNRESOLVED**. An unresolved record is not a pass. A package with any failure or unresolved in-scope record is not eligible for provisioning.

## 5. Review and sign-off sequence

1. **Catalog custodian:** certifies the live Organization Unit export and extraction timestamp.
2. **Operational hierarchy owner:** confirms parent-child relationships and the complete Zone-to-SO hierarchy.
3. **Company/Concern owner:** confirms exact tenant ownership for every in-scope unit.
4. **Distribution owner:** confirms Distributor identity, canonical DB Point, and active Depot assignment.
5. **Independent reviewer:** checks evidence references, duplicate detection, exception disposition, and validator output.
6. **System owner:** records the accepted mapping package version/hash and the sign-off references. This records approval; it does not itself write mappings into Production.

The person preparing the mapping should not be the sole approver of tenant ownership.

## 6. Provisioning gate

Distributor provisioning remains blocked until all of the following are true:

- the complete live catalog has been reconciled;
- every required mapping has documentary owner approval;
- validation has zero FAIL and zero UNRESOLVED rows in the provisioning scope;
- Company/Concern membership and operational scope assignment are independently verified;
- the exact DB Point and active same-tenant Depot are confirmed;
- the Model B provisioning coordinator, idempotency/recovery protocol, and secured server-side RPC have passed review and disposable tests;
- the production migration and deployment have separately received explicit authorization.

Passing this mapping runbook does not automatically authorize creating Auth users, Distributor records, or Primary orders.

## 7. Safe execution and audit requirements

- First validate against a disposable staging fixture or read-only export; do not write Production during intake.
- Record source catalog timestamp, mapping package version/hash, validator version, reviewer, and approval references.
- Preserve prior accepted mapping versions; corrections should create a new version with a reason and approver.
- Do not delete or overwrite Auth users to compensate for a failed provisioning attempt.
- Provisioning retries must use durable idempotency and reconcile ambiguous Auth outcomes before taking further action.
- Keep logs free of passwords, access tokens, bank credentials, and unnecessary personal data.

## 8. Explicitly out of scope

This runbook does not:
- assign Company/Concern to any real Organization Unit;
- assert that any historical mapping is correct;
- create or alter database schema, RLS, RPCs, Edge Functions, Auth users, or Storage;
- run a Production migration or data update;
- grant Primary submit permissions;
- enable Depot stock reservations or payment posting.

**Release gate:** No Distributor Primary Demand submission should be enabled for a DB Point until its full Model B tenant mapping, membership, operational scope, canonical location, and active Depot assignment are all validated and approved.
