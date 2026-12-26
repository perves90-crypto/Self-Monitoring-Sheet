# Primary Order / Invoice V3 Static Test Checklist

This checklist is a review contract, not executed test evidence.

- [ ] Invoice header FK binds exact source order, tenant, Distributor and Location.
- [ ] Invoice line FK binds invoice and source order line to the same order.
- [ ] Cross-order invoice-line substitution fails.
- [ ] Cross-tenant and cross-Distributor child substitution fails.
- [ ] Order and invoice line Location must equal source order Location.
- [ ] Applicable VAT with NULL rate fails.
- [ ] Non-applicable VAT requires NULL rule fields and zero VAT.
- [ ] VAT rate boundaries and out-of-range values are tested.
- [ ] Idempotency digest is exactly 64 lowercase hexadecimal characters.
- [ ] Idempotency result order belongs to the same actor, tenant and concern.
- [ ] Same idempotency key + same fingerprint returns one result.
- [ ] Same key + changed fingerprint is rejected.
- [ ] Completed idempotency record cannot be edited or deleted.
- [ ] Only processing → completed is permitted.
- [ ] Invoice status/approver changes are blocked while workflow is unapproved.
- [ ] Actor is derived from auth context, never client input.
- [ ] Order/invoice event and state changes are atomic.
- [ ] Server-side amounts reconcile from Cartons × authoritative DP Rate.
- [ ] VAT and rounding reconcile exactly using approved rule snapshot.
- [ ] Service-role, table-owner and BYPASSRLS paths are reviewed.
- [ ] Existing Supply Chain, Distributor Setup and Depot Inventory regressions pass.
- [ ] Concurrency tests prove no financial or stock over-reservation.

Execution status: NOT RUN. No PostgreSQL parser, disposable database, live Supabase project or production data was used.
