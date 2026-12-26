# Primary Demand / DB Order System — Role & Permission Matrix

Date: 2026-12-26  
Branch: `feature/ims-reminder-voice-alert`  
Status: authorization design only. This document does not activate permissions, choose an approval chain, or authorize migrations/deployment.

## 1. Permission principles

1. Primary is a standalone module with its own namespaced permission keys and server-side authorization helpers.
2. Every action requires authentication, active Company + Concern membership, active Distributor/Location mapping, and valid tenant/scope checks.
3. UI visibility is not authorization. All writes and sensitive reads are rechecked by the database transaction/RPC.
4. Never trust client-supplied actor ID, role, tenant, Distributor, DB Point, status, price, amount, approval stage, or permission flags.
5. Existing Supply Chain roles, workflow stages, RPCs and policies are not reused as Primary authorization.
6. No new Finance/Accounts role is introduced. Existing Admin/Finance access is not automatically elevated.
7. Explicitly approved rights are separated from proposed or unresolved rights below.

## 2. Current role mapping and confirmed baseline

| Actor | Existing identity source | Primary baseline |
|---|---|---|
| Distributor / DB | Authenticated user linked to active `supply_chain_distributors.user_id`; canonical linked Distributor Location | May submit Primary Order only for its own active Distributor record, after active tenant membership and assigned Depot checks |
| SO | Active `user_scope_assignments` operational role/scope; role alias mapping must be verified | May submit Primary Order for Distributor(s) within server-derived authorized DB Point scope |
| ASM | Active `user_scope_assignments` operational role/scope | May submit Primary Order for Distributor(s) within server-derived authorized Area scope |
| RSM | Active `user_scope_assignments` operational role/scope | May submit Primary Order for Distributor(s) within server-derived authorized Region scope |
| Admin | Existing Admin permission records; exact tenant/global semantics require verification | No blanket Primary access granted by this matrix; each action requires a verified existing permission mapping |
| Finance-capable Admin actor | Existing Admin/Finance permissions, not a new role | No automatic approval, ledger mutation, payment verification or credit-limit override right |

**Confirmed user decision:** RSM, ASM, SO and DB/Distributor are authorized Primary Order submitters. This confirms the submit permission only; it does not authorize them to approve their own or others' orders.

## 3. Permission keys

Use stable namespaced keys in the Primary permission registry/configuration. Suggested keys (names are design labels, not deployed permission records):

- `primary.order.read`
- `primary.order.submit`
- `primary.order.review`
- `primary.order.approve`
- `primary.order.return`
- `primary.order.reject`
- `primary.order.cancel`
- `primary.invoice.create`
- `primary.invoice.read`
- `primary.invoice.approve`
- `primary.delivery.read`
- `primary.delivery.dispatch`
- `primary.collection.read`
- `primary.collection.record`
- `primary.collection.verify`
- `primary.collection.post`
- `primary.statement.read`
- `primary.report.read`
- `primary.account.read`
- `primary.payment.verify`
- `primary.credit.adjust`
- `primary.workflow.configure`

Do not seed unapproved permissions as active grants. Keep permission grants tenant-bound, auditable, revocable and separate from operational role labels.

## 4. Action matrix — approved and gated states

Legend:
- **Approved baseline** — user has explicitly authorized this capability.
- **Scope-limited design** — intended visibility only; actual read grant must be implemented with the verified scope predicate.
- **Pending decision** — do not grant or implement until explicitly decided.
- **Denied by rule** — prohibited by current business rules.

| Action | Distributor / DB | SO | ASM | RSM | Admin / Finance |
|---|---|---|---|---|---|
| Submit Primary Order | **Approved baseline** — own DB only | **Approved baseline** — authorized DB Point scope | **Approved baseline** — authorized Area scope | **Approved baseline** — authorized Region scope | Pending existing permission verification |
| Read own/submitted order | Scope-limited: own DB only | Scope-limited: own submission/authorized scope | Scope-limited: authorized Area | Scope-limited: authorized Region | Pending permission verification |
| Review / approve order stage | Pending decision | Pending decision | Pending decision | Pending decision | Pending decision; no implied approval |
| Return / reject order | Pending decision | Pending decision | Pending decision | Pending decision | Pending decision |
| Cancel order | Pending decision | Pending decision | Pending decision | Pending decision | Pending decision |
| Create invoice from approved order | No grant | No grant | No grant | No grant | Pending decision |
| Approve invoice / recognize Primary Sales | No grant | No grant | No grant | No grant | Pending decision |
| Read invoice | Own DB only, scope-limited | Related permitted scope only, pending exact grant | Authorized Area, pending exact grant | Authorized Region, pending exact grant | Pending permission verification |
| Dispatch / confirm delivery | No grant | No grant | No grant | No grant | Pending decision |
| Record collection evidence | No grant | No grant | No grant | No grant | Pending decision |
| Verify / post collection | No grant | No grant | No grant | No grant | Pending decision |
| Read statement | Own DB only, read-only | No grant by default | No grant by default | No grant by default | Pending permission verification |
| Read Primary reports | Own DB-only summary, pending exact report grant | Scope-limited, pending exact report grant | Scope-limited, pending exact report grant | Scope-limited, pending exact report grant | Pending permission verification |
| Verify online payment | May submit own evidence only; verification not granted | No grant | No grant | No grant | Pending decision |
| Change credit limit / financial adjustment | **Denied** | **Denied** | **Denied** | **Denied** | Hard cap cannot be bypassed; adjustment authority pending |
| Configure approval workflow / permission grants | **Denied** | **Denied** | **Denied** | **Denied** | Pending verified Admin permission and explicit owner decision |

A pending cell is not a default grant. No approval chain or role precedence is implied by the order of columns.

## 5. Data-scope rules

### Distributor / DB
- Resolve Distributor only by the authenticated user's linked Distributor record.
- Enforce active Distributor, active linked Location of type `distributor`, canonical DB Point match, active assigned Depot, and exact active Company/Concern membership.
- Never accept a client-selected alternative Distributor or Depot.
- Distributor reads must be restricted to its own orders, invoices, delivery status, payment evidence/status and statement.

### SO
- Resolve active SO role and org-unit scope from server-side operational assignments.
- A submitted order must reference a Distributor whose canonical DB Point is within the SO's authorized scope.
- Do not expose peer SO orders outside the explicitly approved ownership/scope rule.

### ASM
- Resolve active Area scope from server-side assignment and hierarchy.
- Only DB Points under that authorized Area are eligible for permitted reads/submissions.

### RSM
- Resolve active Region scope from server-side assignment and hierarchy.
- Only DB Points under that authorized Region are eligible for permitted reads/submissions.

### Admin / Finance
- Resolve actual permission grants and tenant/global scope from existing authoritative records.
- A generic `admin`, `system_admin`, `national_admin`, `admin_department` or `finance` string alone does not prove every Primary permission.
- Read, workflow approval, invoice approval, payment verification, collection posting, credit adjustment and workflow configuration are distinct grants.
- No Admin/Finance action can bypass the hard Available Balance/Credit Limit ceiling.

## 6. Workflow and financial invariants independent of role

- Approval stages remain unconfigured until the user approves an exact chain and the tenant-level workflow owner is established.
- The workflow engine must fail closed when no valid stage configuration exists.
- A submitter does not gain approval rights from being the submitter or from their management rank.
- Only an approved Primary order may create its Primary invoice.
- Primary Sales is recognized only when that invoice is approved, exactly once.
- Delivery dispatch must consume the same Primary reservation and physical Depot quantity atomically.
- Collection evidence is not a posted credit until its verification/posting workflow is authorized and completed.
- Statements are read-only projections from approved ledger entries.
- Admin/Finance approval cannot bypass the hard credit limit or make unverified/reversed/allocated payments available.
- All state changes append immutable actor/time/status audit events in the same transaction.

## 7. Required permission evaluation sequence

For every read or mutation:

1. Derive `auth.uid()`; reject anonymous calls.
2. Resolve active Company and Concern and exact active membership.
3. Resolve canonical Distributor and linked Location; derive tenant pair and DB Point from trusted records.
4. Resolve actor identity type (Distributor or employee) from authoritative mappings.
5. For employees, resolve active operational assignment and permitted hierarchy; for Distributor, verify exact linked user.
6. Resolve the requested Primary permission key from tenant-bound authoritative grants/configuration.
7. Check the target record's tenant, Distributor and DB Point against the actor's resolved scope.
8. For writes, lock and re-read all relevant parent, stock, credit, payment and workflow rows inside the transaction.
9. Apply business invariants and append audit event atomically.
10. Deny by default on missing, ambiguous, conflicting, inactive or stale mapping.

## 8. Decisions required before grants can be seeded

1. Exact ordered Primary Order approval stages and authorized role(s) at each stage, including whether Distributor-submitted orders follow the same chain.
2. Who can return, reject, cancel and resubmit, and required reason/cutoff rules.
3. Who can create invoices and who approves invoices; whether approval is separate from order approval.
4. Who can dispatch and record partial delivery.
5. Who can submit collection evidence, verify payment, and post ledger credit.
6. Which existing Admin/Finance permission records authorize each of those actions, and the tenant/global boundary.
7. Who may configure tenant workflow and Primary permission grants.
8. Exact read visibility for invoice, payment proof, ledger and reports by SO/ASM/RSM.
9. Whether a Distributor may read only its own statement and own payment verification status (recommended least-privilege baseline, not yet separately approved).
10. Exact live role alias and org hierarchy resolution, including whether multiple active assignments are supported.

## 9. Implementation and test boundary

Before executable RLS/RPC implementation:
- Inspect exact live/deployed role assignment and Admin permission DDL/data.
- Resolve the Distributor provisioning/membership blockers documented in the tenant authorization review.
- Add isolated Primary permission tables/helpers; do not change shared Supply Chain roles.
- Seed only the four explicitly approved submitter grants after identity/scope validation is ready.
- Keep all pending actions denied.
- Add database tests for every allow/deny cell, cross-tenant access, hierarchy escape, stale membership, duplicate assignments, role spoofing, self-approval attempt, and direct table-write attempt.
- Test in a disposable database before any production migration is considered.

No schema, migration, RPC, RLS policy, permission grant, UI, production data or deployment was changed by this document.
