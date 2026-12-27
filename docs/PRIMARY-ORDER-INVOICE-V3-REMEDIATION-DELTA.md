# Primary Order / Invoice V3 Remediation Delta

Status: implementation contract only. The V2 SQL remains the last complete SQL review draft. A V3 SQL file was briefly created during editing, failed static integrity checks, and was removed before handoff. Do not use that removed draft.

## Structural corrections required in the next complete SQL candidate

### 1. Bind invoice lines to the invoice's own source order
- Add `distributor_location_id` to order lines and invoice lines.
- Add a unique candidate key on order header: `(id, company_id, concern_id, distributor_id, distributor_location_id)`.
- Add a unique candidate key on invoice header: `(id, order_id, distributor_location_id, company_id, concern_id, distributor_id)`.
- Invoice header must reference the order using the full tenant, Distributor and Location identity.
- Invoice line's invoice FK must include `invoice_id, order_id, distributor_location_id, company_id, concern_id, distributor_id`.
- Invoice line's source order-line FK must include `source_order_line_id, order_id, company_id, concern_id, distributor_id, distributor_location_id, sku_id`.
- This makes it impossible to pair an invoice for Order A with a source line from Order B through ordinary FK-valid inserts.

### 2. VAT NULL handling
For an applicable VAT branch, require `vat_rate_basis_points IS NOT NULL` before checking its range. Non-applicable VAT must continue to require a NULL rate and zero VAT amount. PostgreSQL CHECK constraints accept NULL results, so this explicit predicate is essential.

### 3. Idempotency
- Validate a 64-character lowercase hexadecimal digest (length plus lowercase/hex-only validation; avoid a fragile end-anchor expression).
- Bind the result order to the same tenant and actor/submitter through a composite FK.
- Freeze actor, tenant, operation, idempotency key, fingerprint and creation timestamp.
- Permit only one transition: processing with no result → completed with one result and completion timestamp.
- Forbid deletion and mutation after completion.
- The trusted submit transaction must still compare fingerprints and atomically create the order, lines, stock/financial reservations and idempotency result.

### 4. Invoice workflow remains disabled
Until the user approves the actual approval routing and permissions, do not permit invoice status/approver fields to change after creation. Keep any proposed statuses as inert vocabulary only. A later state-machine RPC must authorize actor, validate transition, write event and update header in one transaction.

## Findings that remain hard blockers (not solved by DDL alone)

- Trusted RPCs must derive actor from auth context and validate operational role/scope/grants.
- Canonical Distributor → Location → tenant → DB Point → Depot mapping must be verified against the live schema.
- Exact subtotal, line amount, VAT arithmetic and rounding need a server-side calculator and transaction-level validation.
- RLS owner, service-role, BYPASSRLS, function owner, trigger owner, schema CREATE and EXECUTE grants need target-database preflight.
- Financial balance/payment allocation locks and all shared Depot stock writers must be inventoried and coordinated.
- Approval chain and permissions remain unapproved.

## Release rule

Do not execute, promote or deploy a corrected SQL candidate until the complete source has passed static review, a disposable PostgreSQL migration test, the read-only target preflight and the user's explicit authorization. No production changes are implied by this document.
