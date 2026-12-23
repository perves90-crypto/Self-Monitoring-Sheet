# Phase 8 — Multi-Tenant Database Foundation Design

Status: design only; no SQL has been applied to Production.

## Verified Production baseline (2026-12-23)

- Supabase project: `self-monitoring-sheet`, PostgreSQL 17.12, healthy.
- Public base tables observed are RLS-enabled.
- Existing hierarchy is `org_units` (zone/division/region/asm_area/db_point/so), `user_profiles`, and `user_scope_assignments`.
- Existing business tables include sales reports/lines/workflow events, daily sales entries, targets, work calendars, SKU master, team directory, audit log, role permissions and shared team-login security.
- Existing `user_scope_assignments.role` accepts `system_admin` and `admin`; neither value is a Platform Super Admin grant.
- There are no Company/Concern tables or tenant keys in the current schema.
- Live migration ledger currently contains three entries: `20261222132235`, `20261222133624`, `20261223063635`. Repository migration history has known drift/duplicate numbering. Do not replay old files to Production.

This document is an architecture contract, not an executable migration.

## Authority model

1. **Platform Super Admin** — explicit, platform-level grant for Perves IT Farm owner(s); cross-company administration.
2. **Company Admin** — membership in exactly the company or companies assigned; manages company profile and that company's concerns.
3. **Concern Admin** — explicit assignment to one or more concerns within one company; cannot cross company boundaries.
4. **Business roles** — SO, ASM, RSM, AGM/zone-scoped, MIS, PM, Head of Sales and existing roles retain their existing reporting scopes, constrained to their company and selected/assigned concern context.

No role string, email domain, client-side flag, user-editable metadata or existing `admin`/`system_admin` assignment may implicitly create Platform Super Admin authority.

## Proposed foundational relations

Names are proposed; they must be checked against the complete schema and naming conventions before migration generation.

### `platform_admin_memberships`
- `user_id` PK/FK to `auth.users`
- `granted_at`, `granted_by`, `revoked_at`, `revoked_by`, mandatory reason/audit reference
- No public self-service INSERT/UPDATE/DELETE. Provision/revoke only through a narrowly authorized server-side operation and append-only audit.

### `companies`
- UUID primary key; immutable unique `company_code`
- Editable `name`, full address fields, contact details, active/suspended status, timestamps
- Company profile changes audited; company code cannot be silently reassigned.

### `concerns`
- UUID primary key; immutable `concern_code`
- Required `company_id` FK, editable name/details, status and timestamps
- Unique concern code within company; all concern reads/writes prove parent company membership.

### `company_memberships`
- `company_id`, `user_id`, constrained administrative/business membership role, active dates/status
- Company Admin assignments are explicit; no cross-company membership by implication.

### `concern_memberships`
- `company_id`, `concern_id`, `user_id`, assigned concern role, active dates/status
- Composite FK/constraint ensures concern belongs to the same company; Concern Admin is always scoped to an assigned concern.

The platform membership relation is separate from customer company membership. Platform Super Admin status is never stored in a customer-editable profile or role-permissions row.

## Tenant-key rollout contract

- Introduce `company_id` on tenant-owned business tables as an additive, initially nullable field, with indexed FK and validated same-tenant relationships.
- Add `concern_id` only where a record genuinely belongs to one concern. Company-wide records may have NULL concern, with explicit policy semantics; NULL must never mean "all companies".
- Tenant-scope `org_units`, profiles/memberships, SKU master, targets, sales/report/line/workflow data, calendars, team directory, approval/audit events, permissions and stock/supply-chain records as applicable.
- Child rows inherit and validate tenant context from their parent; do not trust a caller-supplied company/concern ID.
- Every foreign key that connects tenant-owned records must prevent cross-company references (composite tenant-aware keys or validated triggers/constraints).
- Do not bulk-populate existing production rows with an assumed T.K Food company or concern. First produce a read-only mapping report, reconcile every legacy row's ownership, and obtain an explicit approved mapping. Unresolved rows remain quarantined/unassigned and inaccessible to customer tenants until resolved.
- Do not delete, rewrite, or duplicate existing sales, target, calendar, SKU, stock, approval, team or audit records during the additive foundation phase.

## Authorization and RLS contract

- Use server-verified identity (`auth.uid()`) and authoritative database membership records. Never authorize from `raw_user_meta_data` or browser state.
- RLS on every exposed tenant table; policies must combine `TO authenticated` with tenant membership and concern scope predicates.
- UPDATE policies require both `USING` and `WITH CHECK`; INSERT checks the caller's permitted company/concern; DELETE is separately restricted.
- Platform Super Admin bypass is explicit and auditable, not a generic `admin` role shortcut.
- Avoid policy recursion. If a helper is necessary, place it in a non-exposed schema, use a fixed empty search_path, qualify every object, restrict EXECUTE grants, validate `auth.uid()`, and keep the helper minimal. Prefer invoker rights; any SECURITY DEFINER use needs a documented bypass rationale and security review.
- Do not trust JWT app claims as the sole immediate revocation mechanism; authoritative membership checks must account for stale tokens.
- Views must preserve RLS (Postgres 15+ `security_invoker = true`) and RPCs/Edge Functions must enforce the same tenant scope. Service-role code must explicitly authorize the actor and filter every tenant query.
- Company/concern context selected in the UI is a selector, never an authorization grant.

## Safe implementation sequence

1. Freeze and inventory current schema, policies, functions, triggers, views, Edge Functions, data counts and migration ledger.
2. Add only platform/company/concern/membership foundation relations and immutable-code constraints in a new reviewed migration.
3. Add isolated authorization helpers and exhaustive policy tests using distinct users across two companies and multiple concerns.
4. Add nullable tenant keys and same-tenant constraints table-by-table; keep old behavior protected during backfill.
5. Generate a legacy ownership reconciliation report; do not infer company/concern assignment from names alone.
6. Backfill only explicitly approved mappings; validate counts, FK integrity and old/new report equivalence.
7. Enforce NOT NULL and tenant-aware RLS only after all rows are reconciled and tests pass.
8. Update Edge Functions, views, RPCs, imports/exports, login context and UI; test each role's positive and negative access.
9. Roll out in small reversible stages with pre-change backups/exports and a documented rollback plan.

## Mandatory test matrix before Production rollout

- Platform Super Admin: can administer multiple companies; grant/revoke events audited; cannot self-escalate through browser/API.
- Company Admin A: can manage Company A and its concerns; cannot enumerate/read/write Company B.
- Concern Admin A1: can manage only assigned Concern A1; cannot read sibling concern A2 or any other company.
- SO/ASM/RSM/AGM/MIS/PM/Head of Sales: preserve current role-specific reporting visibility inside assigned company/concern; no wider tenant visibility.
- Cross-company insert/update/FK substitution rejected for parent and child records.
- Stale JWT, inactive membership, revoked membership, unauthenticated user and anonymous authenticated-role session are denied appropriately.
- Views, RPCs, Edge Functions, exports, storage paths, audit trails and bulk imports cannot bypass tenant scope.
- Existing row counts, report totals, approval states, stock balances and workflow history remain unchanged after additive migration.

## Cost and deployment constraints

- Free-only. No new Supabase project, paid branch, paid runner, or paid service.
- No Production DDL or Edge Function deployment as part of this design phase.
- GitHub-hosted Actions can run the existing build/unit tests; availability/usage is subject to the repository's actual free allowance. Do not add a database service runner until its cost/allowance is confirmed.
- Production rollout is blocked until a safe database test target exists without additional cost, or a reviewed, reversible, independently verified strategy is agreed.

## Exit criteria

This phase is complete as a design artifact only. It does not claim that multi-tenancy is implemented. Implementation begins only from a new migration created through the supported Supabase CLI workflow, reviewed against current schema and migration drift, and tested away from Production.
