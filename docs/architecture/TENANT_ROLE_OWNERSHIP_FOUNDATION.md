# Tenant Role & Ownership Foundation — Architecture Draft

Status: design draft only. No production schema, data, roles, policies, or application behavior is changed by this document.

## 1. Decisions that are already binding

- WEST, EAST, and HEAD OFFICE are organizational roots of the same company/concern. They are not separate tenants.
- Preserve the existing Company and Concern identity; do not create duplicate tenant roots for those three divisions.
- The verified Founder identity remains a platform-level identity check (immutable Auth UUID + verified mobile + active profile). It is not a generic tenant-owner role and must not silently grant cross-tenant access.
- Existing business roles (Admin, RSM, ASM, SO and Supply Chain roles) remain distinct from platform administration and ownership.
- Tenant isolation must be enforced in PostgreSQL/RLS and server-side functions, not only by frontend filters.
- SaaS readiness must remain portable: no paid infrastructure, external billing dependency, or vendor-specific lock-in is introduced in this phase.

## 2. Production facts observed (read-only audit, 2026-12-25)

- Supabase project is ACTIVE_HEALTHY on PostgreSQL 17.
- `public.companies` exists with UUID primary identity and company profile fields.
- `public.concerns` exists and references `company_id`.
- `public.user_concern_memberships` exists with `user_id`, `company_id`, `concern_id`, `role_key`, `is_primary`, and `is_active`.
- Current counts: 1 active Company, 1 active Concern, 502 active Concern memberships.
- `public.org_units` currently has hierarchy fields (`parent_id`, `unit_type`, `code`, `name`, active/effective dates) but the inspected schema does not show `company_id` or `concern_id`.
- `public.user_scope_assignments` currently has `user_id`, `role`, `org_unit_id`, primary/active flags, but the inspected schema does not show `company_id` or `concern_id`.
- `public.user_profiles` is identity/profile data and does not currently show tenant columns.
- Supply Chain data already uses explicit `company_id` and `concern_id` on important tables such as demands, locations, role assignments, and import runs.

These are schema observations only. The 502 count is membership rows, not a claim of 502 distinct employees. No personal records were exported into this document.

## 3. Canonical tenancy model

### Company = tenant boundary
A Company is the stable customer/tenant identity. It owns tenant configuration, domains, branding defaults, licensing state, and one or more Concerns.

### Concern = operating/business boundary inside a Company
A Concern remains a scoped business unit under a Company. It can have its own branding overrides and member/role assignments where needed. A Concern is not an independent tenant unless a future, separately approved product decision explicitly changes the model.

### Organization roots = hierarchy only
WEST, EAST, and HEAD OFFICE remain org-unit roots within the same Company + Concern. Their descendants (Division, Region, Area, DB Point, etc.) inherit that tenant boundary. They must not create separate Company or Concern records.

### User identity vs membership vs assignment
- `auth.users` / `user_profiles`: identity and personal profile; do not duplicate identity per tenant.
- `user_concern_memberships`: membership in a Company + Concern and concern-level role context.
- `user_scope_assignments`: operational job role and organizational scope; must become tenant-bound so a role/scope cannot be replayed against another Company or Concern.
- Supply Chain role assignments remain a separate domain role model but must agree with the same Company + Concern membership.

## 4. Ownership and role separation

Proposed concepts (not yet schema-approved):
1. Platform Founder: exact verified Founder identity; platform-level governance only. Keep current guard unchanged.
2. Company Owner: explicitly assigned owner of one Company; can administer tenant settings and appoint tenant administrators only within that Company.
3. Concern Administrator: delegated administration inside one Concern; cannot administer sibling Companies.
4. Business/Operational roles: existing Admin/RSM/ASM/SO and Supply Chain roles; retain their operational scopes.
5. Platform Support: if ever introduced, read-only, audited, time-bounded, and separately approved. Do not infer this role from `system_admin`.

Ownership records should be explicit, auditable, revocable, and tenant-scoped. Do not infer ownership from the first user, email domain, Founder status, or generic Admin role. Require at least one active Company Owner before owner reassignment/removal can complete. Owner changes should record actor, target, old/new state, timestamp, reason, and tenant IDs.

## 5. Tenant resolution and request security

- Resolve tenant from a verified host/domain mapping or an explicit authenticated tenant selection.
- Never trust a client-supplied `company_id` / `concern_id` alone. Verify active membership server-side on every request.
- Bind domain mappings to Company and optional Concern; enforce uniqueness and verification status before activation.
- A tenant switch must revalidate membership and refresh server-derived scope; stale UI state must not preserve prior tenant access.
- RLS policies and SECURITY DEFINER functions must use the authenticated actor, active membership, matching Company + Concern, and scoped org-unit ancestry as applicable.
- Fail closed for missing, inactive, ambiguous, or mismatched tenant context.
- Avoid broad Founder bypasses; Founder access remains tenant-bound where data is tenant-owned.

## 6. Branding, domains, licensing and portability

Future-ready metadata should be separate from authorization:
- Company-level brand defaults (name, logo, theme, support contacts).
- Optional Concern-level overrides.
- Verified domain mapping with pending/verified/disabled states.
- Licensing/subscription metadata with plan, status, limits, effective dates, and audit trail; no payment provider integration in this phase.
- Stable UUID identities and explicit foreign keys; no dependence on GitHub Pages hostname or a single Supabase project URL.
- Export/import and migration strategy must preserve Company/Concern UUIDs and tenant ownership relationships.

## 7. Required implementation gates

1. Inventory every tenant-owned table, view, RPC, Edge Function, trigger, storage bucket policy, and scheduled job.
2. Build a complete mapping from existing org roots and users to the current Company + Concern. Resolve ambiguous/unmapped rows before writes.
3. Add tenant columns/FKs only where missing, using additive nullable columns first; backfill and validate before NOT NULL/constraints.
4. Add/validate composite tenant-aware foreign keys where feasible to prevent cross-tenant references.
5. Update server functions and RLS with deny-by-default semantics; preserve existing role scopes.
6. Run disposable PostgreSQL 17 runtime tests for cross-tenant read/write denial, membership revocation, role changes, tenant switching, owner reassignment, and Founder isolation.
7. Only after review and explicit approval: apply Production migration(s), then deploy frontend changes separately, and verify real user flows.

## 8. Explicit exclusions

- No new Company/Concern rows for WEST, EAST, or HEAD OFFICE.
- No production migration or data backfill as part of this draft.
- No permission expansion for all `system_admin` users.
- No change to the Founder identity tuple or existing RSM assignment.
- No paid services, billing setup, custom-domain purchase, or hosting migration.
- No Market Return implementation.
