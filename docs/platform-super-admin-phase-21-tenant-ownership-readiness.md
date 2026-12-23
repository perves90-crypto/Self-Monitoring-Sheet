# Phase 21 — Tenant Ownership and Production Readiness Register

**Status:** Planning/audit artifact only. No Production change is authorized.
**Baseline:** Phase 20 merged at `f45a1db9f68db8b707994f6fe7a0a81d7f77cd67`.
**Purpose:** Convert the known tenant architecture and live catalog risks into an explicit, evidence-driven readiness gate. This phase must not guess legal ownership, user identity, Company/Concern mapping, or operational authority.

## 1. Confirmed owner decisions and unresolved gates

| Decision | Current status | Required next evidence |
|---|---|---|
| D13-01 — Dedicated verified Host per Company; shared application/backend | Approved | Before implementation, test canonical Host resolution, trusted proxy handling, spoofing, unknown/inactive Host rejection, duplicate employee IDs across tenants, and token replay |
| D13-02 — Common Password policy scope | **Approved — strictly separate per Concern** | Each Concern has its own independently managed Common Password. No password may be shared across Concerns, including Concerns within the same Company. Company-level defaults must not collapse or override Concern-level separation. Verify secure storage, rotation, recovery, authorization and audit controls before implementation |
| D13-03 — Company Admin / Concern Admin capability matrix | Pending | Owner approves exact permissions, including separation from operational reporting roles |
| D13-04 — Platform Super Admin bootstrap identity | Pending | Verify exact Supabase Auth UUID through secure Auth-side evidence; never infer or store credentials in Git |
| D13-05 — Legacy T.K. Food Company/Concern mapping | Pending | Owner-approved mapping and reconciliation evidence for all existing data domains |

D13-02 is approved as recorded above. All other pending decisions remain unapproved and must not be inferred.

## 2. Canonical ownership model required

- Platform Super Admin authority is explicit, separately assigned and audited. Legacy `admin` and `system_admin` do not imply it.
- Company is the top customer tenant. Concern belongs to exactly one Company.
- Company and Concern identifiers are immutable internal IDs; editable names/codes are display/business attributes, not authorization keys.
- Every tenant-owned record must resolve to exactly one Company. Where Concern-level partitioning applies, it must also resolve to a Concern owned by that Company.
- Parent/child relationships must be tenant-safe using composite foreign keys or equivalent database-enforced constraints.
- Host resolves Company at the trusted server boundary. A request body, URL parameter, local storage value, selected UI context, or user-editable header cannot override that resolution.
- A user may have explicit memberships in more than one Company only if the owner-approved membership model permits it. Each authenticated session remains bound to one resolved Company context.

## 3. Legacy data ownership inventory — evidence required before backfill

The following inventory is a required reconciliation scope, not an assumption that every table should be assigned at the same granularity.

| Data domain | Existing known records/context | Required mapping evidence |
|---|---|---|
| Auth users and user_profiles | Existing users; Platform Super Admin UUID unverified | Auth UUID ↔ employee identity ↔ active Company membership; duplicates and orphan accounts |
| team_directory and user_scope_assignments | Directory includes 501 members; legacy role/scope assignments | Every employee ↔ Company, Concern, employment status, role and authorized org scope |
| org_units | Existing Zone/Division/Region/Area/DB hierarchy | Each org unit ↔ Company/Concern; parent integrity, duplicate codes, case normalization |
| daily sales entries and sales report lines | Existing sales history and approval workflow | Every report and line ↔ Company/Concern; SO ownership at transaction time; historical hierarchy snapshot |
| workflow events, approvals, rollback and date unlocks | Existing approval/audit history | Parent report tenant consistency; actor's tenant at event time; immutable event chain |
| monthly targets and reporting cycles | Existing targets and cycles | Target owner Company/Concern and org scope; no cross-tenant aggregation |
| work calendars, sales calendars and off days | Existing working calendar behavior | Shared vs Company/Concern-specific calendar decision; preserve historical dates and off-day meaning |
| SKU master and SKU/stock | 60 active SKU records; stock module partly localStorage/pending sync; live stock ledger tables previously absent | SKU ownership/global-vs-Company decision; DB stock ownership; history completeness; no negative-stock normalization or silent data loss |
| Distributor, DB Point and Supply Chain | Distribution setup and Supply Chain live schema/function gaps previously identified | Distributor/DB ownership, contract relationships, DB-to-Concern assignment, stock/document tenant ownership |
| audit_log | Existing audit events; current policy lacks tenant ownership | Event Company/Concern attribution, actor identity, retention and read scope; preserve immutable evidence |
| security configuration | Common-password policy and role permissions | Strictly per-Concern unique policy; no shared Common Password between any two Concerns, including within one Company; secrets never exposed; secure rotation/recovery; permission migration and audit history |
| exports and generated reports | Report/export surfaces use underlying records | Enforce tenant scope at query source; include correct Company/Concern context without mixing data |

## 4. Required reconciliation report format

Before any backfill, produce a read-only report with:

1. Source table and primary key.
2. Total row count and date range.
3. Proposed Company/Concern mapping rule, with owner-approved source evidence.
4. Rows mapped, unmapped, ambiguous, duplicate and orphaned.
5. Parent/child tenant mismatch counts.
6. Existing role and org-scope exceptions.
7. Before/after row counts for any proposed transformation (simulation only).
8. Explicit reviewer approval and rollback reference.

No UPDATE, INSERT, DELETE, ALTER, policy, grant, Auth, or Edge Function action is permitted during the reconciliation stage. The report must not expose passwords, password hashes, access tokens, service-role keys or other secrets.

## 5. Required isolated test gates before a production migration

- Host and tenant resolution: canonical host, proxy trust, unknown host, host spoof, duplicate employee ID, disabled Company and cross-tenant token reuse.
- Identity and authorization: Platform Super Admin explicit assignment, Company Admin and Concern Admin boundaries, operational role report-only constraints.
- Row ownership: parent/child composite tenant integrity, orphan rejection, tenant reassignment denial.
- Sales: submit/edit/approve/return/rollback/delete/date-unlock and audit event ownership.
- Reporting: SO own-only; ASM assigned Area; RSM assigned Region; AGM assigned Zone; MIS/PM/Head of Sales approved reporting visibility without provisioning privilege.
- Calendar: Company-specific vs explicitly shared calendar behavior.
- SKU/stock/distribution: stock ledger atomicity, tenant-safe transfers, imports and history preservation.
- Edge Functions and RPC: direct API invocation, service-role tenant filters, duplicate/retry/partial-failure behavior.
- Recovery: migration rollback, backup/restore rehearsal and no cross-tenant data exposure.

A synthetic harness passing is necessary but does not certify the live application schema or authorize production changes.

## 6. Free-only execution constraints

- Use GitHub-hosted PostgreSQL service containers and existing free project resources only.
- No paid Supabase branch, second project, subscription, external paid database or paid testing service.
- No Production migration until exact live schema and migration ledger are reconciled again immediately before the change.
- No deployment claim for documentation-only work.

## 7. Explicit exclusions and preservation rules

- Do not assign existing T.K. Food records to a Company or Concern by guessing.
- Do not promote any account to Platform Super Admin without verified Auth UUID and explicit owner approval.
- Do not change employee login, common-password implementation, admin permissions, RLS, RPCs, Edge Functions or production data under this phase.
- Preserve all current users, sales, approvals, targets, SKU, stock, reports and audit history.
- Market Return remains paused and excluded until its workflow and stock effects are separately explained and approved.

## 8. Phase 21 exit criteria

Phase 21 is complete as a readiness document only. Implementation readiness remains **blocked** until D13-03, D13-04 and D13-05 are explicitly resolved and the isolated host/identity/tenant tests pass. Decisions can be supplied individually; unknown answers remain pending rather than being replaced by assumptions.
