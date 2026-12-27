# Primary Demand — Organization / Tenant Mapping Decision Record

Date: 2026-12-27
Status: OWNER DECISION REQUIRED — NO MODEL SELECTED
Scope: Shared Company / Concern / Organization hierarchy / Distributor / Depot identity
Branch: `feature/ims-reminder-voice-alert`

## Why this decision blocks the live National-to-DB filter

The Primary Demand Entry screen needs to show a trusted cascade:

National → Zone → Division → Region → Area → DB / Distributor.

The existing `org_units` hierarchy establishes parent-child relationships, but the reviewed schema does not establish whether those units are global or owned by a Company/Concern. The Distributor master separately stores Division, Region, Area and DB Point IDs, while its canonical Location is a separate relation. The reviewed schema does not durably enforce that every ID belongs to one tenant-consistent chain.

A read API cannot safely decide which DB records an employee may see until the ownership rule is explicit and actual records are checked. Filtering by display names, region labels, profile text or client-provided IDs is not an acceptable substitute.

## Decision 1 — What is the ownership model for organization units?

Select exactly one model. Do not implement a hybrid without a separately documented rule.

### Model A — Global organization hierarchy

- National, Zone, Division, Region, Area and DB Point are shared global organization units.
- These units are not owned by a Company or Concern.
- Company/Concern membership is a separate access boundary for tenant-specific resources such as a Distributor, bank account, payment and order.
- A Distributor's organizational scope is validated against the global parent chain, while its Company/Concern identity is validated through its canonical Location and active membership.
- A user may see only the intersection of their operational scope and the tenant/Party permissions independently granted to them.

Choose only if the business confirms that the same organization unit may legitimately serve records across multiple Companies/Concerns.

### Model B — Tenant-owned organization hierarchy

- Every organization unit is owned by exactly one Company/Concern, or inherits ownership from an explicitly defined ancestor.
- Parent-child relationships cannot cross tenant boundaries.
- The authoritative Company/Concern mapping source must be identified.
- Existing units require evidence-based mapping and conflict review before tenant constraints can be introduced.

Choose only if the business confirms that an organization unit belongs to one tenant and cannot be shared.

### Model C — Explicit organization-to-tenant mapping bridge

- Keep existing `org_units` records unchanged.
- A separately governed mapping relation links eligible organization units (or a specified hierarchy level) to Company/Concern pairs.
- Define whether mapping is at Division, Region, Area or DB Point level; whether children inherit; whether multiple tenants may share a unit; and how effective dates and historical orders are treated.
- The bridge requires owner, audit trail, uniqueness, RLS, lifecycle, import and org-transfer rules.

Choose only if neither a fully global nor fully tenant-owned hierarchy represents the actual business.

## Decision 2 — Assigned Depot policy

Select one:
- **Same-tenant only:** assigned Depot must have the exact same Company/Concern pair as the Distributor.
- **Approved cross-tenant fulfillment:** cross-tenant Depot use is allowed only through an explicit allowlist/relationship with owner, effective dates, audit and authorization rules.

Until selected, implementation must fail closed on a tenant mismatch. Do not infer cross-tenant permission from the fact that a Depot is active.

## Decision 3 — Existing Distributor legacy mapping authority

Confirm the role/title of the business owner authorized to approve evidence for legacy Distributor → Company/Concern mapping. No row may be mapped from DB code, DB name, mobile, region, Area, Depot or current user's membership alone.

## Decision 4 — Employee scope source

Confirm that active `user_scope_assignments` plus canonical `org_units` ancestry is the authoritative source for SO/ASM/RSM/National/Zone/Division/Region/Area scope. Confirm:
- whether one user may hold multiple active assignments;
- whether exactly one assignment must be primary;
- the canonical role aliases for Primary access;
- whether an SO is scoped to one DB Point, one Area, or another explicitly defined scope.

Tenant membership `role_key` is not an operational job role and must not be used to infer SO/ASM/RSM authority.

## Implementation consequences

| Area | Model A | Model B | Model C |
|---|---|---|---|
| Org unit tenant columns | Not required for ownership | Required or equivalent enforceable ownership relation | Bridge relation required |
| Hierarchy validation | Global parent chain | Parent chain + same-tenant ownership | Parent chain + effective bridge membership |
| Distributor eligibility | Global scope + separate tenant membership | Exact tenant chain + membership | Exact bridge mapping + membership |
| National-to-DB filter | Global tree intersected with actor scope | Tenant-owned tree intersected with actor scope | Mapped tree intersected with actor scope |
| Legacy remediation | Validate global ancestry and tenant membership separately | Evidence-based tenant backfill | Evidence-based bridge rows |
| Cross-tenant Depot | Separate explicit Depot policy | Reject unless separately allowed | Reject unless separately allowed |

## Safe implementation sequence after approval

1. Record the selected model and authorized decision owner.
2. Prepare a target-specific read-only schema and data audit; no data writes.
3. Compare the actual live migration history and schema with repository migrations.
4. Produce a complete exception list with stable IDs and no inferred repairs.
5. Obtain approval for a separate remediation design.
6. Implement and test the read-only Primary entry service only after tenant, role, Party and Depot source contracts are proven.
7. Keep payment verification, balance posting, stock reservation and order submission separately gated.

## Current status / prohibited shortcuts

- No model is selected in this record.
- No Supabase migration, table, RLS policy, role, membership, permission grant, Edge Function or production data was changed.
- Do not expose `supply_chain_distributors` by relaxing its Admin-only RLS.
- Do not use `team_directory` labels as canonical DB IDs; its base policy is Admin-only.
- Do not infer Company/Concern from org names or Depot assignment.
- Do not apply the Phase 31B candidate migration as a shortcut; its reviewed empty-table guard requires a separately approved legacy mapping plan.
- Primary Submit and live Primary data access remain disabled until all relevant readiness gates pass.
