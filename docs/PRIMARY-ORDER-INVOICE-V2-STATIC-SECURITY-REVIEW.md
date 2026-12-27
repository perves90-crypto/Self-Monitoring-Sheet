# Primary Order & Invoice SQL Draft v2 — Static Security Review

Status: static source review only. No PostgreSQL parser, database, migration, RPC, or live Supabase project was used. The SQL remains a non-executable review draft.

Reviewed file: `supabase/drafts/primary-demand-order-invoice-foundation-v2.sql`
Review date: 2026-12-26.

## Decision

**Do not promote or execute v2 yet.** The draft materially improves tenant-bound child records, invoice approver consistency, snapshot guards and event immutability. The following defects and unresolved controls must be addressed first.

## Findings

### F1 — Invoice line can pair an invoice with a different order's line (Critical)
The invoice FK binds `invoice_id` to the invoice tenant/Distributor. The source-line FK independently binds `source_order_line_id` to the supplied `order_id` and tenant/Distributor. There is no constraint proving that the invoice's own `order_id` equals the line's `order_id`. A caller with a privileged write path could attach a line from Order B to an Invoice for Order A when tenant/Distributor are the same.

**Required:** expose a composite invoice key including `order_id`, then make the invoice-line FK include `invoice_id, order_id, company_id, concern_id, distributor_id`. Test cross-order substitution.

### F2 — VAT rate CHECK can accept NULL rate (High)
Both VAT provenance CHECKs use `vat_rate_basis_points between ...` without an explicit `IS NOT NULL`. In PostgreSQL a CHECK expression evaluating to NULL passes. With other provenance fields populated, a NULL rate can therefore evade the intended required-rate rule.

**Required:** add `vat_rate_basis_points IS NOT NULL` in the applicable branch (and an explicit null condition in the non-applicable branch). Test NULL, lower/upper boundaries and out-of-range values.

### F3 — Idempotency fingerprint and state are mutable (High)
The idempotency table has no immutability guard. A privileged write path could alter actor/tenant/key/fingerprint/result after the fact. A 64-character length check also does not prove a hexadecimal SHA-256 value.

**Required:** immutable identity/fingerprint fields; narrowly defined processing → completed transition only; fingerprint format validation; unique transaction semantics; no delete. Bind completion to the exact created order. Same key/same payload returns original result; same key/different payload rejects.

### F4 — Invoice state transitions are not constrained by the trigger (High)
The invoice snapshot trigger protects commercial fields and checks that an approved invoice has approver/time, but does not enforce allowed state transitions or require the approval event to be written atomically. A privileged update can move between statuses or replace approval metadata without a corresponding event.

**Required:** one narrow server-side state machine; enforce valid prior→next transitions, actor permission, event insertion and header update in one transaction. No default approver chain is approved.

### F5 — Event actor is not bound to the document action (High)
Event tables have tenant-aware parent FKs but no database rule that the actor is the authenticated submitter or an authorized actor for the event. This is expected to be enforced in a trusted RPC, but no such RPC exists.

**Required:** derive actor from `auth.uid()` (or a controlled server identity); never accept caller-supplied actor. Verify current permission/scope for every action and write event + state change atomically.

### F6 — Invoice Distributor Location can differ from source order Location (High)
Invoice header composite FK binds order, tenant and Distributor but not `distributor_location_id`. A privileged path could set a different Location for the same Distributor/tenant. Canonical Distributor→Location relationship is also not verified in live schema.

**Required:** include source Location in a composite identity/FK where the actual schema supports it, or strictly compare against the source order and canonical shared master in the trusted invoice-creation transaction.

### F7 — Order header status is frozen to submitted (Medium / intentional gate)
The order CHECK currently permits only `submitted`. This is safe against unapproved workflow assumptions, but it also means no review/approval lifecycle can operate until a later approved migration changes the constraint and introduces a state machine.

**Required:** retain this restriction until the user approves the approval chain. Do not loosen it merely to make UI appear functional.

### F8 — Snapshot guards leave operational metadata writable (Medium)
Order header guard intentionally does not compare `workflow_status` and `updated_at`; invoice guard allows status/approver metadata to change. The order CHECK currently limits status to submitted, but `updated_at` can be rewritten. This is not an authority source and should be system-managed.

**Required:** update timestamps only through trusted functions; include transition guards and immutable identity checks. No client table writes.

### F9 — Trigger and RLS owner/service bypass is not fully designed (High)
RLS is enabled but not forced; table owners and BYPASSRLS roles can bypass RLS. Trigger functions are invoker functions with fixed search_path, but owner, schema CREATE privileges, service-role grants and migration-owner threat model are not established.

**Required:** verify owners, grants, PUBLIC EXECUTE, schema privileges, trigger ownership and service-role paths in target DB. RLS is not a substitute for RPC authorization. Do not use FORCE RLS as a blanket fix without validating trusted function behavior.

### F10 — Header arithmetic is not enforced by CHECKs (High)
The schema checks nonnegative amounts and VAT provenance but does not prove subtotal equals line totals, VAT arithmetic follows the snapshotted rule, or total equals subtotal adjusted for inclusive/exclusive VAT. Line base amounts likewise are not tied to quantity × DP Rate.

**Required:** compute all values server-side using exact numeric/paisa arithmetic and approved rounding. Validate aggregate line totals and VAT inside one transaction before insert; persist the calculation/version evidence.

### F11 — Canonical shared Distributor/Location and tenant mapping remains unresolved (Critical gate)
The draft has independent FKs to shared Distributor and Location. Static repository review did not establish a live canonical composite identity key or applied migration state.

**Required:** run read-only preflight against the intended Supabase project, reconcile tenant mapping, and verify Distributor→Location→DB Point→Depot. Until then, no order submit RPC or account eligibility should be enabled.

### F12 — No executable RPC, read policies or approval grants exist (Expected incomplete state)
Direct client access is revoked and no policies are created. This is fail-closed but means the draft is not yet a working module. No approval chain or permissions were approved.

**Required:** after prerequisites, design narrow server RPCs and scoped read policies separately. Do not add role grants or approval routing without explicit user decision.

## Positive controls observed

- Primary tables are separate from Supply Chain Demand.
- Order child rows carry tenant and Distributor keys.
- Order line source SKU is FK-bound to shared SKU master; DP Rate snapshot is present.
- Invoice approver and timestamp must both be present when approved and both null otherwise.
- Order/invoice lines and event tables have mutation-blocking triggers.
- Client table privileges are revoked and RLS is enabled.
- Order workflow is restricted to submitted, avoiding an invented approval chain.

## Required remediation sequence

1. Fix F1 and F2 in the draft.
2. Add idempotency immutability and transition contract (F3).
3. Specify invoice transition state machine and event atomicity (F4–F5), without selecting an unapproved approver chain.
4. Resolve source Location identity (F6, F11).
5. Define arithmetic/rounding tests (F10).
6. Complete target DB owner/grant/RLS preflight (F9).
7. Only then produce a reviewed executable migration candidate; it still requires explicit user approval before application.

## Evidence boundary

This review is based only on the fetched repository draft. No SQL was executed or parsed by PostgreSQL; no automated test passed; no live database or production data was inspected or changed.
