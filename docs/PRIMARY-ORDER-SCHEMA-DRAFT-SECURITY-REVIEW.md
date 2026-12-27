# Primary Order Schema Draft — Security Review

Status: static repository review only. This is not a live-schema validation, SQL execution, migration approval or production security certification.

Reviewed on 2026-12-26:
- `supabase/drafts/primary-demand-order-invoice-foundation.sql`
- `supabase/drafts/primary-financial-account-payment-ledger.sql`
- `supabase/drafts/primary-depot-stock-reservations.sql`
- `supabase/drafts/primary-permission-registry.sql`
- `docs/PRIMARY-DB-SCHEMA-BLUEPRINT.md`

## 1. Decision

**Do not promote these drafts to `supabase/migrations` yet.** They are useful design artifacts but contain integrity gaps and unresolved dependencies. Keep all Primary SQL under `supabase/drafts`.

No SQL was executed and no live Supabase project was inspected for this review.

## 2. Findings requiring correction before migration

### F-01 — Idempotency does not bind the request payload or operation (High)
The order draft has `unique(submitted_by, idempotency_key)`, but no stored request fingerprint and no explicit operation/tenant scope in the unique identity. A retry with a changed payload cannot be safely distinguished by the schema alone.

**Required:** persist a canonical request fingerprint; scope uniqueness to authenticated actor + tenant + operation; same key/same fingerprint returns the original result, same key/different fingerprint rejects. Enforce inside the submit RPC.

### F-02 — Child rows do not consistently enforce tenant identity (High)
`primary_order_lines` references only `primary_orders(id)`; order events also reference only the order ID. Invoice lines and invoice events similarly do not carry and enforce the tenant pair. This is weaker than the composite tenant-FK pattern in the schema blueprint.

**Required:** add tenant identity columns to child records and composite parent identities/FKs; ensure source order line references, invoice, distributor, location, SKU and tenant all agree. Confirm exact deployed parent keys before drafting constraints.

### F-03 — Distributor and Location are independently referenced (High)
Order and invoice headers have separate FKs to Distributor and Location. Those FKs do not prove that the selected Location is the canonical Location belonging to that Distributor, nor that both belong to the header's Company/Concern.

**Required:** canonical composite identity constraint where the deployed Distributor schema supports it, plus server-side validation of Distributor → linked Location → Company/Concern → DB Point → assigned Depot. Do not assume a client-supplied pair is valid.

### F-04 — Invoice approval CHECK permits stale approver on non-approved states (Medium)
The current check requires `approved_at IS NULL` for non-approved statuses but does not require `approved_by IS NULL`. A rejected/draft invoice could therefore retain an approver identity.

**Required:** define exact transition semantics and enforce both approver and timestamp consistency. For example, non-approved statuses must have both null; approved must have both non-null. If later reversal states retain original approval history, model that history in immutable events rather than weakening the header invariant.

### F-05 — Order lifecycle vocabulary implies unapproved decisions (High)
The draft permits order statuses including approved/rejected/cancelled/invoiced while the approval chain and action permissions remain unapproved. A CHECK constraint is not a workflow engine, but it can prematurely normalize unapproved states.

**Required:** settle initial allowed status and transitions only after the user approves the workflow. Keep transition authority in a strict server-side state machine; no generic client status update.

### F-06 — Snapshot immutability is documented but not enforced by the shown DDL (High)
SKU code/name and DP Rate snapshots, invoice totals and order identity fields are ordinary mutable columns. RLS/revoked direct writes reduce exposure but future privileged RPCs or service operations could still mutate them.

**Required:** narrowly scoped transition RPCs and database guards for immutable snapshots after submit/issue; corrections use audited compensating documents. Test service-role/owner paths too.

### F-07 — Event append-only protection is incomplete in the order/invoice draft (High)
The order/invoice draft describes event tables as append-only and revokes client access, but the shown DDL does not install immutable UPDATE/DELETE triggers for those event tables. Privileged code could still rewrite history.

**Required:** add reviewed append-only guards and privilege tests for every event/ledger table, including trigger-owner and service-role threat model. Events must derive actor from `auth.uid()` or a trusted server identity.

### F-08 — VAT CHECKs do not validate arithmetic or tax-rule provenance (High)
The CHECKs verify presence of rate/treatment when VAT applies, but do not prove rate effective date, tax classification, tenant applicability, inclusive/exclusive arithmetic, rounding, or source rule version.

**Required:** no active VAT rule until approved; when applicable, snapshot rule ID/version and calculate on server with agreed rounding. If an applicable rule's treatment is unknown, block submission. No applicable authorized rule means VAT zero.

### F-09 — Role snapshot is client-forgeable unless the RPC overwrites it (High)
`submitted_as_role` and event `actor_role_snapshot` are text fields. Constraints alone cannot prove the actor's actual operational role/scope.

**Required:** derive actor only from `auth.uid()`; resolve verified active assignment and scope server-side; write snapshots from that resolution. Never accept client role, actor, tenant or scope as authoritative.

### F-10 — Financial account/payment aggregates need reconciliation invariants (High)
The financial draft contains account balances, payment aggregate reserved/allocated amounts and child payment allocation rows. Comments acknowledge aggregate totals require atomic RPC enforcement; current table CHECKs alone cannot guarantee that aggregate columns equal the sum of child allocations or that posted-to-advance payments are excluded from separate available-payment capacity.

**Required:** one locked account/payment transaction, authoritative ledger reconciliation, unique source posting references, exact allocation-sum validation and explicit state transition rules. Avoid treating mutable balance columns as an independent truth source.

### F-11 — Stock reservations cannot safely run until all shared writers coordinate (Critical)
The Primary reservation draft adds Primary-owned allocations, but the inspected repository did not establish a complete common locking protocol across every physical stock receipt, adjustment, source reservation/release and dispatch writer. A Primary-only `FOR UPDATE` does not stop writers that do not take the same lock.

**Required:** inventory all in-repo and external writers; coordinate a shared batch-row lock protocol; only then enable reservation/dispatch RPCs. Keep reservation SQL non-executable meanwhile.

### F-12 — Reservation and financial draft cross-dependencies must be migration-ordered (Medium)
Reservation tables reference Primary order tables; financial reservations reference Primary orders. Permission/eligibility records depend on verified tenant identity. These are not independent migrations and must not be applied before their parent schema and canonical identity gates.

**Required:** use the dependency plan and apply only after P0–P9 evidence gates. Avoid a partially installed state that appears operational.

## 3. Additional schema questions

- Confirm whether `sku_items.dp_rate` is numeric and what its precision/rounding contract is in the live schema.
- Confirm Distributor-to-Location key and tenant columns from the deployed schema, not only repository migration history.
- Confirm whether `quantity_reserved` is already inclusive of any existing reservation categories and how it is maintained.
- Confirm expiry, damage, quality-hold and inactive batch source fields.
- Confirm invoice numbering and cancellation/credit-note semantics.
- Confirm the exact tenant-aware read model and RLS policy design; current no-policy default-deny is safe but not yet a usable UI contract.
- Confirm the permissions needed for trusted function owner and explicit EXECUTE grants; do not grant table access to clients as a shortcut.

## 4. Remediation order

1. Run the read-only migration/schema preflight against the intended Supabase project.
2. Reconcile actual migration history and deployed columns/constraints/functions/policies.
3. Correct canonical Distributor/Location tenant identity and provisioning/membership.
4. Finalize child tenant FKs, idempotency fingerprint and immutable audit/snapshot protections.
5. Verify financial ledger and payment allocation invariants.
6. Verify every shared Depot stock writer and common lock protocol.
7. Resolve role aliases, scope and explicit permissions; do not seed grants before approval.
8. Obtain explicit approval for workflow and VAT rules.
9. Only then prepare executable migrations and RPC implementation, followed by security and concurrency tests.

## 5. Evidence boundary

This review is based on static files fetched from the named GitHub branch. It does not prove that the files match the live database. No migration, SQL query, automated test, permission change, data repair, or deployment was performed.
