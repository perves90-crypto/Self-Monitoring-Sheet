# Production Tenant Ownership Inventory & Classification

Audit date: 2026-12-25
Environment: Supabase Production, read-only metadata queries only
Project: ezfgtfkdjcfhkblnmsxl
Status: inventory and classification draft; no database writes performed.

## Executive summary

- 40 public base tables; all 40 have RLS enabled.
- 44 public RLS policies across 35 tables.
- Supabase Security Advisor reports 5 RLS-enabled tables with no direct policy; these are deny-by-default for ordinary direct access, but their SECURITY DEFINER / service workflows still require review.
- 97 public routines, 93 SECURITY DEFINER.
- 28 public non-internal triggers.
- One private Storage bucket: supply-chain-deposit-proofs; three authenticated policies (SELECT, INSERT, DELETE).
- One active Company, one active Concern, 502 active membership rows (row count, not distinct users).
- Org roots: WEST, EAST, HEAD OFFICE; all are existing Zone roots. Preserve as one Company + Concern.

## Classification rules

- PLATFORM_GLOBAL: global reference/configuration that is intentionally shared; still protect writes.
- COMPANY_TENANT: owned by one Company; require Company membership.
- CONCERN_TENANT: owned by a Concern within its parent Company; require active matching membership.
- ORG_SCOPED: business data governed by org-unit ancestry and operational assignment; must also be anchored to a Company + Concern in the future tenant model.
- USER_PRIVATE: per-user data; ownership is auth.uid() plus tenant context where it relates to tenant work.
- CHILD_INHERITED: child/audit/detail rows inherit tenant ownership through a parent row; enforce via composite tenant-safe parent relationship and RLS join.
- SENSITIVE_GLOBAL: credentials, password hashes, security settings, or platform controls; no ordinary direct table access.
- REVIEW_REQUIRED: existing policy/ownership semantics need deeper routine review before any schema change.

## Table-by-table preliminary classification

| Table | Preliminary class | Evidence / required treatment |
|---|---|---|
| companies | COMPANY_TENANT | Root tenant registry. Membership policy exists. Keep stable UUID. |
| concerns | CONCERN_TENANT | Has company_id. Preserve parent company relation. |
| user_concern_memberships | CONCERN_TENANT | Has company_id + concern_id; canonical membership relation to reuse. |
| concern_brands | CONCERN_TENANT | Concern-owned branding; derive Company via Concern. |
| concern_common_passwords | SENSITIVE_GLOBAL / CONCERN_TENANT | Concern-scoped credential material; no direct RLS policy; keep direct access closed and inspect RPC ACL. |
| concern_password_rotation_audit | SENSITIVE_GLOBAL / CHILD_INHERITED | Concern-scoped audit; no direct policy; inspect writer/read RPCs. |
| org_units | ORG_SCOPED | No tenant columns; current hierarchy contains WEST/EAST/HEAD OFFICE roots. Future mapping must anchor all three roots to the same Company + Concern. |
| user_scope_assignments | ORG_SCOPED | No tenant columns; assignment must inherit/validate tenant from org unit and Concern membership. |
| user_profiles | USER_PRIVATE / REVIEW_REQUIRED | No tenant columns; identity should remain global, while authorized profile visibility follows tenant membership + org scope. |
| team_directory | ORG_SCOPED / REVIEW_REQUIRED | No tenant columns; central employee directory currently controlled by role + org scope. Decide whether one-company directory or tenant partitioned before adding fields. |
| team_login_security | SENSITIVE_GLOBAL | No direct RLS policy; no direct exposure. Inspect exact auth/provisioning functions and grants. |
| daily_sales_entries | ORG_SCOPED | No tenant columns; read policy uses can_access_org_unit(so_unit_id). Derive tenant via org unit. |
| monthly_targets | ORG_SCOPED | No tenant columns; scope through SO/DB Point org units. |
| approval_events | CHILD_INHERITED / ORG_SCOPED | Read policy joins daily_sales_entries or actor; tenant must follow referenced record. |
| reporting_cycles | PLATFORM_GLOBAL / REVIEW_REQUIRED | Authenticated SELECT true; confirm cycles are intentionally shared or tenant-specific before change. |
| role_permissions | PLATFORM_GLOBAL / REVIEW_REQUIRED | Shared role-key config; admin write and own-role read. Decide if tenant overrides are required; do not duplicate by default. |
| sales_entry_date_unlocks | ORG_SCOPED / REVIEW_REQUIRED | No tenant columns; permission-based read. Confirm global date unlock intent and writer routines. |
| sales_entry_lines | CHILD_INHERITED | Inherits tenant/scope from sales_entry_reports; enforce safe parent linkage. |
| sales_entry_reports | ORG_SCOPED | Scope via SO unit and operational RPCs; no direct tenant columns. |
| sales_entry_workflow_events | CHILD_INHERITED | Inherits scope from report; audit immutability/actor rules need review. |
| sales_entry_approved_report | CHILD_INHERITED / REVIEW_REQUIRED | No RLS policies listed despite RLS enabled; ordinary direct access is closed. Verify exact approved-report RPC path and grants. |
| sales_work_calendar | PLATFORM_GLOBAL / REVIEW_REQUIRED | Authenticated SELECT true; decide if calendar is company-wide or concern-specific. |
| work_calendar_days | ORG_SCOPED | Scope via SO unit; future tenant comes from org hierarchy. |
| sku_items | PLATFORM_GLOBAL / REVIEW_REQUIRED | Active SKU catalog shared currently; confirm product master is company/concern-owned before SaaS multi-customer use. |
| sku_stock_documents | ORG_SCOPED | Central document JSON; DB scope helper controls rows. Need explicit Company/Concern resolution, not name-only DB code. |
| sku_stock_ledger | ORG_SCOPED / CHILD_INHERITED | DB code scope; tenant identity currently implicit. |
| ai_notifications | CONCERN_TENANT + ORG_SCOPED | Explicit company_id + concern_id; recipients and org scope also gate reads. |
| ai_notification_recipients | CHILD_INHERITED / USER_PRIVATE | User-specific recipient rows; inherits notification tenant. |
| ai_notification_comments | CHILD_INHERITED / USER_PRIVATE | Inherits notification/recipient ownership. |
| ai_notification_events | CHILD_INHERITED | Inherits notification/recipient ownership; audit read via recipient relation. |
| ai_analyst_source_status | CONCERN_TENANT | Explicit company_id + concern_id; no direct RLS policy, inspect service/RPC access. |
| ai_business_report_cache | USER_PRIVATE | Per-user cache; auth.uid() policies. For tenant reports, cache key must not permit cross-tenant reuse. |
| supply_chain_demands | CONCERN_TENANT | Explicit company_id + concern_id; workflow access via scoped helper. |
| supply_chain_demand_lines | CHILD_INHERITED | Inherits demand tenant. Add/verify tenant-safe FK path. |
| supply_chain_demand_events | CHILD_INHERITED | Inherits demand tenant; audit history. |
| supply_chain_locations | CONCERN_TENANT | Explicit company_id + concern_id; membership-based active location read. |
| supply_chain_role_assignments | CONCERN_TENANT / ORG_SCOPED | Explicit company_id + concern_id and optional org/location. |
| supply_chain_master_import_runs | CONCERN_TENANT / SENSITIVE_GLOBAL | Explicit company_id + concern_id; no direct RLS policy, likely RPC-only. Verify function grants and actor checks. |
| supply_chain_depot_inventory_batches | CHILD_INHERITED / CONCERN_TENANT | No tenant columns; tenant inherited from depot_location_id → supply_chain_locations. |
| supply_chain_depot_inventory_ledger | CHILD_INHERITED / CONCERN_TENANT | No tenant columns; tenant inherited from depot location and batch; immutable trigger. |
| sales_entry_date_unlocks | ORG_SCOPED / REVIEW_REQUIRED | Permission-based read; do not assume tenant-global without inspecting mutation routines. |

## RLS observations requiring explicit review

1. All 40 tables have RLS enabled; this is positive but not proof of tenant isolation.
2. Five tables have no direct policies, matching Supabase Security Advisor: ai_analyst_source_status, concern_common_passwords, concern_password_rotation_audit, supply_chain_master_import_runs, and team_login_security. Keep direct access closed unless a reviewed RPC/service path is intended. sales_entry_approved_report also had no row in pg_policies; verify its relation kind and RLS status separately before classifying it as a sixth table.
3. RLS policy review shows many policies delegate to SECURITY DEFINER helpers. With 93 such public routines, a full function-by-function audit is a prerequisite before claiming tenant isolation.
4. Foreign key catalog query returned no visible FK entries for these tables in this snapshot. Verify constraints by schema-qualified catalog query and inspect migration history; do not assume referential integrity exists.
5. Supply Chain tables have explicit Company/Concern scope, but many child tables inherit tenant through parent IDs. Add composite tenant-safe references only after validating all current rows and write paths.
6. Storage proof bucket is private and has explicit authenticated policies tied to demand visibility / upload authorization. Preserve this relationship.
7. Some global read policies (reporting_cycles, sales_work_calendar, sku_items) may be intentional. Product decisions are required before converting them to tenant-scoped.

## Safe next implementation sequence

1. Correct and verify the complete table inventory, including sales_entry_approved_report and all catalog relations.
2. Export routine definitions in controlled batches and classify each SECURITY DEFINER routine by tenant context, actor check, search_path, ACL, and caller.
3. Build parent-child tenant lineage graph for all ORG_SCOPED and CHILD_INHERITED tables.
4. Validate current data: every org root and descendant maps to the existing Company + Concern; no new Company/Concern for WEST/EAST/HEAD OFFICE.
5. Design additive tenant columns only for tables where tenant cannot be safely derived; prefer lineage via parent references when appropriate.
6. Add composite FKs and RLS only after preflight proves zero orphan/cross-tenant rows.
7. Run exact migrations against disposable PostgreSQL 17 using a production-shaped fixture; test cross-tenant SELECT/INSERT/UPDATE/DELETE, RPCs, Storage, membership revocation, and tenant switch.
8. Request separate approval before Production migration, merge, or deployment.

## Explicit non-actions

- No Production DDL/DML, backfill, grants, policy changes, or function changes were made during this audit.
- No Production migration, merge, or deployment was initiated.
- No Company/Concern or employee records were modified.

## SECURITY DEFINER function audit — first pass

Production catalog and Supabase Security Advisor snapshot (2026-12-25):

- 93 public SECURITY DEFINER routines.
- 52 are executable by authenticated; 41 are not executable by authenticated (typically trigger/service-only).
- 1 is executable by anon: `public.is_founder_system_owner()`.
- 0 have EXECUTE granted to PUBLIC as a role in the effective privilege check; anon and authenticated grants are separately visible.
- All 93 have a fixed function-level search_path. 67 set search_path to public; the rest use pg_catalog/public or a restricted public/pg_temp combination.
- public schema CREATE is false for PUBLIC, anon and authenticated, reducing the risk of untrusted object injection into the public schema.
- One SECURITY DEFINER function contains dynamic SQL: `rls_auto_enable()`. The observed statement uses format('%I', schema_name/table_name) for identifier quoting and is not directly executable by anon/authenticated; inspect its event-trigger attachment and owner in the next pass.
- Supabase Security Advisor also reports leaked-password protection disabled. This is an Auth project setting, not changed during this database audit.

### Confirmed observations

1. `is_founder_system_owner()` is SECURITY DEFINER, fixed to pg_catalog/public, and its body returns true only when auth.uid() equals the immutable Founder Auth UUID and an active profile matches the verified Founder phone. Anonymous calls have auth.uid() = NULL and therefore return false. However, anon EXECUTE is unnecessary exposure for a role predicate. Recommend revoking anon EXECUTE while preserving required authenticated/internal use; do not change Production until separately approved.
2. `is_team_admin()` delegates Founder recognition to `is_founder_system_owner()` and otherwise checks an active primary admin scope. This matches the intended Founder-vs-ordinary-admin distinction at the helper level; still test all caller paths and tenant boundaries.
3. Sales Entry write/approval RPCs inspected (including `sales_entry_submit` and `sales_entry_approve`) explicitly require auth.uid() and use SO scope/role checks. Continue full review of edit/delete/rollback/date-unlock routines and cross-tenant data lineage.
4. Supply Chain demand submission with explicit Company/Concern parameters checks active membership, validates same-Concern Distributor/Depot and ASM assignments, and writes Company/Concern IDs. Master import preflight checks active membership and limits the role to assigned Admin Department / Distribution Manager or Founder; commit invokes preflight before writes. Continue checking all workflow transitions and location/role assignment RPCs.
5. SKU stock write RPCs inspected require auth.uid(), SKU & Stock edit permission, and DB Point access checks. Current scope helper resolves DB codes through operational scope rather than explicit Company/Concern columns; this remains a key SaaS tenant-lineage gap to resolve before adding a second Company.
6. Notification contact/follow-up/comment RPCs inspected check the caller's recipient row and active Company/Concern membership; scope filtering is also applied for manager follow-up.
7. Two service-only routines still use `auth.role()` to test service_role (`create_company_with_initial_concern`, `set_concern_common_password`). Supabase guidance now prefers explicit role/grant contracts over auth.role() checks; because these routines are not callable by authenticated/anon in current ACL, treat as modernization work, not a confirmed exploit.
8. 52 authenticated-callable SECURITY DEFINER routines are not automatically vulnerabilities: many are intended RPC endpoints and perform in-function authorization. Each must be checked for authentication, tenant membership, row scope, input validation, and whether output reveals cross-tenant data. Advisor findings are a review queue, not a blanket instruction to revoke EXECUTE.

### Initial risk register

| Priority | Finding | Assessment | Safe next action |
|---|---|---|---|
| P1 | anon can execute is_founder_system_owner() | Confirmed unnecessary exposure; current function returns false to anonymous caller, but predicate should not be public | Prepare minimal ACL migration; preserve authenticated and owner/internal calls; test anon/authenticated behavior in disposable PostgreSQL |
| P1 | Org-scoped sales and SKU stock data lacks explicit tenant columns | Architectural tenant-lineage gap; current single-company scope may be functioning | Map every org root and DB code to the single existing Company + Concern; design tenant-safe lookup |
| P1 | 93 SECURITY DEFINER routines, 52 authenticated-callable | Large privileged API surface; advisor warnings require review, not indiscriminate revoke | Finish function-by-function authorization matrix and cross-tenant tests |
| P2 | 5 RLS-enabled tables have no direct policy | Direct access is closed; likely RPC/service-only design, but callers must be verified | Trace each table's writers/readers, grants, triggers and service workflows |
| P2 | 67 functions set search_path=public | Fixed but broad search path; explicit object qualification and schema CREATE controls matter | Review unqualified object references, extensions and trigger execution paths |
| P2 | Two service-only routines use auth.role() | Deprecated-style role check | Modernize only with exact service-role integration tests |
| P2 | Auth leaked-password protection disabled | Advisor warning; account setting, not changed | Review separately with explicit user approval |

### Scope and limitations of this first pass

- The function audit is metadata + selected source review, not a complete manual review of all 93 function bodies.
- No adversarial RPC calls were made against Production.
- No EXECUTE grants/revokes, function definitions, RLS policies, table data, or Auth settings were changed.
- No claim of full tenant isolation is made until all 93 routines, Edge Functions, Storage paths, triggers, and cross-tenant test cases are reviewed.
