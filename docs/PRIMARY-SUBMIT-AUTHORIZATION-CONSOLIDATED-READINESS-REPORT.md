# Primary Submit Authorization — Consolidated Readiness Report

Date: 2026-12-26
Branch: `feature/ims-reminder-voice-alert`
Status: DESIGN / REPOSITORY AUDIT ONLY — SUBMIT AUTHORIZATION NOT READY

## 1. Executive decision

**Do not enable Primary Order submission yet.** The four submitter classes approved by the owner (Distributor/DB, SO, ASM, RSM) are business-authorized in principle, but the repository does not yet prove that each account can be securely and unambiguously resolved to its tenant, operational scope, Depot and Primary permission grant.

This report consolidates repository-side findings only. No live Supabase schema, migration history or data rows were queried. No migration was applied, no account was marked ready, no permission was granted and no production setting was changed.

## 2. Gate register

| Gate | Current evidence | Status | Required closure |
|---|---|---|---|
| Company / Concern tenant schema | Tenant migration defines Company, Concern and user membership concepts | REVIEW REQUIRED | Confirm exact target schema and applied migration history in a read-only preflight |
| Distributor → canonical Location | Distributor master links to a canonical Supply Chain Location | BLOCKED | Confirm tenant columns exist and every Distributor/Location pair is exact and active |
| Distributor provisioning | Reviewed provisioning replacement inserts Location without required tenant pair after Phase 31B enforcement | BLOCKED | Separately approve and implement a tenant-aware shared provisioning correction; do not silently alter Supply Chain |
| Distributor tenant membership | Reviewed provisioning does not create the exact active user/Company/Concern membership | BLOCKED | Approved, idempotent membership provisioning/backfill with audit and collision handling |
| Distributor operational scope | Distributor role scope is provisioned at DB Point | REVIEW REQUIRED | Run read-only audit; confirm exactly one intended active assignment and matching DB Point |
| SO / ASM / RSM roles | Existing role aliases include so/sales_officer, asm, rsm/region_manager | REVIEW REQUIRED | Run new employee role/scope audit; owner-approved alias mapping, cardinality and scope semantics required |
| SO scope semantics | Repository hierarchy includes SO as a child of DB Point, but role assignment semantics are not proven | REVIEW REQUIRED | Confirm whether SO assignment points to SO org unit or DB Point; never infer |
| Organization hierarchy | Repository supports Zone → Division → Region → ASM Area → DB Point → SO | REVIEW REQUIRED | Verify live parent chain, active status and consistency against Distributor stored hierarchy |
| Depot assignment | Distributor stores assigned Depot Location ID | BLOCKED | Confirm active Depot, same tenant, valid location type and canonical mapping |
| Depot stock source | Read-only Depot batch foundation exists; no repository-visible operational batch writer found | BLOCKED for reservations | Inventory every live/external writer and agree one shared batch-lock protocol before Primary reservations |
| Primary permission registry | Primary-namespaced grant schema exists as draft; no active grants seeded | NOT DEPLOYED | Resolve identity and scope gates, then separately approve grant administration and seed policy |
| Admin / Finance semantics | Existing Admin permission sources differ; no blanket Primary rights approved | BLOCKED | Verify exact existing permission source and owner-authorize each action; no implicit bypass |
| Financial available balance | Credit/payment rules are designed, but authoritative live source reconciliation is pending | BLOCKED for financial reservation | Reconcile account ledger, credit limit, advance balance and verified online payment source; prevent double count |
| DP Rate / SKU | SKU Master DP Rate is the approved base rate; client prices untrusted | DESIGN APPROVED | Verify deployed SKU field and effective-price read path before implementation |
| Order transaction | Atomic order, stock, financial reservation and audit transaction is specified | NOT IMPLEMENTED | Implement only after all dependent stock, financial and authorization gates close |

## 3. Role-specific submit contract (approved business intent)

- **Distributor / DB:** may submit only for its own active canonical Distributor record.
- **SO:** may submit only for Distributor(s) inside its verified authorized DB Point scope.
- **ASM:** may submit only for Distributor(s) inside its verified authorized Area scope.
- **RSM:** may submit only for Distributor(s) inside its verified authorized Region scope.

These approvals do not grant order review, approval, return, rejection, cancellation, invoice approval, dispatch, collection verification/posting, credit adjustment or workflow configuration. Those actions remain pending separate decisions.

## 4. Mandatory read-only audit sequence

Run only after confirming target catalog compatibility and using a read-only database role:

1. Company / Concern / org / Depot schema preflight.
2. Distributor–DB Point–Depot consistency audit.
3. Distributor tenant membership and operational-role consistency audit.
4. Employee SO–ASM–RSM operational role/scope audit.
5. Distributor tenant readiness dry run.
6. Reconcile all issue codes against approved source documents; do not auto-repair.
7. Independently verify migration history and every stock writer, including external/service-role paths.

A SQL draft that assumes Phase 31B columns must not be executed if those columns are absent. Do not apply a migration merely to make an audit query run.

## 5. Required approvals / decisions

The following cannot be inferred from code:
- Approved Company/Concern source mapping for legacy Distributor rows.
- Whether and how shared Distributor provisioning may be changed without breaking existing Supply Chain workflows.
- SO role-to-org-unit scope semantics and accepted role alias normalization.
- Whether multiple active assignments are legitimate for any employee class.
- Authoritative Admin/Finance permission mapping and any Primary action grants.
- All Depot batch stock writers and the mandatory concurrency protocol.
- Authoritative financial balance/payment source and reconciliation sign-off.

No new role, approval chain, workflow transition, or Admin/Finance bypass is introduced by this report.

## 6. Release and safety gates

Primary Submit must remain unavailable until all of the following are evidenced:
- Live schema and migration history verified.
- All Distributor and employee mappings pass reviewed audits with no unresolved issues.
- Tenant-aware provisioning and membership path is approved, implemented and tested in a disposable environment.
- Primary permission helper and server-side RPC are implemented with fail-closed authorization.
- Depot reservation concurrency is proven against every stock writer.
- Financial balance and payment reservation are authoritative and atomic.
- Security tests cover cross-tenant, cross-scope, ambiguous identity, concurrency, forged input and rollback cases.
- Owner explicitly approves any required migrations and deployment.

## 7. Artifact index

Repository-side artifacts relevant to this gate include:
- `docs/PRIMARY-AUTHORIZATION-SOURCE-SCHEMA-READINESS-AUDIT.md`
- `docs/PRIMARY-DISTRIBUTOR-TENANT-READINESS-AUDIT.md`
- `docs/PRIMARY-DISTRIBUTOR-TENANT-PROVISIONING-SAFE-DESIGN.md`
- `docs/PRIMARY-SHARED-DISTRIBUTOR-TENANT-MEMBERSHIP-IMPLEMENTATION-CONTRACT.md`
- `docs/PRIMARY-ROLE-PERMISSION-MATRIX.md`
- `docs/PRIMARY-PERMISSION-HELPER-AND-SECURITY-TEST-CONTRACT.md`
- `docs/PRIMARY-DEPOT-STOCK-WRITER-COMPATIBILITY-AUDIT.md`
- `supabase/drafts/primary-distributor-tenant-readiness-dry-run.sql`
- `supabase/drafts/primary-distributor-dbpoint-depot-consistency-audit.sql`
- `supabase/drafts/primary-distributor-membership-operational-role-audit.sql`
- `supabase/drafts/primary-employee-operational-role-scope-audit.sql`

## 8. Verification record

This commit adds a documentation-only consolidated report. No SQL was executed. No automated tests were run. No database or deployment changes were made.
