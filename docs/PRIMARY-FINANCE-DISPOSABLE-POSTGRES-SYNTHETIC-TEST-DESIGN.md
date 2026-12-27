# Primary Finance — Disposable PostgreSQL Synthetic Test Design

Date: 2026-12-27
Status: test design only; no PostgreSQL instance provisioned; no SQL executed.

## 1. Purpose and safety boundary

This plan defines isolated, synthetic PostgreSQL tests for the revised Primary Finance logical schema and its foreign-key matrix. It is not a migration and must never be pointed at Production or the connected Supabase project.

Allowed future environment: disposable local PostgreSQL container/database with no network route or credentials to Supabase, synthetic tenant names and UUIDs, synthetic Distributor identities, synthetic payments and amounts. Destroy the database after evidence export.

Explicitly out of scope: Production data, live Supabase, migrations against shared environments, real customer/Distributor/payment data, account activation, imports, grants, RLS enablement, Primary Order activation.

## 2. Preconditions before any test execution

1. Convert the logical blueprint into a test-only schema fixture reviewed independently; do not copy it into Supabase migrations.
2. Pin PostgreSQL major/minor version and record server_version, extensions, collation and timezone.
3. Confirm all proposed composite UNIQUE keys exist before adding referencing FKs.
4. Confirm each FK uses exact column order and ON DELETE RESTRICT or NO ACTION; no cascade.
5. Create all fixture rows with deterministic synthetic UUIDs and clearly fake identifiers.
6. Run tests inside one disposable database per suite; reset by dropping the database, not by truncating evidence tables.
7. Capture test SQL, schema hash, PostgreSQL version, command, exit code, SQLSTATE and result summary.
8. No service-role keys, Supabase credentials, production connection strings or real payment identifiers may be present.

## 3. Synthetic tenant and fixture catalogue

| Fixture | Synthetic identity | Purpose |
|---|---|---|
| Tenant A | company A / concern A | valid tenant |
| Tenant B | company B / concern B | cross-tenant denial |
| Distributor A1 | DB-A-001 | Tenant A Distributor |
| Distributor A2 | DB-A-002 | second Distributor in Tenant A |
| Distributor B1 | DB-B-001 | Tenant B Distributor |
| Source A1 | SRC-A-001 | immutable source batch |
| Candidate A1-R1 | revision 1 of Source A1 | first candidate |
| Candidate A1-R2 | revision 2 of Source A1 | correction lineage |
| Mapping A1 | Candidate A1-R1 + Distributor A1 | exact mapping snapshot |
| Payment A1 | PAY-A-001 | verified synthetic payment |
| Reconciliation A1 | RUN-A-001 | exact source/candidate run |
| Approval A1 | REVIEW-A-001 | one terminal review |

All monetary values in tests are synthetic integer paisa. The final schema must define Finance-approved maximum amount, aggregate overflow behavior, row-count maximum and currency domain before executable DDL. Tests must include values at configured maximum and one unit above; this plan intentionally does not invent those limits.

## 4. Test execution layers

### Layer A — DDL and catalog validation
- Build schema in disposable PostgreSQL only.
- Verify every FK's convalidated state and exact referenced unique key.
- Verify every FK has a child-side index whose leading columns match the FK order.
- Verify no evidence FK uses ON DELETE CASCADE.
- Verify tenant, source-lineage, candidate-revision and approval-decision uniqueness.
- Record pg_constraint, pg_indexes, pg_trigger and relevant routine definitions.

### Layer B — Referential integrity and tenant isolation
For each negative case, use a savepoint and assert the expected constraint violation; rollback to savepoint before continuing. Expected SQLSTATE for FK violation: 23503; unique violation: 23505; check violation: 23514. If a policy requires a trusted routine rather than a declarative constraint, assert the documented application error and prove no rows were committed.

| ID | Scenario | Expected result |
|---|---|---|
| FK-01 | Source record references missing source batch | Reject, 23503 |
| FK-02 | Candidate batch references Source A but claims Tenant B | Reject, 23503 |
| FK-03 | Candidate revision supersedes a candidate from another source | Reject, 23503 |
| FK-04 | Mapping snapshot references a candidate in another tenant | Reject, 23503 |
| FK-05 | Candidate row points to Mapping A1 but uses Distributor A2 | Reject, 23503 |
| FK-06 | Candidate row points to mapping from Candidate R2 while row belongs to R1 | Reject, 23503 |
| FK-07 | Candidate row source_record_id belongs to a different source batch | Reject, 23503 |
| FK-08 | Payment event references payment in another tenant | Reject, 23503 |
| FK-09 | Payment allocation references a payment in another tenant | Reject, 23503 |
| FK-10 | Allocation references candidate row for another Distributor | Reject, 23503 |
| FK-11 | Reconciliation run pairs Source A1 with candidate derived from another source | Reject, 23503 |
| FK-12 | Exception references a run in another tenant | Reject, 23503 |
| FK-13 | Exception event references another tenant's exception | Reject, 23503 |
| FK-14 | Approval review references a run with mismatched source/candidate lineage | Reject, 23503 |
| FK-15 | Approval event references review in another tenant | Reject, 23503 |
| FK-16 | Idempotency result references review in another tenant | Reject, 23503 |
| FK-17 | Candidate lifecycle event references missing candidate | Reject, 23503 |
| FK-18 | Delete source batch with dependent immutable evidence | Reject, 23503 / restricted delete |
| FK-19 | Delete payment with event/allocation history | Reject, 23503 / restricted delete |
| FK-20 | Delete approved review with approval events | Reject, 23503 / restricted delete |

### Layer C — Unique identity and idempotency
- Duplicate tenant source identity (when source owner confirms it is stable): reject, 23505.
- Duplicate candidate revision number for same source: reject, 23505.
- Second mapping snapshot for same candidate + Distributor: reject, 23505.
- Duplicate candidate row for same candidate + Distributor: reject, 23505.
- Duplicate payment provider transaction identity in same provider-account scope: reject, 23505.
- Duplicate payment event sequence: reject, 23505.
- Duplicate provider webhook event identity: return original event result; no second state transition.
- Duplicate allocation request key by same actor with same fingerprint: return original result; no second allocation.
- Same allocation request key with changed fingerprint: conflict; no write.
- Duplicate terminal approval decision for same candidate + reconciliation run: reject or return existing decision according to the finalized API contract; never create a second review.
- Different request key attempting a competing terminal decision: conflict; no second review.

### Layer D — Immutability and lifecycle
- Update/delete finalized source batch or source row: reject.
- Update/delete finalized candidate payload, row, mapping snapshot or totals: reject.
- Candidate draft can be changed only by trusted builder; finalize is one-way.
- Withdrawal adds a candidate lifecycle event; it does not rewrite finalized evidence.
- Reconciliation run and exception detection facts are immutable.
- Exception acknowledgement/resolution adds event rows; it does not alter detection facts.
- Payment status changes append event and update projection atomically.
- Direct event update/delete is denied.
- Approval review/event is immutable; correction/invalidation is a separately auditable event or new review lifecycle, per approved policy.

### Layer E — Payment allocation invariants
Run each test in a transaction and verify balances before and after:
1. Allocate amount not exceeding verified payment: success.
2. Allocate one paisa above remaining verified payment: reject.
3. Two concurrent allocations whose combined amount exceeds payment: exactly one may commit; total active allocation never exceeds payment.
4. Pending, failed, reversed or unverified payment allocation: reject.
5. Reversal releases/reverses allocation through compensating event; historical allocation remains.
6. Payment already included in Advance Balance cannot also be counted as separate spendable payment.
7. Payment status event and projection either both commit or both rollback.
8. Duplicate webhook delivery is idempotent.
9. Lock order is payment row first, then allocation rows; deadlock test records retry behavior.
10. Reconciliation binds immutable payment/allocation watermark; later payment changes do not mutate a prior run.

### Layer F — Reconciliation and approval invariants
- Run cannot be created unless candidate's source lineage exactly matches.
- Candidate finalization verifies exactly one mapping snapshot per eligible Distributor row, with no orphan mapping snapshot.
- Source/candidate counts and totals match the immutable parser/canonicalization output for the pinned engine version.
- Approval references the exact reconciliation run and exact hashes/effective date.
- Any exception blocks approval under the current fail-closed contract.
- Approval request actor comes from authenticated server context, not client-supplied actor ID.
- Approval transaction locks the candidate/run decision identity; concurrent approvals yield one terminal review only.
- Replayed same idempotency key + same fingerprint returns same review; changed fingerprint conflicts.
- Approval event and review persist atomically; injected failure leaves neither.
- No test grants a Finance role or enables account/import permissions.

## 5. Concurrency test harness

Use two independent PostgreSQL sessions (A and B), explicit barriers, and deterministic timing; do not rely on sleeps alone.

Required races:
- C-01 two allocations competing for the final available paisa.
- C-02 two webhook events with identical provider event ID.
- C-03 two approval requests for same candidate/run with different request IDs.
- C-04 finalize candidate while another session attempts row mutation.
- C-05 payment reversal while allocation is being posted.
- C-06 two reconciliation attempts for same immutable candidate (both may create distinct run IDs only if policy permits; never overwrite prior run).

Record transaction start, lock wait, commit/rollback, SQLSTATE and final invariant query. Repeat each race at least 20 times in the disposable suite; repetition count is a test target, not a claim of execution.

## 6. Test result format

Every test record must include:
- Test ID and requirement reference.
- PostgreSQL version and fixture/schema hash.
- Setup SQL hash and test SQL hash.
- Session/transaction identifiers.
- Expected and actual result.
- SQLSTATE or routine error code.
- Row counts before and after.
- Invariant query output.
- Pass/fail/not-run status.
- Reviewer and execution timestamp.

No summary may say passed unless the test actually ran and evidence was retained.

## 7. Exit criteria before executable migration design

All must be true:
1. F-01 through F-12 static findings resolved in the schema and independently reviewed.
2. Live canonical Company/Concern/Distributor/Location keys and active migration state verified separately, read-only.
3. Finance confirms authoritative source, accounting definitions, payment lifecycle and no-double-count rules.
4. Monetary and row-count bounds, currency and rounding rules approved.
5. Storage retention/legal-hold policy approved.
6. Disposable PostgreSQL suite runs with all expected constraints and race invariants demonstrated.
7. Security review confirms tenant isolation, least privilege, immutable evidence and safe error behavior.
8. Separate explicit approval is obtained before any Supabase migration or Production change.

## 8. Current execution status

- Test design authored: yes.
- Disposable PostgreSQL instance created: no.
- Schema fixture executed: no.
- SQL tests executed: no.
- Concurrency tests executed: no.
- Live Supabase queried: no.
- Migration applied: no.
- Production data changed: no.
- Finance approval/import/account activation: no.
- Deployment: no.

**Current gate: DESIGN COMPLETE; EXECUTION NOT STARTED; NOT READY FOR MIGRATION.**
