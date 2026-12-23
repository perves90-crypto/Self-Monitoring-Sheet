# Phase 17 — Identity, Organization, Team Directory and Role-Permission Security Audit

## Scope

Static code review of repository migration sources:
- `0001_initial_schema.sql`
- `0004_role_scope_alignment.sql`
- `0005_admin_team_directory.sql`
- `0012_designation_role_account_management.sql`
- `0017_central_role_permissions.sql`
- `0018_enforce_sales_entry_action_permissions.sql`
- `0022_central_organization_hierarchy.sql`

This review assesses source-defined behavior only. The repository migration history is known to differ from the live Supabase migration ledger; therefore the findings must be reconciled against production catalog definitions before any remediation. No live database was changed.

## Findings

### F17-01 — Legacy global role helper grants organization-wide visibility

**Evidence:** migration 0012 replaces `can_access_org_unit(uuid)` so active assignments with any of `system_admin`, `national_admin`, `admin`, `mis`, or `it` bypass the hierarchy predicate. The helper is used by organization/profile/assignment and other RLS policies.

**Risk:** this helper conflates data visibility with platform authority and does not enforce Company or Concern membership. The intended MIS reporting visibility may be broad, but it must not automatically grant administrative or cross-tenant capabilities. The legacy `admin` and `system_admin` labels must never imply Platform Super Admin.

**Required:** split explicit capabilities: platform authority, Company administration, Concern administration, reporting visibility, and operational subtree access. Apply tenant membership first, then the approved role visibility. Preserve MIS/PM/Head of Sales and AGM zone visibility rules without granting provisioning or security administration.

### F17-02 — Team Directory is a global singleton with global employee uniqueness

**Evidence:** migration 0005 creates `team_directory.employee_id` as globally unique and contains no Company or Concern owner columns. Its RLS policy delegates all access to `is_team_admin()`; migration 0022 later replaces the read policy with a helper that permits team admin/global admin or selected operational scopes.

**Risk:** this model cannot represent duplicate Employee IDs in separate customer Companies and cannot isolate directory rows between tenants. Admin read/write policies are not Company-bound.

**Required:** add immutable tenant ownership and composite uniqueness for (Company, Employee ID), with Concern ownership where the directory model requires it. Backfill only after the owner approves and validates the legacy T.K. Food mapping. Preserve current employee records and identifiers.

### F17-03 — Team Admin authority is not tenant-scoped

**Evidence:** migration 0005 defines `is_team_admin()` as an active `admin` assignment. Migration 0012 changes it to require `is_primary`, but it still has no Company or Concern membership predicate. `admin_upsert_team_directory(jsonb)` relies on this helper for authorization and performs global employee-ID upsert.

**Risk:** in a multi-tenant design, an admin identity may be able to affect the shared directory rather than only its Company. This is separate from the Platform Super Admin role and must not be conflated with it.

**Required:** define Company Admin and Concern Admin capabilities independently, verify tenant membership server-side for every row in the JSON batch, reject mixed-tenant imports, and prevent role escalation. Keep Platform Super Admin bootstrap separately verified and audited.

### F17-04 — Organization hierarchy provisioning functions need caller-bound authorization

**Evidence:** migration 0022 defines SECURITY DEFINER functions `ensure_org_unit`, `provision_team_directory_hierarchy`, and trigger function `sync_team_directory_hierarchy`. The first two are revoked from PUBLIC/anon/authenticated, but the trigger path invokes them with definer rights. The hierarchy is currently global and has no tenant key.

**Risk:** after tenant columns are introduced, name/parent matching and generated codes must be tenant-specific. A trusted trigger is not a substitute for checking the tenant context of the source row. Direct function grants and trigger ownership must be verified in the live catalog.

**Required:** make hierarchy identity tenant-aware, enforce composite parent-child ownership, restrict direct execution, and ensure only an authorized directory operation can create or alter hierarchy nodes for its Company/Concern. Preserve immutable IDs and avoid accidental merging of same-named units across tenants.

### F17-05 — Team Directory scope helper depends on denormalized text matching

**Evidence:** `can_read_team_directory_row(text,text,text,text,text)` compares directory text fields against names in the assigned org-unit ancestry; SO matching compares employee ID to the assigned SO unit code. It also allows `is_team_admin()` and `is_global_admin()` to bypass those checks.

**Risk:** renamed or duplicated names, inconsistent case/spacing, and cross-tenant duplicate structures can make text-based scope ambiguous. The helper does not prove tenant ownership. Operational scope must be derived from immutable foreign keys, not user-editable display strings.

**Required:** use canonical org-unit IDs and explicit tenant membership for directory records; retain display fields only for presentation/import compatibility. Add tests for duplicate names in different Companies, changed names, inactive assignments, non-primary assignments, and parent changes.

### F17-06 — Role permission table is a global singleton keyed only by role

**Evidence:** migration 0017 defines `role_permissions.role_key` as the primary key, with a single shared action matrix per role. RLS grants full table management to `is_team_admin()`; migration 0018 lets that helper bypass the role action matrix.

**Risk:** customer Companies cannot maintain independent role policies, and a global admin helper is being used as the universal override. The permission matrix is not a tenant-aware authorization boundary by itself.

**Required:** decide whether the platform supplies immutable minimum controls and each Company may only narrow/extend within a safe capability ceiling. If customer-configurable, key permissions by Company (and possibly Concern) plus role. Keep platform security invariants non-overridable. Enforce authorization inside every RPC/Edge Function, not only the UI or a permission table.

### F17-07 — SECURITY DEFINER and grants require catalog-level verification

**Evidence:** reviewed routines use SECURITY DEFINER and commonly set `search_path = public`. Some routines revoke PUBLIC/anon and grant authenticated; trigger functions and helpers have different execution paths. Static SQL alone does not establish effective owner, grants, default privileges, or whether the deployed definition matches the repository.

**Risk:** a function can bypass ordinary RLS, and an unsafe or unexpected execution grant can expose privileged operations. A fixed `public` search path should be hardened to a controlled trusted path and schema-qualified object references.

**Required:** inventory live function owners, proconfig/search_path, EXECUTE ACLs, trigger attachments, RLS policies, table grants, and default privileges. Test direct RPC calls as authenticated users and unauthenticated roles. Use least-privilege grants and explicit actor/tenant checks inside privileged functions.

### F17-08 — Employee and organization identifiers are globally constrained

**Evidence:** employee code and directory employee ID uniqueness are global; org-unit uniqueness is `(unit_type, code)` without Company context.

**Risk:** two Companies cannot safely reuse a local Employee ID, DB code, or organization code. Global uniqueness may also cause import collisions or unintended cross-tenant identity matching.

**Required:** after owner-approved mapping, migrate to tenant-scoped composite uniqueness and ensure login resolves the Company through the already-approved trusted Host mapping before Employee ID lookup. Do not loosen uniqueness until duplicate/reconciliation reports and safe login tests pass.

## Required negative tests

- Company A Admin cannot read, insert, update, deactivate, import, or delete Company B directory rows.
- Concern Admin cannot modify users or hierarchy in unassigned Concerns.
- Legacy `admin` and `system_admin` cannot obtain Platform Super Admin capabilities.
- MIS/PM/Head of Sales receive the approved reporting visibility but cannot provision users or change security settings unless separately granted.
- AGM is restricted to the assigned Zone and cannot cross into another Zone or Company.
- SO, ASM, and RSM retain their exact own/team/Region scopes.
- Duplicate Employee IDs and org names across Companies remain isolated.
- Forged Company/Concern IDs, mixed-tenant JSON batches, inactive membership, role escalation, and direct RPC calls are denied.
- Role permission updates in one Company cannot change another Company's effective permissions.
- Trigger and SECURITY DEFINER execution cannot create cross-tenant hierarchy nodes or bypass parent-child tenant integrity.

## Remediation order

1. Reconcile live function definitions, grants, trigger attachments, RLS policies, and table constraints against this source review.
2. Approve the Company Admin / Concern Admin capability matrix (owner decision D13-03 remains pending).
3. Verify the Platform Super Admin Auth identity (D13-04 remains pending).
4. Approve and reconcile legacy T.K. Food Company/Concern mapping (D13-05 remains pending).
5. Build actual-schema tenant and role tests in the free ephemeral PostgreSQL harness before proposing schema changes.
6. Implement one narrowly scoped domain at a time with rollback and data-preservation checks.

## Safety and limitations

- Static repository source review and documentation only; no production SQL, migration, RLS policy, Auth user, Edge Function, secret, or deployment changed.
- No paid Supabase project/branch, paid runner, subscription, or external paid service used.
- Existing T.K. Food data remains unmapped and untouched.
- No Platform Super Admin identity was inferred or promoted.
- No migration replay is authorized; migration history and live schema must be reconciled first.
- Market Return remains paused and out of scope.

## Exit status

Phase 17 identifies critical global-role, global-directory, and global-permission design gaps. It is not a production security certification. The next implementation step remains blocked on owner decisions and isolated actual-schema validation.
