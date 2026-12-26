# Primary Order System — Migration Dependency Plan and Release Gates

Status: planning document only. No executable migration is authorized by this file.

## 1. Migration principles

- Keep all new Primary schema isolated and namespaced with `primary_`.
- Never repurpose or silently alter Supply Chain Demand tables, RPCs, roles, or workflow.
- Shared masters remain canonical; Primary must not create duplicate Distributor, SKU, tenant, organization or Depot masters.
- All draft SQL stays under `supabase/drafts` until prerequisites, exact deployed schema, approvals and rollback plan are verified.
- A migration must be additive where possible, rerunnable only when explicitly designed to be so, and guarded against unknown legacy data.
- No production migration, backfill, permission grant, or deployment without explicit approval.

## 2. Dependency graph

```text
P0 Live schema + migration-state inventory
 |
 +--> P1 Tenant / Distributor identity and provisioning repair
 |      +--> P2 Membership + operational role/scope resolver
 |              +--> P3 Primary permission registry + grants
 |                      +--> P4 Eligibility registry + invalidation
 |
 +--> P5 SKU / DP / VAT authoritative configuration
 |
 +--> P6 Financial account + payment ledger reconciliation
 |      +--> P7 Financial reservation / allocation locking
 |
 +--> P8 Depot stock writer inventory + shared lock protocol
 |      +--> P9 Primary stock reservation schema
 |              +--> P10 Atomic submit transaction
 |
 +--> P11 Order lifecycle + configured approval workflow
 |      +--> P12 Invoice creation / approval
 |
 +--> P13 Delivery / dispatch (blocked on P8/P9)
 +--> P14 Collection verification / posting (blocked on P6/P7)
 |
 +--> P15 RLS / grants / audit / concurrency / regression QA
         +--> P16 UI integration and final end-to-end test
```

Dependencies are gates, not an instruction to run migrations in numerical order if live schema differs.

## 3. Phase gates

### P0 — Read-only live schema preflight (mandatory first)
- Confirm target project identity and environment.
- Compare applied migration history with repository migration files.
- Inspect exact columns, constraints, indexes, triggers, RLS, grants, policies, functions and views referenced by drafts.
- Run schema preflight and Distributor readiness dry-run only after checking that their referenced columns exist.
- Record counts and exceptions; do not repair data in the audit.
- Gate: signed-off schema snapshot and evidence of migration state. If unavailable, stop.

### P1/P2 — Canonical tenant, provisioning and membership
- Resolve Company/Concern from trusted canonical mapping.
- Correct Distributor provisioning so Location and Supply Chain role assignment receive the same tenant pair and an active `user_concern_memberships` row is created in the same DB transaction.
- Validate assigned Depot tenant, DB Point and organization ancestry.
- Design safe legacy backfill with explicit mapping, dry-run counts, collision detection and rollback.
- Preserve existing Distribution Setup/Supply Chain user experience and semantics; any shared provisioning change needs separate explicit approval.
- Gate: zero unexplained tenant/membership mismatches; idempotent provisioning contract passes.

### P3/P4 — Primary permission and eligibility
- Confirm actual operational role keys and scope resolver; do not guess aliases.
- Add Primary-only permission definitions/grants and immutable grant events; seed only the approved Submit permission after scope mapping is proven.
- Add Eligibility registry and source snapshot/version invalidation; no user self-certification.
- Gate: allow/deny security contract passes for Distributor own DB, SO DB Point, ASM Area and RSM Region, plus all cross-tenant and spoofing denials.

### P5 — Price and tax authority
- Verify active SKU Master DP Rate column/type/precision and effective-date semantics.
- Confirm SKU active state and unit conversion data; never infer pieces-per-carton.
- Establish approved VAT classification, rate, effective period and inclusive/exclusive treatment. If no applicable authorized rule exists, VAT remains zero; if applicable rule is ambiguous, order submit is blocked.
- Gate: server-only DP snapshot and exact monetary calculation tests pass.

### P6/P7 — Financial ledger and reservation
- Identify authoritative Advance Balance, Unused Credit, Credit Limit, Used Credit and online payment records.
- Reconcile opening balances and verified payment states; ensure payments posted to Advance Balance are not counted again.
- Approve import, verification, reversal and adjustment authority.
- Implement account/payment row locking and unique payment allocations.
- Gate: duplicate allocation and concurrent overspend tests pass; ৳0.01 over-limit is rejected.

### P8/P9 — Depot source writer compatibility and Primary reservations
- Inventory every writer of `supply_chain_depot_inventory_batches` and source reservation quantity, including Edge Functions, RPCs, admin tools, scheduled jobs and external integrations.
- Confirm all writers lock the same batch rows in deterministic order.
- Verify expiry/damage/quality-hold flags, FIFO/FEFO and shortage policy.
- Only then adapt the Primary-owned reservation draft, verify composite identities against deployed schema, add RLS and tightly scoped privileges.
- Gate: concurrent receipt/reserve/release/dispatch tests show no oversell or double reservation. If any writer cannot participate, Primary stock reservation and dispatch remain disabled.

### P10 — Atomic Primary submit
- Implement the one trusted submit RPC only after P1–P9 relevant gates pass.
- In one transaction: auth/scope/eligibility, server DP/VAT, finance lock and validation, batch lock and allocation, order/line/reservation/financial allocation/audit/idempotency writes.
- Gate: all-or-nothing rollback, idempotency, cross-tenant denial, concurrent financial and stock contention tests pass.

### P11/P12 — Workflow and invoice
- Obtain explicit approval-chain decisions and action permissions.
- Keep approval chain configurable, but do not seed an unapproved default.
- Separate order approval from invoice creation and invoice approval.
- Gate: only approved invoices count as Primary Sales; unauthorized transitions fail closed.

### P13/P14 — Delivery and collection
- Delivery/dispatch requires shared Depot lock protocol and atomic on-hand + reservation + source ledger updates.
- Collection posting requires verified payment and authoritative ledger, duplicate prevention and audit.
- Gate: partial dispatch and payment posting/reversal reconcile exactly.

### P15/P16 — Security, regression and UI integration
- Validate RLS, grants, SECURITY DEFINER search_path, function ownership, execute privileges, tenant isolation, append-only history, audit completeness and concurrency.
- Regression test existing Supply Chain Demand, Depot Inventory, Distribution Setup, SKU/Stock, IMS and Daily Sales. Do not change their workflows as a side effect.
- Integrate UI only against approved RPC contracts; client controls remain editable while draft financial amount exceeds available balance, but Submit is authoritatively rejected server-side.
- Gate: complete automated suite, build, final end-to-end test and explicit Production release approval.

## 4. Rollback and recovery

- Every phase must have a forward-fix and rollback strategy before migration.
- Prefer additive schema. Do not drop/rename shared columns or alter existing workflow status meanings.
- Backfill must be staged, counted, reversible and auditable.
- If any constraint fails, abort transaction/migration; do not partially mark accounts READY.
- For committed business events, use audited compensating entries, not destructive history edits.
- Preserve migration checksum/history; never edit an already-applied migration.

## 5. Current repository evidence and status

- Order/invoice, finance, stock reservation, permission, tenant readiness and eligibility artifacts are drafts/designs, not deployed schema.
- Prior repository inspection did not establish live Supabase migration state.
- No operational source Depot batch writer/RPC was identified in the inspected repository files; that is not proof that no external or uninspected writer exists.
- Distributor provisioning source reviewed in the repository does not populate the required Company/Concern pair or active tenant membership under the later tenant-enforcement contract; the actual deployed function must be inspected before repair.
- Role aliases, admin permissions, finance ledger source, VAT configuration and approval chain remain unresolved.

## 6. Approval boundary

This plan does not authorize:
- applying any migration or executing any SQL against Supabase;
- changing shared Distributor provisioning or Supply Chain workflows;
- seeding permission grants or eligibility READY states;
- modifying financial opening balances or payment records;
- enabling stock reservations, dispatch, invoice approval or collection posting;
- Production deployment or release.

## 7. Completion evidence required

For every phase record: target environment, migration IDs, reviewed diff, preflight result, row counts, test evidence, approver, rollback plan and post-apply verification. A phase is complete only when evidence is recorded; a committed design document is not implementation.
