# Primary Order Submit — Atomic Transaction Implementation Contract

Status: NON-EXECUTABLE implementation contract. This document is not a migration, RPC, Edge Function, permission grant, or approval to change Production.

## 1. Scope

Implement one future authenticated entry point, provisionally named \`primary_submit_order\`, for the standalone Primary Demand / DB Order System. It must not call or mutate Supply Chain Demand workflows. It must not enable stock reservation or financial reservation until their authoritative shared sources and writer coordination gates are closed.

The contract covers:
- authenticated actor and server-resolved tenant/Distributor authorization;
- request canonicalization and actor/tenant/operation-scoped idempotency;
- server-side SKU DP pricing, VAT and amount calculation;
- all-or-nothing Order Header, Lines, Idempotency completion and append-only submit event;
- deterministic locking, retry and failure semantics.

## 2. Proposed request/response contract

Request (client-controlled fields only):
- \`idempotency_key\`: opaque, bounded non-empty string; enforce a documented maximum length.
- \`distributor_id\`: requested business context only; re-resolve and authorize server-side.
- \`lines[]\`: SKU ID and Carton quantity only.
- No client actor, role, company, concern, location, Depot, DP rate, TP rate, VAT, subtotal, total, stock, available balance, payment verification, status, approval or reservation fields.

The server derives actor exclusively from \`auth.uid()\`. It resolves company, concern, canonical Distributor Location, DB Point, operational assignment, tenant membership, active eligibility, Depot and permission from trusted server-side records. Any ambiguous or inactive mapping fails closed.

Success response:
- stable Order ID and Order Number;
- persisted authoritative totals and currency;
- result state and server timestamp.

A retry with the same actor + tenant + operation + key + same canonical fingerprint returns the original completed result without creating another Order. The same identity/key with a different fingerprint returns a stable idempotency conflict. Do not reveal whether another actor or tenant used a key.

## 3. Canonical fingerprint

1. Validate payload shape and bounded line count before database writes.
2. Normalize UUIDs to canonical lowercase UUID text.
3. Normalize Carton quantities to exact three-decimal numeric strings; reject excess precision rather than silently round.
4. Reject duplicate SKU IDs; sort normalized lines by SKU UUID so line ordering alone does not change the semantic request.
5. Include operation version, resolved tenant/Distributor identity and normalized SKU/quantity pairs in the canonical payload.
6. Hash the canonical UTF-8 representation with SHA-256; persist 64 lowercase hexadecimal characters.
7. Never accept a client-supplied fingerprint as authoritative.

The canonicalization algorithm and serialization format must be versioned and covered by golden test vectors before implementation. The persisted \`operation_key\` remains \`primary_order_submit_v1\` for this contract version.

## 4. Idempotency concurrency algorithm

Within the same database transaction as every Order write:

1. Attempt to insert \`primary_order_idempotency\` with actor from \`auth.uid()\`, resolved company/concern, fixed operation key, caller key, server fingerprint and \`processing\` state.
2. Use the exact unique identity: company + concern + actor + operation + idempotency key.
3. If inserted, this transaction owns the request and may continue.
4. If conflict occurs, select the matching idempotency row \`FOR UPDATE\`. PostgreSQL's unique-index conflict handling serializes concurrent insert attempts for that identity; after the competing transaction resolves, read its committed row.
5. Compare fingerprints using the server-computed digest:
   - different digest: return idempotency conflict; no business writes;
   - same digest + completed: return the recorded Order result; no business writes;
   - same digest + processing: do not create a second Order. A committed processing row should not normally exist because claim and completion are one transaction. Treat a visible committed processing row as an integrity incident/recovery case, not permission to steal it.
6. The owning transaction creates the complete Order and sets the idempotency row to completed with the exact result Order ID and completion timestamp.
7. Commit all writes together.

If the owner transaction fails or its connection aborts before commit, PostgreSQL rolls back the processing claim and all business writes. A waiting retry can then become the owner. Never commit a standalone processing claim before the Order transaction.

No \`ON CONFLICT DO UPDATE\` may overwrite a prior fingerprint or result. The immutable guard in V3 must remain active.

## 5. Transaction phases and atomic write set

### Phase A — validate and resolve
- Require authenticated \`auth.uid()\`.
- Resolve and validate Distributor → Location → tenant → DB Point → assigned Depot from canonical shared records.
- Verify active tenant membership and one unambiguous active operational role/scope.
- Verify an explicit \`primary.order.submit\` grant. No inferred Admin/Finance bypass and no new role.
- Resolve all requested SKUs as active and permitted.
- Read DP Rate from SKU Master on the server; never use TP Rate or client price.
- Resolve authoritative VAT rule and treatment. If no applicable authorized rule, VAT is zero. If applicable tax treatment/rate cannot be proven, reject.
- Calculate exact money in integer paisa and Carton quantities at three decimal places. Validate line arithmetic, subtotal, VAT, total and rounding on server.
- Apply bounded input, duplicate SKU, zero/negative quantity and maximum request checks.

### Phase B — claim idempotency
- Run the algorithm in Section 4.
- A completed matching request returns immediately with no new writes.

### Phase C — financial capacity gate (BLOCKED pending authoritative ledger)
The eventual transaction must lock one canonical Distributor/account serialization row and all relevant verified payment-allocation rows in a single globally agreed lock order. It must recalculate:
- credit-limit account: Advance Balance + Unused Credit Balance capped by formal remaining Credit Limit;
- no-credit-limit account: verified online payment + Advance Balance + Unused Credit Balance, excluding any payment already posted to Advance Balance.
Pending/unverified/failed/reversed payments are unavailable. Reject even ৳0.01 above available capacity. Prevent a verified payment from being allocated twice.

**Do not implement or bypass this phase using UI totals or guessed tables.** Authoritative financial ledger/account schema, account guard row, payment verification/posting source and all competing writers remain unverified. No financial reservation table/RPC is approved for execution yet.

### Phase D — Depot stock gate (BLOCKED pending shared-writer coordination)
The eventual transaction must lock every eligible batch row in deterministic ascending UUID order, re-read tenant/Depot/SKU/expiry/hold state, and allocate the full requested quantity or reject the whole Order. Available per batch must account for on-hand, existing source reservations and active Primary remaining reservations. Quantities are Cartons with numeric(18,3).

**Do not create Primary stock reservations yet.** Every shared Depot receipt, adjustment, reservation, release and dispatch writer must participate in the same batch-row lock protocol first. FIFO/FEFO, expiry, damage/quality hold, shortage and partial allocation policy remain unapproved.

### Phase E — authoritative Order writes
Only after all applicable gates have been proven:
1. Insert \`primary_orders\` with server-resolved tenant, Distributor and Location; server-generated unique Order Number; DP/VAT snapshots; calculated subtotal and total; authenticated submitter; submitted state.
2. Insert all \`primary_order_lines\` using server-resolved SKU code/name and DP Rate snapshots and validated Carton quantities.
3. Insert any approved Primary-owned financial/stock reservation rows only when their separate readiness gates are closed. Never write into Supply Chain Demand or overwrite its reservation fields.
4. Insert one \`primary_order_events\` submitted event with actor from \`auth.uid()\`, exact tenant/Distributor and server-generated metadata.
5. Update the idempotency record from processing to completed with the newly created Order ID and timestamp.
6. Return the success response only after commit.

All steps are one transaction. Any exception, constraint violation, insufficient balance/stock, event failure, or idempotency completion failure aborts the complete write set. No partial Order Header, Lines, event, or reservation may survive.

## 6. Lock ordering and deadlock policy

Proposed order, subject to inventory of every live writer:
1. idempotency identity (unique insert / row lock);
2. canonical Distributor/account guard row;
3. financial ledger and verified payment rows in stable primary-key order;
4. Depot batch rows in ascending UUID order;
5. Primary reservation rows in ascending UUID order;
6. Order, Lines, reservations, event and idempotency completion writes.

Every transaction that touches more than one of these resource classes must use the same global order. If a verified shared writer cannot adopt the same order, the related reservation phase remains disabled.

Retry only recognized PostgreSQL serialization failure (\`40001\`) or deadlock (\`40P01\`) with a small bounded retry count, exponential backoff and the same idempotency key. Never retry validation, permission, insufficient-balance, insufficient-stock or fingerprint-conflict errors. A client timeout must be resolved by retrying the same key, not generating a new one.

## 7. Error contract

Stable non-sensitive outcomes:
- unauthenticated / unauthorized / inactive context;
- invalid or ambiguous Distributor mapping;
- invalid SKU or quantity;
- VAT configuration unavailable;
- idempotency payload conflict;
- insufficient financial capacity;
- insufficient eligible Depot stock;
- retryable serialization/deadlock exhausted;
- internal integrity failure.

Do not leak other Distributor existence, tenant IDs, balance, payment or stock details to unauthorized callers. Validation failures before commit leave no rows. Internal errors return a correlation reference and are recorded in a protected server log without exposing secrets.

## 8. Required tests before implementation approval

### Unit / golden tests
- Canonical fingerprint stable for reordered equivalent lines.
- Different quantities, Distributor, tenant or operation produce a different digest.
- Invalid UUID, excess Carton precision, duplicate SKU, oversized request and malformed key reject.
- Paisa arithmetic, VAT inclusive/exclusive treatment and rounding match approved fixtures.

### Disposable PostgreSQL integration tests
- Same actor/tenant/operation/key + same fingerprint in two sessions: exactly one Order and both callers resolve to same Order ID.
- Same identity/key + different fingerprint: one owner; other gets conflict; no second Order.
- Owner abort before commit: no processing row, Order, Lines, event or reservations remain; waiting retry can succeed.
- Inject failure after header, after each line, before event and before idempotency completion: entire write set rolls back.
- Concurrent different keys competing for one account capacity: aggregate reservations never exceed available balance.
- Concurrent different keys competing for same Depot batch: aggregate Primary + source reservations never exceed on-hand.
- Lock order stress test, deadlock/serialization retry tests and timeout/retry same-key tests.
- RLS, function owner, service role, table owner and BYPASSRLS privilege matrix.
- Verify event actor, tenant, Distributor, Location, Order totals and snapshots cannot be client-forged.

### Security acceptance
- RPC derives actor only from \`auth.uid()\`.
- Direct authenticated writes remain revoked.
- SECURITY DEFINER function, if chosen, has pinned safe search_path, least-privilege owner, explicit EXECUTE grants and no unsafe dynamic SQL.
- All referenced shared source tables and columns are verified on the target PostgreSQL schema.
- No function owner or service-role bypass can silently skip required business invariants.

## 9. Blockers — no implementation until resolved

1. Live target migration state and exact PostgreSQL schema/constraints.
2. Canonical Distributor → Location → Company/Concern → DB Point → Depot mapping and tenant membership provisioning.
3. Verified role/scope resolver and explicit Submit grant source.
4. Financial account/ledger/payment authoritative source, posting semantics and every competing writer.
5. Depot stock writer inventory and shared lock adoption.
6. SKU unit conversion, expiry/quality-hold, FIFO/FEFO and allocation rules.
7. Approved VAT rule source, classification, effective dates and DP inclusive/exclusive policy.
8. Order Number allocation/uniqueness policy.
9. Runtime owner/service-role/RLS/trigger privilege threat model.

## 10. Current delivery status

- V3 remains a draft under \`supabase/drafts\`.
- This document is a design contract only.
- No RPC, Edge Function, migration, RLS policy, permission grant, financial reservation or stock reservation was created.
- No SQL was executed, no live Supabase project was queried or changed, and no deployment occurred.
- The current two-session test only probes uniqueness of the idempotency row. It is not an end-to-end Submit RPC concurrency test.
