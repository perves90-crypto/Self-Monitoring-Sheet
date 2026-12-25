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
4. A corrected schema-qualified `pg_constraint` query confirms numerous foreign keys (including composite tenant-safe constraints in Supply Chain). The earlier empty result was a query/scope issue, not evidence that the database lacks foreign keys. However, core Sales Entry, SKU Stock and org-scope tables still lack explicit Company/Concern foreign-key lineage; review each relationship before extending tenants.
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


## Follow-up security audit — Edge Functions, event triggers, Storage, views and jobs

Read-only Production snapshot (2026-12-25). Seven Edge Functions are ACTIVE:

| Function | Version | verify_jwt | First-pass assessment |
|---|---:|---:|---|
| ai-business-insights | 7 | true | Validates caller JWT with auth.getUser(token); reads reports, units, SKU and directory data using caller JWT so table RLS applies. It then intersects requested reporting scope with directory-derived scope. Review directory-to-org-unit identity matching and target RPC tenant lineage before multi-tenant launch. |
| employee-login | 11 | false | Intentional custom credential/login endpoint: accepts Employee ID or mobile + password and then issues a Supabase Auth session. It uses service-role reads to resolve profile, active Concern memberships and Concern-scoped password hashes, then performs Auth password sign-in. Requires dedicated abuse/rate-limit, account-enumeration, lockout, credential-rotation and tenant-selection review; verify exact mode handling and that membership selection cannot ambiguously authorize the wrong Concern. |
| team-create-account | 9 | true | Verifies supplied JWT with auth.getUser, checks active primary Head Office Admin scope plus active primary Concern Admin membership, then provisions/deactivates accounts and updates profiles, org units, memberships and assignments via service role. High-impact endpoint; current implementation uses central employee directory/profile/scope records and must be made tenant-explicit before multiple Companies are onboarded. Review transactionality/partial failure and deactivation blast radius. |
| team-account-preflight | 8 | true | Verifies JWT and Admin + Concern Admin membership; performs read-only directory/profile/assignment/membership/Auth-user preflight. Its directory/profile and assignment scans are broad and should be explicitly tenant-filtered before multi-tenant operation. |
| team-auth-admin | 8 | true | Retired endpoint; returns HTTP 410 and does not perform privileged operations. |
| company-concern-setup | 7 | true | Validates JWT with auth.getUser and delegates creation to the restricted create_company_with_initial_concern RPC. Verify the RPC's platform-admin and tenant-bootstrap invariants in the remaining routine audit. |
| concern-common-password | 7 | true | Validates JWT, checks the caller's active Concern Admin or Platform Super Admin membership for the selected Concern, and writes through a restricted RPC. Uses service role for credential material; confirm error handling and password fingerprint uniqueness in the routine review. |

Important: CORS currently allows origin `*` on these functions. CORS is not authentication, and JWT/authorization checks still matter; nevertheless, production origins should be constrained where practical. The employee-login endpoint has `verify_jwt=false` because it is the pre-authentication login flow; do not simply turn JWT verification on, as that would break sign-in. Instead, test request throttling, abuse controls, generic errors, and credential verification.

### Event trigger and RLS auto-enable

- Event trigger `ensure_rls` is enabled for `ddl_command_end` and invokes `public.rls_auto_enable()`.
- The trigger and function are owned by `postgres`; the function is SECURITY DEFINER with `search_path=pg_catalog`.
- Function ACL is limited to postgres and service_role; anon/authenticated have no direct EXECUTE.
- The function only considers CREATE TABLE / CREATE TABLE AS / SELECT INTO events in the public schema and uses `format('%I.%I', ...)` identifier quoting before enabling RLS.
- No direct user-facing exploit was identified in this first pass. Continue validating exception handling and behavior for partitioned tables and future DDL.

### Storage proof bucket

- `supply-chain-deposit-proofs` is private, has a 10 MiB file-size limit, and permits only PDF, JPEG and PNG MIME types.
- Three authenticated policies exist on `storage.objects`: INSERT, SELECT and DELETE; there is no UPDATE policy.
- Upload path requires four UUID folder segments (Company, Concern, Demand, uploader user) and a UUID filename with PDF/PNG/JPG extension, then calls `supply_chain_can_upload_demand_proof(company, concern, demand, auth.uid())`.
- Read policy requires the object path to match a demand's stored `deposit_proof_path` and `supply_chain_can_view_demand(demand.id)`.
- Delete policy permits the uploader to delete only a proof that is not linked to a demand.
- This is a strong tenant-aware path design. Keep the bucket private and preserve the path/authorization contract; still inspect the helper function bodies, MIME/content validation, file size limits, and all client upload/download code.

### Views and scheduled jobs

- `public.sales_entry_approved_report` is a view, not a base table. Its definition joins `sales_entry_reports` and `sales_entry_lines` and filters approved reports. Catalog confirms `security_invoker=true`, so underlying RLS is honored for callers; the view is owned by postgres and grants SELECT to anon/authenticated/service_role, but the security-invoker option prevents owner-context RLS bypass.
- One active pg_cron job exists: job 1 runs `select public.ai_notification_run_scheduled();` every 15 minutes. The routine is postgres-owned SECURITY DEFINER, executable only by postgres/service_role, with fixed `search_path=public, pg_temp`. It enumerates active Company/Concern memberships for source-readiness upserts; then scans recent approved reports and calls a service-only processor that derives tenant rows from active SO assignments/memberships. This is not a direct user RPC, but remains a privileged scheduled path requiring cross-tenant duplicate-assignment tests.
- The catalog shows 39 enabled non-internal triggers across public/storage in this snapshot. Important application triggers include org parent validation, sales hierarchy snapshots, assignment validation, team-directory auditing, sales-entry action permission, target ownership, notification audit/dispatch, SKU stock ledger capture, Supply Chain role-location validation, demand proof-path validation and immutable depot-ledger enforcement. Trigger functions need classification alongside RPCs; triggers are not independently callable APIs.

### Foreign-key correction and tenant-lineage implications

- Schema-qualified catalog inspection confirms foreign keys exist; the earlier empty FK result was a query issue.
- Supply Chain has strong composite Company/Concern references, including demand-to-Concern, demand-to-Depot/Distributor, role-assignment-to-location and location-to-Concern constraints.
- Sales Entry tables have foreign keys to org units, SKU, users, report parents and workflow rows, but the inspected core sales relations do not yet carry Company/Concern composite lineage.
- `user_scope_assignments` references `user_profiles` and `org_units`; it has no Company/Concern columns or composite tenant FK.
- SKU Stock documents/ledger use operational DB-point scope and do not have explicit Company/Concern composite lineage.
- Therefore, existing FKs protect entity existence and several parent-child links, but do not by themselves establish tenant isolation for the legacy sales/SKU modules.

### New risk register items

| Priority | Finding | Assessment | Safe next action |
|---|---|---|---|
| P1 | employee-login is pre-auth and service-role backed | Expected for login, but exposed to credential-stuffing/abuse if throttling and lockout are absent | Inspect full handler and platform rate-limit controls; test generic responses and account lockout without changing Production |
| P1 | team provisioning uses service role across central employee/org tables | Correctly gates caller with Admin and Concern Admin checks, but tenant filters and transactionality need explicit verification | Add tenant-scoped provisioning design and failure-atomicity tests before second Company |
| P1 | legacy Sales/SKU tables lack explicit Company/Concern composite lineage | Existing FKs do not provide tenant identity | Map org roots and DB points to the one existing Company + Concern, then design composite tenant references |
| P2 | approved-report view has no policy row | It is a view with `security_invoker=true`; base-table RLS is honored | Verify all consumers still use the intended caller grants and RLS |
| P2 | Storage bucket permits authenticated proof uploads | Policies are tightly scoped to tenant/demand/uploader; still validate upload limits/content | Inspect helper routines and client upload code; preserve private bucket |
| P2 | CORS wildcard on Edge Functions | CORS is not auth, but broad origin allowance increases browser-origin surface | Consider explicit production origin allowlist after confirming all app origins |
| P2 | scheduled notification job | One postgres-owned SECURITY DEFINER 15-minute job; source readiness is tenant-enumerated, report processor derives tenant through active SO membership | Test duplicate/multi-tenant SO assignments and tenant-specific reporting-cycle selection in disposable PostgreSQL |

### Confirmed non-actions in this follow-up

- Edge Function sources were read only; no function was deployed or modified.
- No Storage object, bucket, policy, trigger, view, cron job, grant or database record was changed.
- No Production DDL/DML, migration, merge or deployment was performed.


## SECURITY DEFINER routine review — high-impact write paths (selected batch)

A source-level batch reviewed 18 high-impact functions covering Sales Entry correction/admin actions, SKU Stock writes, Target & Achievement writes, Supply Chain workflow/master imports and employee-directory import. This is not yet a complete review of all 93 routines.

### Confirmed positive controls in inspected paths

- `sales_entry_edit` requires a non-null authenticated user, locks the report row, restricts edits to pending/correction states, checks actor role plus `sales_entry_can_act_for_so`, validates active SKUs and records a reasoned audit snapshot.
- `sales_entry_delete` locks the report, permits only pending states, and checks assigned ASM/RSM scope before soft deletion and audit.
- `sales_entry_admin_rollback` locks report and date-unlock rows, requires admin permission and a reason, moves approved reports to pending correction, preserves the independent new-entry unlock flag and writes both workflow and audit history.
- `target_achievement_save` and `target_achievement_delete` require authentication, panel/operation permissions, and org-scope checks; updates/deletes are audited.
- `sku_stock_commit_transfer` requires authentication, SKU & Stock edit permission and access to both source and destination DB Points; it validates transfer IDs and JSON snapshots before the atomic transaction writes.
- Supply Chain master-import preflight and commit bind operations to explicit Company/Concern membership, check the assigned Admin Department / Distribution Manager role or Founder, validate employee membership in the selected Concern, and use tenant-scoped location lookups.
- The selected Supply Chain workflow routines use explicit Company/Concern IDs and active membership/role assignment helpers; continue reviewing each transition's from/to assignee and location constraints.

### Tenant-lineage gaps requiring resolution before a second Company

- `admin_import_team_directory_v5` and `admin_upsert_team_directory` are authenticated-callable SECURITY DEFINER functions and authorize via `is_team_admin()`, but their data writes target the central `team_directory` / `org_units` model without Company/Concern parameters. The V5 import resolves Area names globally and provisions DB Points globally. This may be consistent with today's single-Company model, but is not sufficient for multi-Company isolation.
- `target_achievement_save` / `target_achievement_delete` use `is_team_admin()` or `can_access_org_unit()` and write globally keyed reporting cycles/targets; no explicit Company/Concern input or tenant FK exists. Tenant identity must be resolved from the org hierarchy and enforced consistently for both admin and scoped users.
- `sales_entry_admin_rollback`, `sales_entry_admin_set_calendar_day` and `sales_entry_admin_set_date_unlock` operate on globally keyed report dates/calendar records. Confirm that the business rule is intentionally Company-wide for all future tenants, or redesign with tenant/calendar identity before multi-Company onboarding.
- `sku_stock_commit_transfer` checks DB Point access but receives DB codes/snapshots rather than Company/Concern IDs. Its access helper must resolve each DB Point to the caller's active Company + Concern, not just a matching code/name, before the SaaS tenant boundary is expanded.
- Some helper routines are called from functions and triggers with service/owner context; source-level tests must prove tenant predicates are not bypassed through admin or trigger paths.

### Remaining uncertainty

- The batch source review is selective. It does not yet establish complete safety of all function overloads, all 93 SECURITY DEFINER bodies, all caller grants, or all Edge Function call chains.
- No Production RPC was invoked with forged identifiers or cross-tenant payloads. All adversarial validation belongs in disposable PostgreSQL with a production-shaped second-Company fixture.


## SECURITY DEFINER authorization matrix — complete catalog pass

A complete metadata pass enumerated all 93 public SECURITY DEFINER routines in the current Production snapshot. This is a catalog/authorization-classification pass; it is not equivalent to manually proving every branch of every routine.

### Complete inventory-level controls

- All 93 routines are owned by `postgres` and have a fixed function-level `search_path`.
- 52 are executable by `authenticated`; 41 are not executable by `authenticated` and are principally trigger/service/internal helpers.
- Exactly one routine is executable by `anon`: `public.is_founder_system_owner()`. Its implementation compares `auth.uid()` to the immutable Founder Auth UUID and verifies the active profile + Founder phone; with anonymous `auth.uid() = NULL`, it returns false. The anonymous grant is unnecessary and should be removed in a minimal ACL-only proposal while preserving authenticated/service/internal execution.
- No SECURITY DEFINER routine has a dynamic SQL pattern other than `rls_auto_enable()`; that routine safely quotes identifiers with `format('%I.%I', ...)`, is attached only to the postgres-owned DDL event trigger, and is not executable by anon/authenticated.
- No routine has an unset function-level search_path.
- The previous selected-source review plus this catalog pass is not a full manual review of all 93 source bodies. High-impact write paths, Supply Chain workflows, notification paths and helper routines have been sampled in source; remaining read/report and helper paths still require detailed review.

### Authenticated-callable functions without a direct auth.uid() reference

Six routines surfaced in the direct-source pattern scan. Manual source inspection classifies them as follows:

| Routine | Authorization / behavior | Assessment |
|---|---|---|
| `admin_import_team_directory_v5(jsonb,jsonb)` | Calls `is_team_admin()` before any write; validates JSON arrays, row limits, duplicate IDs and all Area references before calling the existing authenticated admin upsert and DB Point provisioning | Authentication is delegated to `is_team_admin()`; global org hierarchy remains a multi-Company tenant-lineage gap |
| `current_role_permission_key()` | Delegates to `sales_entry_actor_role()`, mapping SO to sales_officer | Read-only helper; verify delegated actor identity source and callers |
| `org_unit_is_descendant(uuid,uuid)` | Pure recursive hierarchy-existence query, with no caller identity check | Low-risk metadata oracle candidate; restrict to internal callers or add scoped authorization if client use is unnecessary |
| `sales_entry_admin_sync_skus(jsonb)` | Calls `sku_stock_can_edit()` before writing SKU master rows; validates payload and upserts by SKU code | Permission delegated to team-admin / SKU Stock permission helper; global SKU master must remain Company/Concern-aware if catalog diverges by tenant |
| `sales_entry_is_admin()` | Delegates to `is_team_admin()` | Safe wrapper if helper remains correct |
| `sku_stock_can_edit()` | Delegates to `is_team_admin()` or `has_role_permission('SKU & Stock','edit')` | Safe wrapper if permission helper remains correct |

Absence of a literal `auth.uid()` string is not by itself a vulnerability: several routines delegate to authenticated identity/permission helpers. However, pure helper `org_unit_is_descendant` can disclose whether arbitrary org-unit IDs share a parent/descendant relationship to authenticated callers; consider removing its client EXECUTE grant if no client-facing use is required.

### Immediate remediation candidate (not applied)

Prepare a minimal migration that only revokes `EXECUTE` on `public.is_founder_system_owner()` from `anon`, then explicitly confirms the intended authenticated and service_role grants remain. Before requesting Production approval:
1. Execute the exact ACL migration in disposable PostgreSQL 17 with the same baseline grants.
2. Assert anon cannot execute the predicate.
3. Assert authenticated Founder returns true only for the immutable Founder identity and non-Founder returns false.
4. Assert `is_team_admin()`, Founder Supply Chain helpers, and existing authenticated application calls still work.
5. Run the security advisor and read back ACLs.
No Production ACL or function definition was changed in this audit.


### Disposable ACL contract test added (not Production)

Added a standalone PostgreSQL 17 test at `tests/security/founder-predicate-anon-acl.sql` and a focused GitHub Actions workflow at `.github/workflows/founder-predicate-anon-acl.yml`.

- The test creates a disposable function stub, reproduces the currently observed ACL shape (PUBLIC revoked; anon/authenticated/service_role explicitly granted), applies only `REVOKE EXECUTE ... FROM anon`, then asserts anon is denied while authenticated, service_role and owner retain EXECUTE.
- This isolates the ACL contract; it does not copy or execute the real Founder predicate body, test Founder identity claims, or exercise application helper chains. Those require the broader Phase36 disposable harness and production-shaped auth fixtures.
- Workflow run was not yet visible in GitHub Actions when checked. Treat the test as committed but NOT CI-passed until a run result is observed.
- No Production grants were changed and no migration file was generated. Supabase CLI is not available in this execution environment, so a formal migration file must wait for the approved migration-authoring environment/CLI workflow.


## Expanded manual source review — authenticated routines and tenant helpers

Additional direct source review covered the remaining authenticated-callable groups: team-directory upsert/read, role/panel permission helpers, notification recipient/read/comment/follow-up actions, Sales Entry submit/edit/approve/delete/admin calendar actions, SKU Stock save/transfer, Supply Chain demand workflow and recipient lookup, master import, and Target & Achievement options/save/report/delete.

### Confirmed controls

- Team directory upsert calls `is_team_admin()` before writing and stamps `created_by/updated_by` with `auth.uid()`. Read helper `can_read_team_directory_row` checks primary active assignment and compares employee/zone/division/region/area against the assigned hierarchy; global admin/team admin is a deliberate broad-read branch in the current one-Company model.
- `can_access_org_unit`, `is_global_admin`, `is_my_pending_db_point_assignment`, `has_role_panel_access` and `has_role_permission` resolve the current caller through `auth.uid()` or authenticated helper chains. Permission helpers deny when `auth.uid()` is null.
- Notification mark-read and comment routines lock the caller's own recipient row and verify active Company/Concern membership before changing it. Contact lookup verifies the caller owns the source recipient, then restricts returned subordinate contacts to the same active Company/Concern and manager's org-unit scope.
- Notification follow-up checks authentication, source recipient ownership, active Company/Concern membership, manager role/scope, subordinate role rank and descendant relationship before changing recipients and writing event rows.
- Sales Entry submit/edit/approve/delete functions enforce authentication (directly or through role/scope helpers), pending-state validation, SO-to-manager scope checks, reporting-date rules, and audit events. Admin rollback requires team-admin permission, reason, row locks and writes both workflow and audit records. Calendar/date-unlock writes require Work Calendar edit permission and a reason for unlock changes.
- SKU Stock save/transfer routines require authenticated actor, SKU & Stock edit permission, DB Point scope for each DB code, validate payload shape/duplicates/numeric quantities, and preserve negative stock values for reconciliation. Transfer commit writes both DB stock documents and transfer-history documents in one transaction.
- Supply Chain demand workflow routines use explicit Company/Concern IDs, active membership, same-tenant locations and role assignments, assigned-user/stage validation, distributor hierarchy checks, idempotency locks and event history. Recipient lookup filters to the demand's Company/Concern and validates workflow stage/role.
- Target & Achievement routines require authentication, panel/action permission and org scope. Save/delete operations audit changes and validate SKU/quantity. Report output is filtered by the user's org scope.

### New findings from deeper source review

| Priority | Finding | Assessment | Safe next action |
|---|---|---|---|
| P1 | `supply_chain_actor_role()` is tenantless | It selects the caller's latest active primary Supply Chain role across all Companies/Concerns. The scoped overload `supply_chain_actor_role(company_id, concern_id)` correctly checks active membership and filters assignments. No other database routine calls the tenantless overload in the current source scan; client usage still needs confirmation. | Migrate all client callers to the scoped overload and consider removing authenticated EXECUTE on the tenantless overload after confirming no client dependency. |
| P1 | Supply Chain master preflight resolves some `org_units` globally | Company/Concern membership and Supply Chain location checks are explicit, but distributor DB Point Area and assignment org-unit codes resolve against the global `org_units` table without Company/Concern identity. | Add explicit tenant-to-org mapping before second Company; test duplicate org codes across tenants. |
| P1 | Legacy Sales/SKU/Target/Org helpers share global org/SKU/cycle masters | The source checks org scope, but the helper model has no Company/Concern binding. This is a tenant-lineage gap, not proof of current single-Company cross-user access. | Define Company/Concern ownership for org roots, SKU master and reporting cycles, then add composite references and caller predicates. |
| P2 | `org_unit_is_descendant(uuid,uuid)` is directly executable by authenticated | It is a pure recursive hierarchy predicate with no caller identity/scope check. Its current database callers are SECURITY DEFINER routines (scope checks happen in the outer function), so direct client EXECUTE is not required by those internal call chains. | Check frontend/RPC usage; if none, remove authenticated EXECUTE in a separately tested ACL change. |
| P2 | `target_achievement_report(date,date)` performs an INSERT into `reporting_cycles` | A report/read RPC creates a missing global reporting-cycle row. This is an unintended write side effect and cycle identity is not tenant-scoped. | Separate cycle creation from report retrieval or document/authorize the side effect; test concurrent report requests. |
| P2 | SKU Stock transfer-save endpoint is a separate write path | `sku_stock_save_transfer` validates actor, edit permission and both DB scopes, then upserts transfer-history documents; verify the UI uses the atomic commit path for actual stock movement and not this history-only helper. | Trace frontend call sites and ensure only `sku_stock_commit_transfer` is used for stock + history movement. |

### Source review limits

- The expanded source review materially increases coverage of the 52 authenticated-callable functions, but this remains a manual review of principal user-facing paths and helper dependencies, not an exhaustive formal proof of every branch in all 93 definitions.
- The tenantless `supply_chain_actor_role()` may still be called by the frontend directly; the database routine scan found no internal routine caller. This must be verified against the current deployed frontend bundle/source before any ACL change.
- No forged-ID RPC probes were sent to Production. No database or Edge Function code was changed.
