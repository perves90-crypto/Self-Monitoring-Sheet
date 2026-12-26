# Primary Order & Invoice — Corrected Schema Design (Review Draft)

Status: design specification only; NOT executable SQL and NOT a migration. Prepared from static GitHub source review on 2026-12-26. Live Supabase schema, migration history and data have not been inspected.

## 1. Safety decision

Keep all existing Primary SQL in `supabase/drafts`. Do not apply, promote, or deploy until the read-only preflight is run against the explicitly selected project and every dependency gate is evidenced. Existing Supply Chain Demand, Distribution Setup and Depot Inventory workflows remain separate and unchanged.

## 2. Corrected entity model

Primary-owned records:
- `primary_orders`: immutable submitted commercial snapshot plus current workflow state.
- `primary_order_lines`: SKU/quantity/DP snapshot lines, tenant-bound to exactly one order.
- `primary_order_events`: append-only transition history.
- `primary_order_idempotency`: actor/tenant/operation-scoped request key and canonical payload fingerprint.
- `primary_invoices`: invoice snapshot tied to the exact source order, tenant and Distributor.
- `primary_invoice_lines`: immutable invoice line snapshots linked to exact invoice and source order line.
- `primary_invoice_events`: append-only invoice history.

Separate financial, permission, eligibility and Depot reservation entities remain in their own drafts and must be joined only through verified composite identities. No Primary entity becomes a duplicate shared master.

## 3. Tenant and parent-child identity

Every Primary child row must carry `company_id`, `concern_id`, and where relevant `distributor_id`. Parent tables must expose matching unique keys, then children reference the full key rather than only UUID.

Required identity pattern (illustrative, not executable until actual schema is confirmed):

```sql
-- Parent candidate key
UNIQUE (id, company_id, concern_id, distributor_id)

-- Child relationship
FOREIGN KEY (order_id, company_id, concern_id, distributor_id)
  REFERENCES primary_orders (id, company_id, concern_id, distributor_id)

-- Order line candidate key
UNIQUE (id, order_id, company_id, concern_id, distributor_id, sku_id)
```

Invoice line must bind to both the invoice and the exact source order line. A line must not be attachable to another invoice, order, Distributor, tenant or SKU by swapping UUIDs.

Do not add a composite Distributor/Location FK until the live Distributor schema is inspected and a canonical unique key exists. The trusted submit function must independently resolve Distributor → canonical Location → Company/Concern → DB Point → assigned Depot and reject any mismatch. Client-supplied Location, tenant or Depot is never authoritative.

## 4. Idempotency contract

Use a dedicated table rather than relying only on `UNIQUE(submitted_by, idempotency_key)`.

Required logical key:
`(company_id, concern_id, actor_user_id, operation_key, idempotency_key)`.

Required fields:
- `request_fingerprint`: cryptographic hash of a canonical, normalized request (ordered SKU identifiers and quantities, Distributor context and operation version).
- `result_order_id`: nullable until the transaction succeeds, then bound to the created order.
- `created_at`, `completed_at`, and a constrained processing/result state.

Rules:
1. Acquire the unique key inside the same transaction as order creation.
2. Same key and same fingerprint returns the original committed order/result.
3. Same key and different fingerprint returns an idempotency conflict.
4. Failed transaction leaves no completed key/order/reservation artifacts.
5. Do not accept actor, tenant or operation identity from the request body; derive actor from `auth.uid()` and tenant from canonical server-side resolution.

## 5. Order and invoice lifecycle

Do not encode unapproved workflow decisions as active grants or transitions. The schema may store a minimal initial state such as `submitted`; the exact transition vocabulary must be finalized with the approval-chain decision. No default SO/DB → ASM → RSM → Admin/Finance chain is implied.

Order approval, invoice creation and invoice approval are separate events. Primary Sales reports count only invoices whose approval transition is validly recorded as approved.

Invoice approval consistency:
- Approved header requires both `approved_by` and `approved_at`.
- Non-approved header requires both fields null.
- If approval is later reversed, preserve the original approval in immutable events and represent the current state separately; do not leave a stale approver on a non-approved header.

Every transition must be executed by a narrow server-side state-machine function. No generic client-controlled status update.

## 6. Immutable snapshots and audit

After submission, protect order identity, tenant, Distributor, submitted actor, SKU identity snapshots, quantity, DP rate and calculated monetary snapshots from ordinary mutation. Invoice issue/approval similarly freezes invoice number, line snapshots and totals.

Corrections require an explicitly authorized compensating document/event; never silently rewrite historical business facts.

For order and invoice event tables:
- Revoke direct client INSERT/UPDATE/DELETE.
- Use append-only enforcement for UPDATE and DELETE, including a reviewed trigger/privilege design.
- Derive actor from `auth.uid()` for authenticated RPCs, or from a narrowly controlled trusted server identity for service operations.
- Record prior state, next state, action, reason, tenant, timestamp and effective permission/grant reference.
- Review table owner, trigger owner, SECURITY DEFINER owner and service-role bypass paths. A trigger alone is not a substitute for privilege design.

## 7. Price, quantity and VAT snapshots

- Price source is SKU Master DP Rate only; never TP Rate.
- Read DP Rate on the server at submit and snapshot it. Ignore client price.
- Store quantity in Cartons at numeric precision 3; validate positive quantity and reject excess decimal precision.
- Store money in exact numeric precision or integer paisa; do not use floating point.
- VAT is zero when no applicable authorized tax rule exists.
- If a tax rule applies, snapshot rule identifier/version, classification, rate, effective date and inclusive/exclusive treatment. If any required treatment is unresolved, block submission rather than guessing.
- Define rounding and invoice arithmetic in a tested server-side calculator before enabling the transaction.

## 8. Financial and stock references

Order submission must not trust denormalized account totals or client stock values. Financial capacity must be recomputed/validated under account and payment locks from reconciled authoritative records. Verified online payments already posted into Advance Balance must not be counted again.

Stock availability must include source reservations and active Primary reservation remainder. Primary must not overwrite source `quantity_reserved`. No stock reservation or dispatch RPC may be enabled until every writer of the shared Depot batch source follows the same row-lock protocol. Expiry, damaged/blocked stock and FIFO/FEFO policy must be established first.

## 9. RLS and function access contract

- Enable RLS on all Primary-owned tables.
- Default deny until exact scoped read policies are reviewed.
- Revoke direct authenticated writes to authoritative order, invoice, event, idempotency, financial and reservation tables.
- Expose only narrow RPCs with explicit EXECUTE grants.
- SECURITY DEFINER functions require fixed safe `search_path`, minimal owner privileges, fully qualified object names, strict input validation and no caller-controlled actor/scope.
- Test anon, authenticated, service-role and table/function owner paths; confirm no accidental PUBLIC execute.
- RLS does not replace business authorization inside RPCs.

## 10. Pre-migration gate checklist

- [ ] Correct Supabase project/environment identified.
- [ ] Applied migration history reconciled with repository.
- [ ] Exact live Distributor → Location relationship and tenant unique keys confirmed.
- [ ] Company/Concern membership and operational role/scope mappings confirmed.
- [ ] SKU DP Rate type, precision, active state and carton conversion confirmed.
- [ ] VAT rule source and calculation/rounding approved.
- [ ] Financial ledger and verified payment source reconciled.
- [ ] Every Depot stock writer inventoried; common lock protocol proven.
- [ ] Approval chain and transition permissions explicitly approved.
- [ ] RLS, grants, SECURITY DEFINER, immutable history and snapshot tests pass.
- [ ] Rollback and forward-fix plans reviewed.
- [ ] Explicit approval obtained before executable migration or Production action.

## 11. Security test requirements

Must include:
- Cross-tenant parent/child UUID substitution rejected by composite FKs.
- Invoice line cannot reference an order line from another invoice/order/Distributor.
- Distributor/Location/Depot mismatch rejected server-side.
- Same idempotency key + same payload returns one order; changed payload rejected.
- Two concurrent submits cannot over-reserve financial capacity or the same Depot stock.
- Client spoofing of actor, role, tenant, price, VAT, balance, stock and status ignored/rejected.
- Submitted snapshots and event history cannot be mutated through client, service or owner execution paths except through documented compensating flows.
- Non-approved invoice cannot retain approver identity.
- Only approved invoices count as sales.
- Existing Supply Chain and Depot workflows pass regression unchanged.

## 12. Evidence boundary

This document is a corrected target design based on repository drafts and a static review. It does not claim that the current SQL drafts have been edited to match it. No SQL was executed, no live database inspected, no automated tests run, no permission or data changes made, and no deployment performed.
