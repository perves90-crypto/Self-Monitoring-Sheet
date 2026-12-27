# Primary Finance — Revised Logical Schema & Foreign Key Matrix (Revision 2)

Date: 2026-12-27  
Branch: feature/ims-reminder-voice-alert  
Status: design-only / no live schema verification / not executable DDL

## 1. Review outcome

This revision addresses the 12 static findings in PRIMARY-FINANCE-LOGICAL-SCHEMA-STATIC-REFERENTIAL-INTEGRITY-SECURITY-REVIEW.md.

**Status: improved logical design; still NOT READY for executable DDL.** Live Company/Concern/Distributor keys, Finance source ownership, accounting definitions, payment rules, retention and exact permission mappings remain external gates.

The model explicitly includes immutable source artifacts and rows; immutable candidate revisions and Distributor rows; exact candidate-to-mapping identity; payment evidence, append-only status events and atomic allocation rules; reconciliation runs, immutable exceptions and append-only exception events; approval decisions, approval events and a separate request idempotency ledger.

## 2. Global design rules

1. Every tenant-owned relation carries company_id and concern_id.
2. Every tenant-bound parent exposes UNIQUE(company_id, concern_id, id).
3. Relationships involving source/candidate/Distributor bind complete lineage, not only a UUID.
4. Evidence lineage uses ON DELETE RESTRICT (or NO ACTION); no cascading deletion.
5. Every FK has a supporting child-side index beginning with the FK columns in the same order, unless covered by a matching unique index.
6. Money is integer paisa; NULL Credit Limit differs from zero.
7. Finalized source/candidate/reconciliation/review evidence is immutable. Correction means a new batch/revision/run.
8. Cross-row invariants require trusted transaction logic and locking; CHECK constraints alone are insufficient.
9. Exact canonical master FKs are placeholders until live schema confirms compatible composite unique keys.
10. No Finance role, permission, import, account activation, ledger write or Primary Order enablement is implied.

## 3. Revised relation catalogue

### A. source_batches
- PK: id; tenant unique: (company_id, concern_id, id).
- Candidate source identity unique: (company_id, concern_id, source_system, source_report_id), only after source owner confirms stable report IDs.
- Fields: source system/report identity, owner reference, private bucket/object key/object version, filename/media type/byte size, SHA-256, currency, effective date, extract time, declared row count/totals, ingestion actor/service and timestamps.
- Checks: SHA-256 format, positive byte size, nonnegative row count/totals, approved currency.
- Immutable after finalization. Corrected export = new source batch.
- Indexes: tenant/effective date; source hash; confirmed source identity unique.

### B. source_records
- PK: id; tenant unique (company_id, concern_id, id).
- FK (company_id, concern_id, source_batch_id) -> source_batches.
- Unique (company_id, concern_id, source_batch_id, source_row_number).
- Fields: row number, optional source record reference, raw row hash, raw values or private raw-object pointer, creation time.
- Raw row immutable. Parser output is NOT stored as mutable source-row state; it belongs to candidate/parser revision.
- Index: source-batch FK columns + row number.

### C. candidate_batches
- PK: id; tenant unique (company_id, concern_id, id).
- Source-lineage unique: (company_id, concern_id, source_batch_id, id).
- Unique revision: (company_id, concern_id, source_batch_id, revision_number).
- FK tenant + source_batch_id -> source_batches.
- Optional supersedes lineage: (company_id, concern_id, source_batch_id, supersedes_candidate_batch_id) -> candidate batch's matching source-lineage key. NULL for first revision.
- Fields: revision, canonicalization/parser version, payload hash, typed row counts and monetary totals, effective date, currency, creator/time, finalized timestamp.
- Lifecycle: draft mutable only through trusted builder; finalize freezes payload and totals; withdrawal is append-only event, not mutation. Finalized correction creates a new revision.
- Indexes: source FK/revision; tenant/created time; supersedes FK.

### D. distributor_mapping_snapshots
- PK: id.
- Unique: (company_id, concern_id, candidate_batch_id, distributor_id).
- Composite unique target: (company_id, concern_id, candidate_batch_id, distributor_id, id).
- FK tenant + candidate_batch_id -> candidate_batches.
- Fields: canonical Distributor and Location IDs (exact FKs deferred pending live schema), DB Point/Area/Region/Division snapshot IDs, DB code snapshot, canonical mapping payload, mapping hash, source version, captured time.
- Immutable; one mapping snapshot per Distributor per candidate revision.
- Index: candidate FK + Distributor; tenant + Distributor + captured time.

### E. candidate_distributor_rows
- PK: id.
- Unique parent key: (company_id, concern_id, candidate_batch_id, distributor_id, id).
- Unique business row: (company_id, concern_id, candidate_batch_id, distributor_id).
- FK to candidate: (company_id, concern_id, candidate_batch_id).
- Exact mapping FK: (company_id, concern_id, candidate_batch_id, distributor_id, mapping_snapshot_id) -> mapping snapshot (company_id, concern_id, candidate_batch_id, distributor_id, id).
- Canonical Distributor FK deferred until live tenant key verified.
- Optional source row FK binds tenant + source batch lineage; source batch must equal candidate's source batch. Candidate row stores source_record_id plus source_batch_id, with composite FK to source record.
- Fields: DB code/name snapshots, nullable credit limit, advance, unused credit, used credit in paisa, source record ID, created time.
- Checks: monetary domain bounds; NULL limit distinct from zero.
- Indexes: candidate FK, exact mapping FK, canonical Distributor lookup, source record FK. Unique indexes may cover several.

**Creation order avoids circular FK:** create candidate draft → mapping snapshots → candidate Distributor rows → trusted finalize transaction verifies exact one-to-one mapping coverage and totals. Mapping snapshot does not FK back to candidate row.

### F. payment_evidence
- PK: id; tenant unique (company_id, concern_id, id).
- Canonical Distributor FK deferred pending live schema.
- Provider transaction uniqueness: provider + provider-account identity + provider transaction reference; scope and nullable handling depend on provider contract.
- Fields: amount paisa, currency, tokenized/masked provider identity, verification evidence, created time.
- Status projection is not authoritative by itself; current status must match latest append-only event.
- Do not store PIN, OTP, credentials or full payment instrument data.
- Indexes: tenant/Distributor/created time; provider transaction identity; tenant/status.

### G. payment_evidence_events
- PK: id; unique (company_id, concern_id, payment_evidence_id, event_sequence).
- FK tenant + payment_evidence_id -> payment_evidence.
- Fields: sequence, event type, from/to status, actor/service identity, provider event identity, event payload hash, reason, provider occurrence and server recorded times.
- Events authoritative. Projection update + event insert occur in same trusted transaction.
- Provider event ID idempotency unique within provider account.
- Index: FK columns + sequence; tenant/recorded time.
- No update/delete.

### H. payment_allocations
- PK: id; tenant unique.
- FK payment: tenant + payment_evidence_id.
- FK Distributor: tenant + distributor_id; exact canonical target deferred.
- Optional candidate FK: tenant + candidate_batch_id.
- Optional candidate row FK binds tenant + candidate + Distributor + candidate row ID using candidate row unique key.
- Fields: allocated amount, allocation state, whether already included in Advance, request actor/service, request idempotency key, created/released times.
- Unique request key: (company_id, concern_id, requested_by_user_id, idempotency_key); service ingestion uses a separately namespaced service key, not a fake human actor.
- Cross-row invariant: active allocations cannot exceed verified payment amount. Every allocation/release/reversal locks payment row first, then serializes by payment ID.
- Cross-row invariant: amount already included in Advance is not independently spendable.
- Indexes: payment FK + status; tenant/Distributor/status; candidate row FK; unique idempotency scope.
- Reversal is compensating event; never delete allocation history.

### I. reconciliation_runs
- PK: id; tenant unique.
- Exact source lineage FK: (company_id, concern_id, source_batch_id, candidate_batch_id) -> candidate batch unique (company_id, concern_id, source_batch_id, id). This proves candidate derives from the source named by the run.
- Fields: engine name/version/commit, canonicalization version, mapping snapshot set hash, payment/allocation snapshot hash and watermark, accounting definition version, effective date/timezone policy, typed source/candidate row counts and totals, exception count/status, private report bucket/object/version/hash, actor/time.
- Immutable. Rerun creates a new run.
- Indexes: exact candidate lineage FK; tenant/run time; report hash.
- Effective date/currency equality to source/candidate is checked in trusted finalize transaction unless a dedicated immutable lineage key is introduced.

### J. reconciliation_exceptions
- PK: id; tenant unique.
- FK tenant + reconciliation_run_id.
- Unique (company_id, concern_id, reconciliation_run_id, exception_key).
- Optional source row FK must bind same source batch as run; optional candidate row FK must bind same candidate batch/Distributor lineage.
- Fields only immutable detection facts: issue code, severity, expected/actual redacted evidence, detection time.
- No mutable resolution columns.
- Indexes: run FK + severity/code; referenced source/candidate FKs.

### K. reconciliation_exception_events (new)
- PK: id; unique (company_id, concern_id, exception_id, event_sequence).
- FK tenant + exception ID -> reconciliation_exceptions.
- Fields: event sequence/type, actor/service identity, reason, occurred/recorded times, evidence hash.
- Append-only. Resolution event records workflow handling only; a later reconciliation run is required to prove issue is cleared.
- Index: exception FK + sequence; tenant/recorded time.

### L. finance_approval_reviews
- PK: id; tenant unique.
- Exact lineage FK: (company_id, concern_id, source_batch_id, candidate_batch_id, reconciliation_run_id) -> reconciliation run unique (company_id, concern_id, source_batch_id, candidate_batch_id, id).
- Binds review to one exact source + candidate + run.
- Unique terminal decision: (company_id, concern_id, candidate_batch_id, reconciliation_run_id).
- Fields: exact source/candidate/report hashes, effective date, decision, bounded reference/reason, server-derived actor, request fingerprint, decision time.
- Review hash/date fields must match referenced immutable records at insert.
- No update/delete. Invalidation is an event.
- Indexes: exact lineage FK, tenant/decision time, actor/time.

### M. finance_approval_events
- PK: id; unique (company_id, concern_id, review_id, event_sequence).
- FK tenant + review_id -> finance_approval_reviews.
- Fields: sequence, event type, server-derived actor, reason, evidence, occurred/recorded times.
- First event must equal review decision; invalidation requires separate verified authority.
- Append-only. Index: review FK + sequence; tenant/time.

### N. finance_approval_idempotency
- PK: id; unique request key (company_id, concern_id, actor_user_id, idempotency_key).
- FK tenant + review_id -> finance_approval_reviews; nullable only inside uncommitted transaction, never visible as incomplete committed result.
- Fields: fingerprint, result code, created/completed times.
- Multiple request keys per review are not assumed. Default policy is same request key retry only; a second actor or new key competing for same terminal review receives already-decided conflict, not a second approval.
- Same key + same fingerprint returns original committed result; same key + changed fingerprint conflicts.
- Index: unique request key; review FK.

### O. candidate_batch_events (new, recommended)
- PK: id; tenant + candidate batch FK.
- Append-only finalize/withdraw lifecycle evidence. Include only if owner confirms lifecycle events are required; do not mutate finalized candidate.

## 4. Foreign key matrix

All actions: ON DELETE RESTRICT (or NO ACTION), ON UPDATE RESTRICT (or NO ACTION). No cascade. Parent unique keys must exist in actual DDL. Child indexes begin with listed FK columns in exact order.

| # | Child relation | Child FK columns (ordered) | Parent relation | Parent unique key (ordered) | Child supporting index |
|---:|---|---|---|---|---|
| 1 | source_records | company_id, concern_id, source_batch_id | source_batches | company_id, concern_id, id | same columns + source_row_number |
| 2 | candidate_batches | company_id, concern_id, source_batch_id | source_batches | company_id, concern_id, id | same columns + revision_number |
| 3 | candidate_batches | company_id, concern_id, source_batch_id, supersedes_candidate_batch_id | candidate_batches | company_id, concern_id, source_batch_id, id | same columns |
| 4 | distributor_mapping_snapshots | company_id, concern_id, candidate_batch_id | candidate_batches | company_id, concern_id, id | same columns + distributor_id |
| 5 | candidate_distributor_rows | company_id, concern_id, candidate_batch_id | candidate_batches | company_id, concern_id, id | same columns + distributor_id |
| 6 | candidate_distributor_rows | company_id, concern_id, candidate_batch_id, distributor_id, mapping_snapshot_id | distributor_mapping_snapshots | company_id, concern_id, candidate_batch_id, distributor_id, id | same columns |
| 7 | candidate_distributor_rows | company_id, concern_id, source_batch_id, source_record_id | source_records | company_id, concern_id, source_batch_id, id | same columns |
| 8 | payment_evidence_events | company_id, concern_id, payment_evidence_id | payment_evidence | company_id, concern_id, id | same columns + event_sequence |
| 9 | payment_allocations | company_id, concern_id, payment_evidence_id | payment_evidence | company_id, concern_id, id | same columns + allocation_status |
| 10 | payment_allocations | company_id, concern_id, candidate_batch_id | candidate_batches | company_id, concern_id, id | same columns + distributor_id |
| 11 | payment_allocations | company_id, concern_id, candidate_batch_id, distributor_id, candidate_distributor_row_id | candidate_distributor_rows | company_id, concern_id, candidate_batch_id, distributor_id, id | same columns |
| 12 | reconciliation_runs | company_id, concern_id, source_batch_id, candidate_batch_id | candidate_batches | company_id, concern_id, source_batch_id, id | same columns + run_at |
| 13 | reconciliation_exceptions | company_id, concern_id, reconciliation_run_id | reconciliation_runs | company_id, concern_id, id | same columns + severity + issue_code |
| 14 | reconciliation_exception_events | company_id, concern_id, exception_id | reconciliation_exceptions | company_id, concern_id, id | same columns + event_sequence |
| 15 | finance_approval_reviews | company_id, concern_id, source_batch_id, candidate_batch_id, reconciliation_run_id | reconciliation_runs | company_id, concern_id, source_batch_id, candidate_batch_id, id | same columns |
| 16 | finance_approval_events | company_id, concern_id, review_id | finance_approval_reviews | company_id, concern_id, id | same columns + event_sequence |
| 17 | finance_approval_idempotency | company_id, concern_id, review_id | finance_approval_reviews | company_id, concern_id, id | same columns |
| 18 | candidate_batch_events | company_id, concern_id, candidate_batch_id | candidate_batches | company_id, concern_id, id | same columns + event_sequence |

Canonical master FKs to Company/Concern/Distributor/Location/org_units are deliberately deferred until live schema confirms exact parent unique keys.

## 5. Unique and idempotency matrix

| Relation | Unique identity | Purpose / caveat |
|---|---|---|
| source_batches | tenant + source_system + source_report_id | Only if source owner confirms stable ID; content hash separately detects duplicate bytes |
| source_records | tenant + source_batch_id + source_row_number | One immutable original row |
| candidate_batches | tenant + source_batch_id + revision_number | Revision sequence |
| mapping snapshots | tenant + candidate_batch_id + distributor_id | One snapshot per Distributor/revision |
| candidate Distributor rows | tenant + candidate_batch_id + distributor_id | One opening row |
| payment evidence | provider + provider account + provider transaction reference | Duplicate provider transaction prevention |
| payment events | tenant + payment ID + event sequence | Ordered immutable history |
| provider webhook events | provider + provider account + provider event ID | Duplicate webhook idempotency |
| payment allocations | tenant + request actor/service namespace + request key | API request idempotency |
| reconciliation exceptions | tenant + run ID + exception key | No duplicate issue in one run |
| exception events | tenant + exception ID + sequence | Ordered immutable history |
| finance reviews | tenant + candidate ID + reconciliation run ID | One terminal decision |
| finance events | tenant + review ID + sequence | Ordered immutable history |
| approval idempotency | tenant + actor user ID + request key | Same key/fingerprint retry behavior |

## 6. Event transition contracts

### Payment evidence (proposed; exact graph requires Finance/provider approval)
- Pending → Verified, Failed, Reversed, Disputed.
- Verified → Reversed, Disputed.
- Failed → no direct Verified transition; new verified provider event/reconciliation required.
- Reversed → terminal.
- Disputed → Verified or Reversed only with authoritative resolution evidence.
- Duplicate provider event ID is a no-op returning prior result; same ID with different payload hash is a security conflict.
- Status projection + event append + payment allocation eligibility update are atomic.

### Candidate
- Draft → Finalized or Abandoned.
- Finalized → no content mutation; Withdrawn via append-only event only.
- Withdrawn does not erase historical candidate or approvals; correction is a new revision.

### Reconciliation exception
- Detected → Acknowledged → Investigating → ResolutionSubmitted / ClosedByOwner.
- Events record operational handling only. A new reconciliation run proves whether the data exception has disappeared.
- No event changes old run exception count or report hash.

### Finance approval
- Approved or Rejected exactly once for exact candidate/run identity.
- Invalidation is a separate append-only event under separately verified permission; it does not erase the decision.
- Import eligibility is separate and revalidates current hashes, authority and no invalidation.

## 7. Static review disposition

- F-01 resolved in logical design by exact candidate + Distributor + snapshot composite FK.
- F-02 resolved by candidate source-lineage unique key and reconciliation composite FK.
- F-03 resolved by tenant columns on every event and composite review FK.
- F-04 resolved by separate terminal review identity and request idempotency ledger.
- F-05 resolved by immutable exception facts plus exception events.
- F-06 resolved conceptually by authoritative event history + transactional status projection.
- F-07 resolved conceptually by explicit request actor/service namespace and atomic payment-row lock.
- F-08 resolved by separating raw source rows from parser/candidate output.
- F-09 resolved by draft/finalize boundary and append-only lifecycle events.
- F-10 resolved by FK matrix and RESTRICT/NO ACTION policy.
- F-11 OPEN pending Finance source maximums, decimal conversion and overflow policy.
- F-12 OPEN pending storage provider object versioning, retention and legal hold.
- Canonical shared-master FKs remain OPEN pending live schema verification.

## 8. Unresolved decisions

1. Finance source owner, report key, authoritative file format and source system.
2. Credit Limit NULL/zero semantics and Used Credit meaning, including NULL-limit case.
3. Payment provider/account identity, legal status graph, split allocation policy and reversals.
4. Finance decimal precision, maximum amount/row count, rounding/rejection and aggregate bounds.
5. Storage bucket, object generation/version, immutability, retention, legal hold and access model.
6. Canonical Company/Concern/Distributor/Location/org-unit composite unique keys and tenant memberships.
7. Existing Admin/Finance approval permission mapping; no new role assumed.
8. Candidate/event retention and audit evidence retention.
9. Exact idempotency scope for trusted ingestion service actors.
10. Whether candidate batch lifecycle event relation is required.

## 9. Next gate

Before executable DDL: obtain read-only live schema and migration evidence for canonical master keys; identify authoritative Finance source and accounting policy; approve payment allocation semantics; finalize object storage/versioning/retention; resolve amount/row bounds and exact decimal conversion; create disposable PostgreSQL DDL only after these decisions; run FK, RLS, immutability, idempotency and two-session concurrency tests.

## 10. Non-actions

No executable SQL, migration, trigger, RPC, RLS policy, grant or production code was created. No live Supabase/PostgreSQL connection or data query occurred. No Finance file, payment, Distributor balance, approval, import, ledger or account activation changed. No tests ran and no deployment occurred.
