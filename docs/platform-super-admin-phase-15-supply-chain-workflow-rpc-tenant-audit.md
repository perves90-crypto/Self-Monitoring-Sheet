# Phase 15 — Supply Chain Workflow RPC Tenant-Security Audit

## Scope

Read-only source review of the Supply Chain demand workflow functions and RLS policies in `supabase/migrations/0029_supply_chain_demand_workflow.sql`. This review follows the Phase 12 Edge Function audit and Phase 14 Distribution Setup RPC audit.

This is a source-level audit only. It does not prove that migration 0029 is applied to the live database, and it does not execute SQL against production.

## Reviewed functions and policies

Functions:
- `supply_chain_actor_role`
- `supply_chain_has_role`
- `supply_chain_can_view_demand`
- `supply_chain_write_event`
- `supply_chain_demand_submit`
- `supply_chain_demand_edit`
- `supply_chain_demand_forward`
- `supply_chain_demand_rollback`
- `supply_chain_list_demand_recipients`

Read policies:
- active Supply Chain locations
- own Supply Chain role assignments
- authorized demand rows, demand lines, and demand events

## Findings

### F15-01 — Workflow authorization has operational scope but no Company/Concern boundary

The reviewed functions use Supply Chain role assignments, distributor/depot locations, and the existing `org_unit_is_descendant` hierarchy to scope demand actions. The reviewed schema and predicates do not carry a Company ID or Concern ID. A role assignment with a null `org_unit_id` is treated as broadly eligible in several paths.

**Required:** add explicit Company membership and Concern membership/scope to every actor, target recipient, distributor, depot, demand, line, and event check. A null operational scope must never mean cross-company access. Revalidate tenant membership inside each SECURITY DEFINER function.

### F15-02 — Recipient role helper checks role existence, not tenant or workflow scope

`supply_chain_has_role(p_user_id,p_role)` confirms that the selected user has an active primary role, but it does not bind that role to the demand's Company/Concern or its operational subtree. Some callers add a later org-unit check, but the helper itself is broader and should not be treated as a complete authorization decision.

**Required:** replace broad role-existence checks with a demand-aware recipient authorization predicate that validates Company, Concern, role, operational scope, active membership, and permitted workflow stage together.

### F15-03 — Demand visibility relies on global org hierarchy

`supply_chain_can_view_demand` allows the submitter, current assignee, or selected operational roles whose org scope is null or an ancestor of the distributor's org unit. There is no explicit tenant membership predicate in this helper. RLS policies for demand lines and events delegate to this helper, so the same omission propagates to related records.

**Required:** enforce tenant ownership in the demand row and tenant membership in the actor's assignments before evaluating operational visibility. Ensure line/event policies cannot widen visibility beyond the parent demand's Company and Concern.

### F15-04 — Submit and approval transitions accept globally identified records

Demand submission validates that selected distributor and depot locations are active, and validates the initial ASM using operational hierarchy. Forward/rollback and recipient listing similarly use operational role assignments and org hierarchy. None of these reviewed paths proves that all referenced objects and users belong to the same Company and permitted Concern.

**Required:** reject mixed-tenant distributor/depot/ASM/approver combinations; verify all referenced IDs against the demand's immutable tenant context on every transition. Tenant identity must be derived from trusted server-side records, not caller-supplied JSON.

### F15-05 — Null-scope assignments require an explicit policy

The migration treats null org scope as eligible in several role-recipient and visibility predicates. In a multi-company platform, this can unintentionally behave like a global wildcard.

**Required:** define explicit platform-wide versus company-wide versus concern-wide roles. Only a separately verified Platform Super Admin may have cross-company platform authority; operational roles must have explicit tenant membership and valid scope. Do not infer platform authority from `system_admin`, `admin`, or a null org unit.

### F15-06 — SECURITY DEFINER functions require a complete privilege and tenant review

The reviewed functions are SECURITY DEFINER and set `search_path=public`. The migration revokes and grants selected function execution privileges, but service/definer execution does not automatically enforce tenant isolation. Every function must independently validate caller identity, tenant membership, role, scope, and referenced rows.

**Required:** inventory all SECURITY DEFINER functions in all migrations, verify owner and execute grants, use a controlled search_path (including trusted schemas only), and add explicit tenant predicates. Ensure helper functions cannot be called to disclose cross-tenant information.

## Required tests before implementation

- Company A actor cannot read or mutate Company B demand, line, event, location, distributor, or depot records.
- Concern Admin can act only within assigned Concern(s), including recipient lookup and rollback.
- Company Admin cannot automatically act as Platform Super Admin.
- Null operational scope cannot cross Company boundaries.
- Same operational role in two Companies cannot cross-assign demand recipients.
- Submit/forward/rollback reject mixed-tenant IDs and stale or inactive memberships.
- RLS and direct RPC calls produce the same tenant boundary.
- Idempotent retries and concurrent transitions preserve one valid workflow history.

## Gate and limitations

- Documentation-only; no production database, Auth, Edge Function, secret, or deployment changed.
- Does not assert migration 0029 is applied to production.
- Does not authorize deploying Supply Chain functions or applying migrations before tenant-aware schema, RLS, RPCs, and tests are complete.
- Free-only: no paid Supabase project, branch, or external service.
- Existing T.K Food operational data remains unmapped until the owner supplies a verified Company/Concern mapping.
- Market Return remains paused.
