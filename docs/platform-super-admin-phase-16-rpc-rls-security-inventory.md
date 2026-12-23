# Phase 16 — Remaining Database RPC and RLS Security Inventory

## Purpose

Create a source-based inventory of the database authorization surface outside the focused Edge Function, Distribution Setup, and Supply Chain reviews in Phases 12, 14, and 15. This is a discovery and prioritization phase, not an authorization certification.

## Scope and method

Reviewed the SQL migration files currently present under `supabase/migrations/` on the repository main branch. Static source inspection identified declared `CREATE OR REPLACE FUNCTION` routines, occurrences of `SECURITY DEFINER`, and created RLS policies. The inventory includes migrations 0001–0027, 0029–0032, and the timestamped monthly-target migration.

The repository migration set is not identical to the live Supabase migration ledger. Therefore, a function or policy found here is not proof that it exists in production, and absence from this source inventory is not proof that it is absent from production. No migration was applied and no production database was queried or changed in this phase.

## Authorization surface discovered

| Domain | Source areas | Candidate routines / policy surface | Tenant-security review priority |
|---|---|---|---|
| Organization hierarchy and identity | 0001–0007, 0011–0013, 0022 | Parent validation, descendant/access helpers, scope assignment validation, global/team admin helpers, team-directory provisioning and sync, pending DB-point assignment | Critical |
| Sales entry and approvals | 0008–0010, 0015–0016, 0018–0019 | Actor-role and SO-scope helpers; submit/edit/approve/delete/rollback; calendar and date-unlock administration; audit writes; action permission enforcement | Critical |
| Role permissions | 0017–0018 | Role-permission read/write policies and permission lookup/enforcement functions | Critical |
| Target and achievement | 0020–0021, 0032, timestamped target migration | Save/delete, owner options, report, area options, DB-point creation, SO-owner enforcement, panel access | High |
| SKU master | 0014, 0023 | SKU synchronization and central SKU read policies | High |
| SKU & Stock | 0023–0027 | DB access/edit predicates, transfer save/commit, stock snapshot save, ledger capture, document and ledger RLS | Critical |
| Supply Chain | 0029 | Reviewed separately in Phase 15; retain as a dependency for future cross-module checks | Critical |
| Distribution Setup | 0030–0031 | Reviewed separately in Phase 14; retain as a dependency for future cross-module checks | Critical |
| Dashboard reporting | 0032 | Target reporting access extension | High |

## Cross-cutting risks to verify in the next code-level reviews

1. **Legacy global-admin helpers:** identify every call site of `is_global_admin`, `is_team_admin`, and related role-existence predicates. Confirm that legacy `admin` or `system_admin` cannot confer Platform Super Admin authority and that every tenant-sensitive action requires an explicit Company/Concern membership.
2. **Security-definer boundaries:** inspect each routine's complete body, owner, EXECUTE grants, caller identity source, `search_path`, and every table/RPC it invokes. A SECURITY DEFINER marker or service-role-only grant does not establish tenant isolation.
3. **Tenant context propagation:** verify Company and Concern ownership is derived from trusted server-side identity and immutable parent records, not accepted as an unvalidated client parameter.
4. **Operational scope preservation:** verify SO-own, ASM-area, RSM-region, AGM-zone, and MIS/PM/Head-of-Sales visibility independently from administrative capabilities.
5. **RLS consistency:** compare parent, child, history, audit, export, and reporting policies. A child-row policy must not widen access beyond its parent record's tenant and operational scope.
6. **Null-scope semantics:** determine whether NULL means platform-wide, Company-wide, or invalid. It must never become an accidental cross-Company wildcard.
7. **Write integrity:** test cross-tenant foreign-key substitution, unauthorized owner changes, stale/inactive memberships, concurrent workflow transitions, rollback, and audit-log side effects.
8. **Production parity:** reconcile every reviewed routine and policy against the actual live schema immediately before any implementation proposal. Repository migrations and the live ledger have known drift.

## Recommended review sequence

- **Phase 17:** deep authorization review of core identity, organization hierarchy, team directory, and role-permission routines.
- **Phase 18:** deep review of sales-entry workflow, approval, calendar, rollback, and audit routines.
- **Phase 19:** deep review of SKU master and SKU & Stock RPC/RLS behavior, including data-preservation and atomicity contracts.
- **Phase 20:** deep review of Target & Achievement reporting and write paths.
- After these reviews, consolidate cross-domain negative tests against the actual application schema in the free ephemeral PostgreSQL harness. Synthetic tests must be clearly labelled and must not be represented as production-policy verification.

## Safety and limitations

- Documentation and static source inventory only; no production SQL, RLS policy, Edge Function, Auth user, secret, or deployed configuration changed.
- No paid Supabase project/branch, paid runner, subscription, or external paid service used.
- No existing T.K. Food records were assigned to a guessed Company or Concern.
- No Platform Super Admin identity was inferred or promoted.
- Existing sales, approvals, user, SKU, stock, distributor, and report data remain untouched.
- Market Return remains paused and out of scope.
- This phase does not authorize production DDL, migration replay, or deployment.

## Exit condition

Phase 16 establishes a review queue only. Each domain must receive a code-level authorization review, explicit negative tests, and live-schema reconciliation before tenant-aware implementation is considered.
