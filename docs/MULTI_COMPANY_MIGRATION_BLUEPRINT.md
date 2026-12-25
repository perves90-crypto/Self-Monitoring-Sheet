# Multi-Company Tenant Ownership & Migration Blueprint

Status: design document only. No database migration or production data change is included in this PR.

## 1. Target model
- Platform Owner: Perves IT Farm.
- Tenant hierarchy: Company -> Concern -> operational organization hierarchy.
- Initial live tenant retained: T.K Group -> T.K Food Product Distributions Limited.
- Brand remains Concern-scoped (currently Pusti Happy Time).
- A user may have multiple active Concern memberships in future. A login session must select and bind one explicit Company/Concern context; never infer a tenant by trying every Concern password.
- Platform Super Admin is platform-scoped. Company Admin is limited to one Company. Concern Admin is limited to one Concern. Sales roles (RSM/ASM/SO etc.) remain operational roles and do not grant tenant administration automatically.
- Tenant identity is resolved and authorized on the server for every sensitive request. Frontend filters are not a security boundary.

## 2. Audit baseline (read-only)
Supabase project: ezfgtfkdjcfhkblnmsxl.
- 35 public tables were inspected; all had RLS enabled, none had FORCE ROW LEVEL SECURITY enabled.
- Several operational tables do not yet carry Company/Concern ownership columns and rely on org-unit or parent-record relationships.
- org_units: 947 records; hierarchy observed as Zone 3, Division 11, Region 21, ASM Area 75, DB Point 419, SO 418.
- Org Unit parent-child links inspected had no broken parent references.
- Active user_scope_assignments include six records without org_unit_id (five admin, one mis). These must not be assigned to a guessed Area or Concern role.
- user_concern_memberships: 498 active memberships in the retained Concern; role keys include one concern_admin and 497 member.
- Operational counts at audit time: team_directory 501; sku_items 60; monthly_targets 6; sales_entry_reports 1; daily_sales_entries, stock documents and stock ledger 0. Recheck immediately before any migration.
- Existing companies, concerns, user_concern_memberships already exist. Do not recreate them.
- Duplicate-name normalized unique indexes were previously installed on Company display/legal names and Concern name per Company. Preserve and verify them.

## 3. Ownership map proposal
| Domain / tables | Proposed ownership | Migration rule |
|---|---|---|
| org_units | company_id, concern_id | Map every unit through an approved legacy-to-tenant crosswalk; validate parent and child tenant IDs match. |
| team_directory | company_id, concern_id | Map each employee to the Concern owning its directory record; do not infer from name alone. |
| user_profiles | Identity remains global | Keep profile identity global; tenant access comes from active membership plus operational assignment. |
| user_concern_memberships | Existing company_id, concern_id | Retain as tenant membership authority; validate Company matches Concern FK. |
| user_scope_assignments | Tenant via assigned org_units; optionally explicit tenant IDs for null-unit roles | For non-null unit, derive and validate tenant. Null-unit admin/mis need explicit classification and cannot be auto-mapped. |
| daily_sales_entries, sales_entry_reports, monthly_targets, work_calendar_days | Explicit company_id, concern_id on business roots | Backfill from validated SO/DB/Area/Region org-unit ownership; preserve parent-report linkage. |
| sales_entry_lines, sales_entry_workflow_events, approval_events | Parent-owned | Enforce access through parent report/entry and validate tenant consistency; add direct IDs only if query and integrity needs justify them. |
| sku_items | Concern-scoped catalogue | Existing 60 SKUs assigned to retained Concern only after business-owner confirmation; future concerns get independent catalogue rows. |
| sku_stock_documents, sku_stock_ledger | Concern + DB Point/Org Unit | Derive from validated DB Point; stock transfer and ledger writes remain atomic. |
| reporting_cycles, sales_work_calendar | Concern-scoped configuration unless proven platform-wide | Decide after checking app usage and existing rows; do not assume global SELECT means global ownership. |
| ai_notifications and recipient/comment/event children | Notification root owns tenant | Verify company_id/concern_id on root; children inherit through notification FK and recipient authorization. |
| ai_analyst_source_status, Concern brand/password tables | Existing Company/Concern ownership | Keep tenant-scoped; server-only secrets remain inaccessible to client roles. |
| role_permissions | Platform defaults + tenant override model | Do not turn sales roles into tenant admin roles. |
| audit_log | Actor + tenant context | Tenant-scoped visibility, immutable audit trail; platform audit access remains separate. |
| team_login_security | Legacy/global security configuration | No tenant access until purpose and migration path are confirmed; currently RLS enabled with no policies. |

This is a proposed ownership map, not a claim that every table's exact column set has already been changed.

## 4. Authorization model
### Platform Super Admin
- Platform-level tenant lifecycle, domain registry, licensing and platform configuration.
- Cross-tenant access only through explicit platform permissions and audited support actions.
- Must not be represented by a Sales admin assignment.
### Company Admin
- Manage only its Company and its Concerns, memberships and company-level settings.
- Management summary by default. Detailed Sales/IMS/Stock access requires a separately granted permission.
### Concern Admin
- Manage only its Concern's users, org structure, operational settings and reports.
- Must not access another Concern unless separately authorized.
### Operational roles
- Existing zone_manager, division_manager, rsm, asm, so, mis, it, admin, national_admin, system_admin mappings require a reviewed transition matrix.
- Legacy role names are not automatically aliases for Platform Super Admin or Company Admin.
- Current employee provisioning checks a primary Head Office admin assignment and a primary concern_admin membership together. This mismatch must be resolved with separate provisioning permissions and server-side tenant selection.

## 5. Login and tenant context
Current employee login finds all active Concern memberships and tests the submitted password against each Concern. Replace this with explicit tenant selection/context:
1. Resolve employee identity safely (reject ambiguous employee-code matches).
2. Present only the user's active Concern memberships, with Company/Concern labels.
3. User selects a tenant or uses a verified tenant-specific domain.
4. Verify the credential only against that selected Concern.
5. Bind selected Company/Concern into a server-validated session context.
6. Re-check active membership and tenant authorization on sensitive Edge Function calls.
7. Tenant switching must revalidate membership; never trust a client-supplied Company/Concern ID alone.
Do not silently reset a user's Auth password based on a password match from an arbitrary membership.

## 6. Migration sequence
1. Preflight snapshot: backup/restore point, table counts, constraints, indexes, RLS policies, functions, Edge Functions, and deployed frontend commit.
2. Role registry: define platform/company/concern admin permissions separately from operational sales roles; preserve old roles during transition.
3. Tenant mapping table: create a reviewed mapping for every existing Org Unit and Team Directory record.
4. Additive schema: add nullable tenant columns and indexes first; do not add NOT NULL until all rows are mapped and verified.
5. Backfill: populate Company/Concern IDs from the approved crosswalk in batches/transactional scripts; report unmapped and conflicting rows.
6. Integrity constraints: enforce Company-Concern pair consistency, parent-child tenant equality, and tenant-aware unique keys.
7. Backend authorization: update login, Company/Concern setup, employee provisioning, reporting, stock and notification Edge Functions.
8. RLS rollout: create and test tenant policies; compare old/new access results; only then consider FORCE RLS where compatible with service-role and function execution paths.
9. Read-only verification: cross-tenant negative tests, role matrix tests, row counts, foreign-key checks, and policy/advisor checks.
10. Approval gate: production migration, merge and deployment are separate approval events. No production execution in this design PR.
11. Rollback: retain old columns/policies during staged transition; take backup; provide reverse mapping; do not drop legacy authorization until rollback window closes.

## 7. Mandatory pre-migration checks
- Confirm exact ownership of all 947 Org Units and 501 Team Directory rows.
- Resolve six active null-org-unit assignments (five admin, one mis) explicitly.
- Confirm which sku_items are truly T.K Food-owned and whether any are platform-wide templates.
- Inspect all reads/writes in frontend, RPCs, triggers and Edge Functions for each proposed tenant column.
- Identify every view/function that bypasses RLS or runs SECURITY DEFINER; audit execute grants and fixed search_path.
- Verify all notification child tables inherit access only through a tenant-checked parent.
- Recheck live counts immediately before migration; zero counts can change at any time.
- Test existing T.K Food logins and approvals in staging/preview before production rollout.

## 8. Out of scope
- No SQL migration is applied; no live records are updated or deleted.
- No GitHub merge or production deployment is performed.
- No paid hosting, domain or infrastructure is purchased.
- Multi-AI integration remains paused.
- Market Return and Notification Read Tracking remain paused as previously directed.

## 9. Acceptance criteria
- No authenticated user can read or mutate another Concern's operational rows.
- Company Admin cannot cross Company boundaries; Concern Admin cannot cross Concern boundaries.
- Platform Super Admin has explicit, audited platform permissions.
- Sales hierarchy access continues to work inside the user's tenant.
- Existing T.K Food data and employee access remain intact.
- Login requires explicit and validated tenant context when a user belongs to multiple Concerns.
- No unmapped rows, broken hierarchy links, or inconsistent Company/Concern pairs remain.
- Rollback is documented and tested before production migration.
