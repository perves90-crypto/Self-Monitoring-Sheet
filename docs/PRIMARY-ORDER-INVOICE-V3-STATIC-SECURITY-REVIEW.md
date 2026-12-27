# Primary Order / Invoice Foundation V3 — Static Security Review

Status: source-level static review only. This does not certify PostgreSQL execution or live Supabase compatibility.

## V3 changes against V2

1. **Invoice/source-order-line cross-link (F1):** Order lines and invoice lines carry Distributor Location. Invoice header binds to the source order using tenant, Distributor and Location composite identity. Invoice lines bind both to the exact invoice/order/location and to the exact source order line/order/location/SKU. This closes the ordinary FK-valid cross-order substitution path.
2. **VAT nullable CHECK (F2):** Both order and invoice applicable-VAT branches explicitly require vat_rate_basis_points IS NOT NULL.
3. **Idempotency mutation (F3):** Fingerprint must be 64 lowercase hexadecimal characters. Result order is bound to the same actor/submitter, concern and company. Identity/fingerprint/creation timestamp are immutable; only processing → completed with one result and completion timestamp is allowed; delete is rejected.
4. **Invoice state transitions (F4):** Invoice approval status, approver and approval timestamp are frozen on update. This is intentionally fail-closed because approval routing and permission grants have not been approved.
5. **Event actor trust (F5):** Not fully solved by table DDL. Future trusted RPC must derive actor from auth context, validate permission and write event + state atomically. Client actor values remain untrusted.
6. **Invoice Location consistency (F6):** Invoice header Location is bound to the exact source order Location; invoice lines repeat and enforce that same Location.
7. **Order workflow (F7):** Order remains submitted-only; no approval chain is invented.
8. **Operational metadata (F8):** Not fully solved. Header updated_at and trusted update pathways still require reviewed RPC/trigger ownership and privilege design.
9. **RLS and privileged execution (F9):** RLS is enabled and direct client grants revoked, but owner/service-role/BYPASSRLS and function-owner threat model still needs target-database preflight.
10. **Amount arithmetic (F10):** Not solved by row CHECKs. Trusted server transaction must calculate and validate line totals, subtotal, VAT, rounding and invoice/order reconciliation.
11. **Canonical shared tenant mapping (F11):** Still a hard blocker. Composite Primary-owned keys do not prove that the shared Distributor, Location, tenant, DB Point and Depot mapping is correct in the live database.
12. **RPC/read policy/permissions (F12):** Intentionally absent. No default workflow, approval grants, client read policies or RPCs are introduced.

## Required tests before promotion

- Cross-order invoice line substitution must fail at the FK layer.
- Cross-tenant, cross-Distributor and cross-Location substitutions must fail.
- Applicable VAT with NULL rate must fail.
- Fingerprint invalid length, uppercase, and non-hex characters must fail.
- Idempotency identity mutation, completed-record mutation and delete must fail.
- Processing → completed succeeds only when result order belongs to the same actor/tenant.
- Every invoice status/approver update must fail until the approved state-machine migration replaces the freeze.
- Review trigger behavior under authenticated, service-role, table-owner and BYPASSRLS execution.
- Verify exact FK candidate-key compatibility on the intended PostgreSQL version.
- Test the complete migration on a disposable database before any target preflight.

## Release decision

V3 remains in supabase/drafts, not supabase/migrations. Do not execute or deploy it. Live schema state, PostgreSQL execution, trusted RPC authorization, financial ledger locks, Depot stock writer coordination and workflow approval remain outstanding. No tests are claimed as passed.
