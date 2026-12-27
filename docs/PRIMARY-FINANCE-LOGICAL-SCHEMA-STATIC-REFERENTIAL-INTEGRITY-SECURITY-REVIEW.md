# Primary Finance Logical Schema — Static Referential Integrity & Security Review

Date: 2026-12-27  
Branch: `feature/ims-reminder-voice-alert`  
Review target: logical schema blueprint and related approval draft  
Status: static source review only / no live database verification / no executable SQL

## 1. Executive result

**Status: CHANGES REQUIRED BEFORE DDL.**

The logical model is a useful entity inventory, but it is not yet safe to translate directly into executable migrations. This review found design-level gaps involving composite tenant identity, candidate-to-mapping linkage, source/candidate lineage, approval-event tenant binding, idempotency cardinality, immutable exception/payment history, and incomplete index/constraint contracts.

These are static findings from repository files only. No PostgreSQL parser, disposable database, live Supabase schema, RLS, or concurrency tests were run.

## 2. Findings

### F-01 — Candidate row ↔ mapping snapshot identity can be mismatched
**Severity: Critical**

The blueprint describes a candidate row with `candidate_batch_id`, `distributor_id`, and `mapping_snapshot_id`. It describes the mapping snapshot with its own `candidate_batch_id` and `distributor_id`, but the proposed FK only says “composite FK to candidate batch and mapping snapshot under same tenant.”

A tenant-only FK to mapping snapshot does not prove that the referenced snapshot belongs to the same candidate revision and same Distributor. A row could point at another Distributor's mapping snapshot inside the same tenant.

**Required correction**
- Give mapping snapshots a unique key `(company_id, concern_id, candidate_batch_id, distributor_id, id)` or an equivalent unique key.
- Add a composite FK from candidate row `(company_id, concern_id, candidate_batch_id, distributor_id, mapping_snapshot_id)` to that exact key.
- Add a unique candidate-row key for any downstream FK.
- Decide whether every candidate row requires exactly one snapshot. If yes, make the FK non-null and enforce creation in one trusted transaction; avoid a circular FK.

### F-02 — Candidate revision → source lineage is not fully enforceable as described
**Severity: Critical**

A reconciliation run references both a source batch and candidate batch. Two independent tenant-scoped FKs do not prove the candidate batch was derived from the exact source batch named on the run.

**Required correction**
- Candidate batch exposes unique `(company_id, concern_id, source_batch_id, id)`.
- Reconciliation run uses composite FK `(company_id, concern_id, source_batch_id, candidate_batch_id)` to the candidate's matching source lineage key.
- Approval review should reference the exact reconciliation run and candidate revision through one composite lineage FK, not merely three unrelated FKs.
- Ensure effective date and currency are bound by trusted transaction logic or a persisted unique lineage key; CHECK constraints cannot compare arbitrary parent rows.

### F-03 — Approval event does not enforce tenant identity in the earlier SQL draft
**Severity: High**

The existing approval audit draft's event table references review by `review_id` alone. The newer blueprint requires tenant columns on every tenant-owned child. A bare UUID FK does not independently bind the event tenant to the review tenant.

**Required correction**
- Add `company_id` and `concern_id` to approval events.
- Parent review exposes unique `(company_id, concern_id, id)`.
- Event FK uses `(company_id, concern_id, review_id)`.
- Apply the same tenant-composite pattern to payment events, reconciliation exceptions, and idempotency records.

### F-04 — Approval review uniqueness and idempotency model conflict
**Severity: High**

The earlier approval draft uses a unique key over hashes and candidate ID; the newer blueprint proposes one decision per `(candidate_batch_id, reconciliation_run_id)`. These are not the same contract. The idempotency model is described as one result per review, but the relationship map says one review to one idempotency result while the table permits multiple request keys unless separately constrained.

**Required correction**
- Choose one immutable decision identity: tenant + candidate revision + reconciliation run.
- Enforce one terminal review for that identity with a unique constraint.
- Keep request idempotency as a separate request ledger: one key maps to one fingerprint and one committed result. Do not imply exactly one idempotency row per review unless that is the actual policy.
- Same key + same fingerprint returns the original result; same key + changed fingerprint conflicts.
- Distinguish idempotent retry from a second actor submitting a competing decision.

### F-05 — Exception resolution fields contradict append-only exception evidence
**Severity: High**

The blueprint says exception evidence is immutable and resolution creates a separate event or a new run, but the proposed exception row includes mutable-looking `resolution_status`, `resolved_by`, and `resolved_at`.

**Required correction**
- Keep `reconciliation_exceptions` immutable with detection facts only.
- Add a separate append-only `reconciliation_exception_events` relation for acknowledged, investigated, resolved, reopened or superseded actions.
- A later reconciliation run determines whether the underlying issue is actually cleared. An event cannot rewrite a prior run's exception result.

### F-06 — Payment status projection and payment event history are underspecified
**Severity: High**

The model contains a mutable `payment_status` on payment evidence plus append-only events, but does not specify which is authoritative or how status is changed atomically. A status field can drift from event history.

**Required correction**
- Treat payment events as the authoritative transition history.
- Current status is a transactionally maintained projection, updated only by a trusted transition routine that appends the event in the same transaction.
- Define legal transition graph, provider idempotency key, event ordering, duplicate webhook behavior and reversal semantics before DDL.
- A reconciliation snapshot must bind a stable payment/event watermark or immutable allocation snapshot, not only a manually supplied hash.

### F-07 — Payment allocation uniqueness and actor scope are incomplete
**Severity: High**

The blueprint lists `idempotency_key` and `created_by`, but its unique index is described as scoped by tenant/actor and the draft field catalogue does not explicitly define `actor_user_id`. It is unclear whether idempotency is per actor, provider, request or allocation.

**Required correction**
- Define explicit `requested_by_user_id` (nullable only for trusted system ingestion) and request key.
- Choose uniqueness scope and preserve it consistently in fields, unique constraint and API contract.
- Add composite tenant FKs to payment, Distributor, candidate and candidate row.
- Add a unique candidate-row key and composite FK to ensure candidate row belongs to the same Distributor and tenant.
- Lock the payment evidence row before summing active allocations; serialize all allocation/release/reversal writers.

### F-08 — Source record and parsed candidate lineage need separate immutable versions
**Severity: Medium**

The source row stores `raw_values`, `parsed_status`, and `parse_errors` together. Parser changes can alter interpretation without changing original source bytes.

**Required correction**
- Preserve source row identity and raw bytes/hash as immutable.
- Store parser/canonicalization output in a separate parse or candidate revision record with parser version and error evidence.
- Do not update parsed fields in the immutable source record.

### F-09 — Candidate lifecycle and immutable revision rules conflict
**Severity: Medium**

The blueprint labels candidate revisions immutable but also proposes draft/finalized/withdrawn status. It does not define which metadata can change after creation or whether withdrawn is a mutable update.

**Required correction**
- Define draft mutability boundary and a one-way finalize transition.
- Finalization freezes payload, totals, row count, mapping and payment snapshot references.
- Withdrawal is an append-only lifecycle event, not mutation of finalized candidate data.
- A correction after finalization creates a new revision.

### F-10 — Required foreign-key indexes and delete semantics are incomplete
**Severity: Medium**

The blueprint lists several query indexes but does not systematically cover every referencing FK. PostgreSQL does not automatically index referencing columns. Delete/update semantics are not specified consistently.

**Required correction**
- Inventory every FK and ensure a supporting index begins with the referencing columns in FK order.
- Use RESTRICT/NO ACTION for evidence lineage; avoid cascading deletion of source, candidate, payment, reconciliation or approval evidence.
- Define retention/archive separately; do not use cascading deletes as cleanup.
- Keep unique constraints aligned with exact composite FK column order.

### F-11 — Money and row-count bounds need explicit domain constraints
**Severity: Medium**

Integer paisa is appropriate, but BIGINT alone does not define allowed maximums, overflow behavior, aggregate overflow safety or conversion bounds. Several totals are JSONB, reducing database-level validation.

**Required correction**
- Define maximum permitted amount and row count based on Finance source limits.
- Validate conversion from source decimal to paisa with exact rounding/rejection rules.
- Define overflow-safe aggregation and currency policy.
- Prefer typed total columns or a versioned, validated totals structure over unconstrained JSONB for authoritative figures.

### F-12 — Storage object references need lifecycle and tenant controls
**Severity: Medium**

An opaque object key and hash are specified, but key uniqueness, object version, storage bucket identity, retention, legal hold, deletion protection and authorization checks are not.

**Required correction**
- Bind bucket identifier + object key + immutable object version/generation + byte hash.
- Private bucket only; no public URLs or persisted signed URLs.
- Object upload finalization must verify byte size/hash server-side before source batch finalization.
- Tenant authorization must be checked before issuing short-lived download access.
- Define retention and legal hold before implementation.

## 3. Proposed corrected relationship contracts

The following are logical contracts, not SQL statements:

1. Tenant parent: unique `(company_id, concern_id, id)`.
2. Candidate batch lineage: unique `(company_id, concern_id, source_batch_id, id)`.
3. Mapping snapshot: unique `(company_id, concern_id, candidate_batch_id, distributor_id, id)`.
4. Candidate row → mapping snapshot: FK across tenant + candidate + Distributor + mapping snapshot ID.
5. Candidate row → candidate batch: FK across tenant + candidate ID; candidate row unique `(company_id, concern_id, candidate_batch_id, distributor_id, id)`.
6. Reconciliation run → candidate/source: FK binds tenant + source batch + candidate batch lineage.
7. Exception → run and referenced source/candidate rows: all tenant-bound and lineage-bound.
8. Approval review → reconciliation: one composite FK binds tenant + source + candidate + reconciliation run.
9. Approval event → review: FK `(company_id, concern_id, review_id)`.
10. Idempotency → review: FK binds tenant + review; unique request key scope explicitly selected.
11. Payment allocation → payment + Distributor + optional candidate row: all same tenant and same Distributor.
12. All evidence FKs use RESTRICT/NO ACTION; no cascade delete.

## 4. Circular dependency and creation order

The candidate row and mapping snapshot must not require each other to exist before either can be inserted.

Preferred pattern:
1. Create candidate batch in draft state.
2. Create immutable mapping snapshots for the candidate's intended Distributor set.
3. Create candidate Distributor rows referencing the exact snapshot via composite FK.
4. Finalize the candidate in one trusted transaction after verifying one-to-one coverage and totals.
5. Reconciliation runs reference only finalized candidates.

This avoids a circular FK. If exact one-to-one completeness is needed at commit, enforce it in the finalization transaction; do not add mutually dependent immediate foreign keys.

## 5. Missing logical relation to add

Add `reconciliation_exception_events` as a separate append-only relation:
- PK `id`
- tenant pair + `reconciliation_exception_id`
- `event_sequence`, `event_type`, actor/service identity, reason, occurred/recorded timestamps
- FK to exception using tenant composite identity
- unique `(exception_id, event_sequence)`
- no update/delete; a later run is still required to prove resolution.

Consider a separate `candidate_batch_events` relation for finalize/withdraw transitions and a source-ingestion event relation if operational audit requires them. Do not introduce them without confirming required lifecycle and event retention.

## 6. Required next implementation artefacts

Before any DDL:
1. Revised logical blueprint incorporating F-01 through F-12.
2. Full FK matrix with parent key, child columns, uniqueness, delete action and supporting index.
3. Unique/idempotency key matrix for each API and provider.
4. State-transition tables for payment, candidate, approval and exception events.
5. Canonical serialization/hash test vectors.
6. Disposable PostgreSQL DDL and test suite, after schema decisions.
7. Independent RLS/SECURITY DEFINER review.

## 7. Readiness decision

**NOT READY FOR EXECUTABLE DDL.** Resolve all Critical and High findings, then re-review Medium findings. Exact live tenant keys, source systems and permission mapping remain separate external gates.

## 8. Non-actions

- No SQL migration or executable DDL created.
- No live Supabase/PostgreSQL schema or data inspected.
- No table, index, FK, trigger, RPC, RLS policy or grant changed.
- No Finance source, payment, Distributor balance, approval or import changed.
- No tests executed and no deployment occurred.
