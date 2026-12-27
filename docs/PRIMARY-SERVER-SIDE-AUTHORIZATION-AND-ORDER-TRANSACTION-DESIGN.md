# Primary Server-side Authorization Helper & Transaction Integration Design

Status: design contract only. No executable function, migration, RPC, grant, live query, or deployment is included.

## 1. Objective

Define the narrow server-side boundary that authorizes an authenticated actor to submit a Primary Demand / DB Order for one canonical Distributor, then atomically validates and reserves stock and financial capacity.

This design builds on:
- `PRIMARY-PERMISSION-DATABASE-AND-AUTHORIZATION-CONTRACT.md`
- `PRIMARY-PERMISSION-HELPER-AND-SECURITY-TEST-CONTRACT.md`
- `PRIMARY-DISTRIBUTOR-ACCOUNT-READINESS-AND-ELIGIBILITY-REGISTRY.md`
- `PRIMARY-DEPOT-RESERVATION-TRANSACTION-AND-CONCURRENCY-DESIGN.md`
- `PRIMARY-CREDIT-CONTROL` decisions and existing source audit documents.

No Supply Chain workflow or RPC is reused.

## 2. Proposed helper boundary

Conceptual interface (not an implemented SQL signature):

```text
primary_authorize_order_submit(
  authenticated_actor_id := auth.uid(),
  canonical_distributor_id,
  request_context
) -> authorization decision + canonical scope snapshot
```

The actor ID must be obtained inside trusted server/database code from the authenticated session. The client must not supply or override actor ID, role, tenant, DB Point, Area, Region, Depot, eligibility status, grant ID or approval status.

The helper returns only:
- allow/deny;
- stable internal denial code;
- canonical Company/Concern, Distributor, Location, DB Point and assigned Depot identifiers;
- verified scope and readiness-check reference/version;
- explicit permission-grant reference.

It must not return broad profile, credential, payment or unrelated tenant data.

## 3. Fail-closed authorization sequence

Within the same transaction as order submission:

1. Require a valid authenticated session; reject null `auth.uid()`.
2. Load the canonical active Distributor and linked Location.
3. Derive Company/Concern from canonical linked records; never trust client tenant fields.
4. Verify the exact active `user_concern_memberships` row for actor and tenant.
5. Resolve the actor's operational assignment using the verified live schema and approved role aliases:
   - Distributor user: own canonical Distributor only.
   - SO: only explicitly assigned DB Point(s).
   - ASM: only explicitly assigned Area(s).
   - RSM: only explicitly assigned Region(s).
6. Confirm organization ancestry is active and the Distributor's DB Point belongs to the resolved Area/Region/Division hierarchy.
7. Verify canonical active Supply Chain role assignment if required by the approved schema contract; do not infer role from display labels.
8. Verify assigned Depot is active, type Depot, and belongs to the same Company/Concern.
9. Read current Primary eligibility projection and immutable check; require READY, current policy/check version, no expiry, suspension or invalidation. Recompare its source snapshot with current canonical records.
10. Verify an explicit active `primary.order.submit` permission grant for the exact actor/role and Distributor scope. The four submitter classes are approved in principle, but actual role aliases and grants remain gated until source mapping is verified.
11. Reject duplicate, ambiguous or multiple conflicting active assignments unless a documented resolver rule has been approved.
12. Return the canonical decision to the transaction; never let a client-provided cached decision bypass these checks.

No implicit Admin or Finance bypass. No new Finance role. No approval, invoice, dispatch, collection or adjustment permission is implied.

## 4. Transaction boundary

The eventual submit RPC is the only trusted entry point for creating a Primary order and its initial reservations.

Recommended logical sequence:

A. Validate request envelope
- Validate idempotency key and request size.
- Validate each SKU belongs to the active shared SKU master.
- Validate positive Carton quantities to 3 decimal places.
- Reject duplicate SKU lines or normalize them deterministically before totals.
- Reject client-supplied prices, tax, actor, tenant, stock, balance, status or reservation identifiers.

B. Authorize actor
- Execute the helper checks above inside this transaction.
- Lock or otherwise serialize relevant canonical/eligibility/grant records where required.
- Recheck eligibility and source identities at commit boundary.

C. Resolve authoritative pricing
- Read current SKU Master DP Rate server-side.
- Never use TP Rate.
- Snapshot DP Rate and SKU identity on each order line.
- Apply VAT only under an active, authoritative tax configuration; otherwise VAT is zero.
- Do not assume DP Rate is VAT-inclusive or exclusive. If treatment is unknown, stop submission rather than infer it.

D. Validate financial capacity
- Calculate from server ledger only.
- Credit-limit Distributor: remaining formal credit cap plus eligible Advance Balance, with Unused Credit Balance capped by remaining formal Credit Limit.
- No-credit-limit Distributor: verified online payment + Advance Balance + Unused Credit Balance, without double counting payments already posted to Advance Balance.
- Pending, failed, reversed or unverified payments are unavailable.
- Use integer paisa for money.
- Reject if requested total exceeds available capacity by even ৳0.01.
- Lock the financial account and payment allocation rows; prevent reuse/concurrent overspending.

E. Validate and reserve Depot stock
- Resolve assigned Depot from canonical Distributor mapping.
- Eligible stock must exclude expired, damaged, blocked or otherwise ineligible batches according to an approved stock policy.
- Per batch available amount is quantity_on_hand minus source reservations minus active Primary reservations.
- Quantities are Cartons with 3 decimal precision.
- Lock batch rows using a protocol coordinated with every writer of the shared Depot stock source.
- If no common lock protocol is verified, do not enable reservation writes.
- Create Primary-owned reservation rows; never overwrite Supply Chain `quantity_reserved`.
- Unapproved demand and approved-undelivered quantities remain Primary reservations. Approval reclassifies the same reservation; it must not reserve a second time.

F. Persist atomically
- Create order header and lines.
- Create Primary stock reservation allocations.
- Create financial capacity/payment allocations.
- Snapshot DP Rate, VAT rule and canonical tenant/scope references.
- Write append-only audit event and idempotency result.
- Commit all or none.

If any stage fails, rollback all order, stock reservation, financial allocation and audit writes. Do not leave partial reservations.

## 5. Concurrency and idempotency

- Use a client-generated idempotency key scoped to authenticated actor and tenant; server enforces uniqueness.
- Repeated identical submission returns the original outcome; same key with a different payload is rejected.
- Lock financial account/payment allocations and stock batches in deterministic order to reduce deadlocks.
- Recompute stock and financial availability after locks are acquired.
- Concurrent submissions must not allocate the same payment or stock quantity twice.
- Retry only serialization/deadlock errors using bounded server-side retry; do not retry business-rule denials.
- Audit both accepted and denied submissions without storing secrets.

## 6. Helper implementation prerequisites

Do not implement a SECURITY DEFINER function until all are verified:
1. Exact live migration state and deployed column/constraint definitions.
2. Canonical Company/Concern source and authorized tenant-resolution rule.
3. Actual `user_scope_assignments` schema, role aliases, cardinality and active-row rules.
4. Whether `supply_chain_role_assignments` is a required role source and its tenant columns.
5. Composite foreign keys/unique constraints and current Distributor/Location mappings.
6. Admin permission source; no blanket Admin assumption.
7. RLS and grants for the exact deployed schema.
8. Shared Depot stock writer inventory and row-lock coordination protocol.
9. Authoritative financial account and payment-ledger schema.
10. VAT configuration source and stock eligibility/FIFO/FEFO policy.

When implemented, SECURITY DEFINER must use a fixed safe `search_path`, schema-qualified object names, least privilege, explicit actor derivation, narrow return data and no dynamic SQL from client input. Revoke PUBLIC execution and grant only to the intended authenticated/server entry path. Never expose service-role credentials to the browser.

## 7. Denial codes (internal)

Suggested stable codes:
- AUTH_REQUIRED
- DISTRIBUTOR_NOT_FOUND / DISTRIBUTOR_INACTIVE
- TENANT_MAPPING_INVALID
- MEMBERSHIP_MISSING
- OPERATIONAL_SCOPE_MISSING / SCOPE_MISMATCH / SCOPE_AMBIGUOUS
- DEPOT_INVALID
- ELIGIBILITY_NOT_READY / ELIGIBILITY_STALE / ELIGIBILITY_SUSPENDED
- SUBMIT_PERMISSION_MISSING / SUBMIT_PERMISSION_EXPIRED
- SKU_INVALID / QUANTITY_INVALID
- PRICE_UNAVAILABLE / TAX_RULE_UNRESOLVED
- FINANCIAL_BALANCE_INSUFFICIENT / PAYMENT_UNAVAILABLE
- STOCK_INSUFFICIENT / STOCK_POLICY_UNRESOLVED / STOCK_LOCK_PROTOCOL_UNVERIFIED
- IDEMPOTENCY_CONFLICT
- INTERNAL_VALIDATION_UNAVAILABLE

Client messages should be safe and concise; detailed evidence remains in restricted audit/report surfaces.

## 8. Activation gates

The helper and submit transaction remain unimplemented until the prerequisites above are verified. Then:
1. Review exact schema against source and live target.
2. Implement in a new, isolated Primary migration/RPC namespace.
3. Run database contract, RLS, cross-tenant, concurrency and rollback tests in staging.
4. Verify no existing Supply Chain records or workflow behavior are changed.
5. Perform a read-only Distributor readiness audit and explicit eligibility approval.
6. Obtain separate user approval before Production migration, permission grants or deployment.

No approval chain is selected here. No new Finance role or Admin bypass is created. No Production action is authorized by this design.
