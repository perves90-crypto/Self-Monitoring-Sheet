# Primary Finance — Logical Database Schema Blueprint

Date: 2026-12-27  
Branch: `feature/ims-reminder-voice-alert`  
Status: logical schema blueprint only / NOT executable / no migration / no live schema verified

## 1. Purpose and boundaries

This blueprint translates the canonical source/candidate/reconciliation audit into a proposed Primary-owned relational model. It is a design contract for review, not a claim that these tables exist in the deployed Supabase database.

It covers:
- authoritative source package provenance and source rows;
- immutable normalized candidate revisions and Distributor rows;
- tenant/Distributor mapping snapshots;
- payment evidence, lifecycle events and allocations;
- reproducible reconciliation runs and exceptions;
- Finance approval review, append-only events and idempotency.

It does NOT implement financial import, account activation, ledger posting, collections, credit limit changes, Primary Order submission, stock reservation, or any Supply Chain/Demand workflow.

## 2. Global data conventions

- Logical schema namespace: `primary_finance` (proposed only). Exact deployment schema choice must be reviewed with existing Supabase conventions.
- UUID primary keys generated server-side.
- Every tenant-owned record carries `company_id` and `concern_id`; composite tenant foreign keys must bind both values to canonical tenant identity.
- Distributor identity is canonical `distributor_id` plus Company/Concern composite identity. DB Code is a historical display snapshot, never a join key.
- Currency currently BDT only. Monetary storage: integer paisa BIGINT with nonnegative checks where policy requires. If numeric is selected instead, enforce fixed precision and exact conversion; never floating point.
- Hashes are lowercase SHA-256 hex (64 chars) plus explicit algorithm/canonicalization version. Hash is evidence only when recomputed from trusted immutable bytes/payload.
- Store timestamps as `timestamptz`; effective business dates as `date`. Timezone policy must be explicitly versioned.
- Raw source objects live in a private, access-controlled storage location. Database stores opaque object key, byte size and hash; never public URL or signed URL in audit rows.
- Creator/actor references use auth user IDs only where a real authenticated action occurred. Ingestion service identity must be separately modelled and not spoof a human actor.
- Source, candidate, reconciliation, review and event evidence is append-only. Corrections create new revisions/events.
- All tables default to deny direct client writes. Server RPC ownership, RLS, grants and SECURITY DEFINER posture require a separate security review.

## 3. Proposed entity catalogue

Names below are proposed logical relation names. Column types are indicative; exact FK targets and names must be adjusted only after live canonical schema verification.

### 3.1 `source_batches` — one immutable Finance source package

**Primary key:** `id`.

Fields:
- `id uuid`
- `company_id uuid`, `concern_id uuid` — tenant pair
- `source_system text`, `source_report_name text`, `source_report_id text`
- `source_owner_reference text`
- `source_object_key text` — private storage object key
- `source_filename text`, `source_media_type text`, `source_byte_size bigint`
- `source_sha256 char(64)`
- `currency_code char(3)` — currently BDT
- `effective_date date`, `extracted_at timestamptz`
- `declared_row_count bigint`, optional declared totals in paisa
- `ingestion_status text` — proposed finite lifecycle
- `ingested_by uuid` (auth actor where applicable), `ingested_at timestamptz`
- `metadata jsonb` — bounded non-sensitive provenance only

Constraints:
- FK to canonical tenant pair, once verified.
- Unique source identity within source system/tenant (exact key policy requires source-owner confirmation).
- Positive byte size; nonnegative row count/totals; SHA-256 format; currency allow-list.
- No update/delete after finalization; correction is a new source batch.

Indexes:
- `(company_id, concern_id, effective_date DESC)`
- unique source-system/report identity where source owner confirms it is stable.
- `(source_sha256)` for duplicate-file detection (not sole identity).

### 3.2 `source_records` — one original row within a source batch

**Primary key:** `id`; **unique:** `(source_batch_id, source_row_number)`.

Fields:
- `id uuid`, `company_id uuid`, `concern_id uuid`
- `source_batch_id uuid`
- `source_row_number bigint`, `source_record_reference text` nullable
- `raw_row_sha256 char(64)`
- `raw_values jsonb` or private object pointer if raw fields are sensitive
- `parsed_status text`, `parse_errors jsonb`
- `created_at timestamptz`

Constraints:
- Composite FK to source batch including tenant pair.
- Row number positive; raw hash valid.
- No silent overwrite of parsed values; parser/canonicalization change creates a new parse/candidate revision.

Indexes:
- `(source_batch_id, source_row_number)` unique.
- `(company_id, concern_id, source_batch_id)`.

### 3.3 `candidate_batches` — one immutable normalized revision

**Primary key:** `id`; **unique revision:** `(source_batch_id, revision_number)`.

Fields:
- `id uuid`, tenant pair, `source_batch_id uuid`
- `revision_number integer`, `supersedes_candidate_batch_id uuid` nullable
- `canonicalization_version text`, `payload_sha256 char(64)`
- `row_count bigint`, `advance_total_paisa bigint`, `unused_credit_total_paisa bigint`, `used_credit_total_paisa bigint`
- `effective_date date`, `currency_code char(3)`
- `candidate_status text` — draft/finalized/withdrawn as separately approved lifecycle
- `created_by uuid`, `created_at timestamptz`, `finalized_at timestamptz`

Constraints:
- Composite FK to source batch with same tenant.
- Unique revision per source batch.
- Supersedes FK must remain within same source lineage and tenant (enforce by composite FK/trigger or trusted transaction).
- No update after finalized; any edit produces a new revision.

Indexes:
- `(company_id, concern_id, created_at DESC)`
- `(source_batch_id, revision_number DESC)` unique.

### 3.4 `candidate_distributor_rows` — one Distributor per candidate revision

**Primary key:** `id`; **unique:** `(candidate_batch_id, distributor_id)` (tenant included in FK identity).

Fields:
- `id uuid`, tenant pair, `candidate_batch_id uuid`, `distributor_id uuid`
- `db_code_snapshot text`, `distributor_name_snapshot text` (only if needed)
- `mapping_snapshot_id uuid`
- `credit_limit_paisa bigint` nullable — NULL distinct from zero
- `advance_balance_paisa bigint`, `unused_credit_balance_paisa bigint`, `used_credit_paisa bigint`
- `source_record_id uuid` nullable
- `created_at timestamptz`

Constraints:
- Composite FK to candidate batch and mapping snapshot under same tenant.
- Composite FK to canonical Distributor under same Company/Concern, after schema verified.
- Unique one row per Distributor per candidate revision.
- Monetary fields nonnegative unless a signed adjustment policy is explicitly approved.
- DB Code snapshot required for audit display but not identity.
- No payment aggregate duplicated here as authoritative payment evidence; payment allocations remain normalized separately.

Indexes:
- `(candidate_batch_id, distributor_id)` unique.
- `(company_id, concern_id, distributor_id)`.
- `(mapping_snapshot_id)`.

### 3.5 `distributor_mapping_snapshots` — historical identity/hierarchy evidence

**Primary key:** `id`; **unique:** `(candidate_batch_id, distributor_id)`.

Fields:
- `id uuid`, tenant pair, `candidate_batch_id uuid`, `distributor_id uuid`
- canonical Location ID, DB Point org-unit ID, Area/Region/Division IDs where verified
- `db_code_snapshot text`, `mapping_payload jsonb`
- `mapping_sha256 char(64)`, `captured_at timestamptz`
- `mapping_source_version text`

Constraints:
- Composite FK to candidate and canonical Distributor after live schema verified.
- Exactly one mapping snapshot for each candidate Distributor row; enforce deferred FK/transaction or insert mapping first and require FK from row.
- Snapshot immutable. Current active membership/permission is still revalidated at approval time.

Indexes:
- `(company_id, concern_id, distributor_id, captured_at DESC)`
- `(candidate_batch_id, distributor_id)` unique.

### 3.6 `payment_evidence` — one external payment reference

**Primary key:** `id`.

Fields:
- `id uuid`, tenant pair, `distributor_id uuid`
- `provider_code text`, `provider_account_reference text` (tokenized/masked only)
- `provider_transaction_reference text` (sensitive; encrypted/tokenized where required)
- `amount_paisa bigint`, `currency_code char(3)`
- `payment_status text` — pending/verified/failed/reversed/disputed; exact states from provider mapping
- `verified_by uuid`, `verified_at timestamptz`, `verification_source text`
- `source_batch_id uuid` nullable, `source_object_key text` nullable, `evidence_sha256 char(64)` nullable
- `created_at timestamptz`

Constraints:
- Composite FK to tenant and Distributor.
- Unique provider + verified provider account + transaction reference under correct provider scope.
- Positive amount; valid currency; verified status requires verified timestamp and verifier/evidence.
- Do not store bank credentials, PINs, OTPs or full payment instrument data.

Indexes:
- `(company_id, concern_id, distributor_id, created_at DESC)`
- `(provider_code, provider_transaction_reference)` subject to privacy-safe indexing.
- `(payment_status, verified_at)`.

### 3.7 `payment_evidence_events` — append-only payment status history

**Primary key:** `id`; **unique event ordering:** `(payment_evidence_id, event_sequence)`.

Fields:
- `id uuid`, tenant pair, `payment_evidence_id uuid`
- `event_sequence bigint`, `event_type text`, `from_status text`, `to_status text`
- `actor_user_id uuid` nullable for trusted provider/service event
- `provider_event_reference text` nullable, `event_payload_sha256 char(64)`
- `reason text`, `occurred_at timestamptz`, `recorded_at timestamptz`

Constraints:
- Composite FK to payment evidence.
- Event sequence unique and monotonic under a serialized server transaction.
- Append-only; no update/delete.

Indexes:
- `(payment_evidence_id, event_sequence)` unique.
- `(company_id, concern_id, recorded_at DESC)`.

### 3.8 `payment_allocations` — one payment-to-Distributor/candidate allocation

**Primary key:** `id`.

Fields:
- `id uuid`, tenant pair, `payment_evidence_id uuid`, `distributor_id uuid`
- `candidate_batch_id uuid` nullable; `candidate_distributor_row_id uuid` nullable
- `allocated_amount_paisa bigint`
- `allocation_status text` — reserved/posted/released/reversed
- `advance_inclusion_status text` — included_in_advance/not_included/unknown
- `allocation_revision integer`, `idempotency_key text`
- `created_by uuid`, `created_at timestamptz`, `released_at timestamptz`

Constraints:
- Composite FK to payment and Distributor under same tenant.
- Allocation amount positive; total active allocation cannot exceed verified payment amount.
- Allocation cannot be both spendable online payment and already included in Advance Balance.
- A payment may be split across allocations only if Finance policy explicitly permits; otherwise enforce one active allocation.
- Aggregate limit requires atomic server-side locking/serialization; a row CHECK cannot enforce a sum across rows.
- Unique idempotency key in tenant/actor scope.
- Reversals are compensating records/events; do not erase history.

Indexes:
- `(payment_evidence_id, allocation_status)`
- `(company_id, concern_id, distributor_id, allocation_status)`
- unique scoped idempotency key.

### 3.9 `reconciliation_runs` — one immutable deterministic comparison

**Primary key:** `id`.

Fields:
- `id uuid`, tenant pair, `source_batch_id uuid`, `candidate_batch_id uuid`
- `engine_name text`, `engine_version text`, `engine_commit_sha text`
- `canonicalization_version text`, `mapping_snapshot_set_sha256 char(64)`
- `payment_snapshot_sha256 char(64)`, `accounting_definition_version text`
- `effective_date date`, `timezone_policy_version text`
- `source_row_count bigint`, `candidate_row_count bigint`
- `source_totals jsonb`, `candidate_totals jsonb`
- `exception_count bigint`, `result_status text`
- `report_object_key text` private storage pointer, `report_sha256 char(64)`
- `run_by uuid`, `run_at timestamptz`

Constraints:
- Composite FK to source and candidate; candidate must derive from the same source batch.
- Candidate and source effective dates must match.
- Nonnegative counts; status is finite allow-list.
- Reconciliation result immutable. Rerun creates a new row.

Indexes:
- `(candidate_batch_id, run_at DESC)`
- `(company_id, concern_id, run_at DESC)`
- `(report_sha256)`.

### 3.10 `reconciliation_exceptions` — one issue per run

**Primary key:** `id`; optional unique stable key `(reconciliation_run_id, exception_key)`.

Fields:
- `id uuid`, tenant pair, `reconciliation_run_id uuid`
- `exception_key text`, `issue_code text`, `severity text`
- `source_record_id uuid` nullable, `candidate_distributor_row_id uuid` nullable
- `expected_evidence jsonb`, `actual_evidence jsonb` (redacted/minimized)
- `resolution_status text`, `resolved_by uuid` nullable, `resolved_at timestamptz` nullable
- `created_at timestamptz`

Constraints:
- Composite FK to run and referenced rows within same tenant/source/candidate.
- Stable issue code and severity allow-lists.
- Exception content immutable; resolution is a separate append-only resolution event or a new reconciliation run. Do not update/delete exception evidence.

Indexes:
- `(reconciliation_run_id, severity, issue_code)`
- `(company_id, concern_id, resolution_status)`.

### 3.11 `finance_approval_reviews` — one terminal decision per exact review revision

**Primary key:** `id`.

Fields:
- `id uuid`, tenant pair, `source_batch_id uuid`, `candidate_batch_id uuid`, `reconciliation_run_id uuid`
- exact `source_sha256`, `candidate_payload_sha256`, `report_sha256`
- `effective_date date`, `decision text` (approved/rejected)
- `approval_reference text`, `decision_reason text`
- `actor_user_id uuid` (server-derived from auth.uid)
- `request_fingerprint_sha256 char(64)`
- `decided_at timestamptz`, `created_at timestamptz`

Constraints:
- Composite FKs bind source, candidate, run and tenant pair.
- Unique terminal decision per candidate revision/reconciliation run. Competing decisions serialize; no second terminal decision.
- Review hash/date fields must exactly match immutable referenced records.
- Decision allow-list and bounded reference/reason lengths.
- No UPDATE/DELETE; invalidation is a separate event.

Indexes:
- `(company_id, concern_id, decided_at DESC)`
- `(candidate_batch_id, reconciliation_run_id)` unique.
- `(actor_user_id, decided_at DESC)`.

### 3.12 `finance_approval_events` — append-only review lifecycle

**Primary key:** `id`; event sequence unique per review.

Fields:
- `id uuid`, tenant pair, `review_id uuid`
- `event_sequence bigint`, `event_type text` (approved/rejected/invalidated)
- `actor_user_id uuid`, `event_reason text`, `evidence jsonb`
- `event_sha256 char(64)` optional chain hash after key-management design
- `occurred_at timestamptz`, `recorded_at timestamptz`

Constraints:
- Composite FK to review.
- First event must match terminal decision; invalidation only through separately authorized action.
- Unique `(review_id, event_sequence)`.
- Append-only; no update/delete.

Indexes:
- `(review_id, event_sequence)` unique.
- `(company_id, concern_id, recorded_at DESC)`.

### 3.13 `finance_approval_idempotency` — durable request replay control

**Primary key:** `id`; **unique:** `(tenant pair, actor_user_id, idempotency_key)`.

Fields:
- `id uuid`, tenant pair, `actor_user_id uuid`
- `idempotency_key text`, `request_fingerprint_sha256 char(64)`
- `review_id uuid` nullable until transaction completion
- `result_code text`, `created_at timestamptz`, `completed_at timestamptz`

Constraints:
- Unique tenant/actor/key.
- FK to review; same tenant.
- Exact retry + same fingerprint returns original committed result.
- Same key + changed fingerprint returns conflict.
- Insert/update occurs only inside the trusted atomic RPC; no client writes.
- No externally visible pending row may survive a failed transaction.

Indexes:
- unique `(company_id, concern_id, actor_user_id, idempotency_key)`
- `(review_id)`.

## 4. Relationship map

```text
source_batches 1 ── N source_records
source_batches 1 ── N candidate_batches
candidate_batches 1 ── N candidate_distributor_rows
candidate_batches 1 ── N distributor_mapping_snapshots
candidate_batches 1 ── N reconciliation_runs
reconciliation_runs 1 ── N reconciliation_exceptions
candidate_distributor_rows 1 ── N payment_allocations (when linked to a candidate)
payment_evidence 1 ── N payment_evidence_events
payment_evidence 1 ── N payment_allocations
reconciliation_runs 1 ── 0..1 finance_approval_reviews
finance_approval_reviews 1 ── N finance_approval_events
finance_approval_reviews 1 ── 1 finance_approval_idempotency result
```

The exact cardinality for payment-to-candidate linkage depends on approved payment allocation policy. If one payment may span multiple Distributor accounts, enforce one allocation per target account and atomic total-allocation checks. If it may not, enforce one active target allocation.

## 5. Composite foreign-key strategy

Every tenant-owned child must include `company_id` and `concern_id` and reference a matching unique key on its parent, conceptually:

- Parent unique: `(company_id, concern_id, id)`.
- Child FK: `(company_id, concern_id, parent_id)` → parent `(company_id, concern_id, id)`.

This prevents a child record in tenant A from linking to a parent in tenant B even if the parent UUID is known.

For canonical shared Distributor/Location records, do not add guessed foreign keys. First verify actual Company/Concern constraints and canonical composite uniqueness in live schema. If canonical tables do not expose a safe composite key, propose a reviewed bridge/constraint migration separately; do not denormalize or clone masters as a shortcut.

## 6. Cross-row invariants that need transaction logic

A normal CHECK constraint cannot safely enforce these across multiple rows:
- total active payment allocations ≤ verified payment amount;
- payment not double-counted in Advance Balance and unallocated online amount;
- candidate row count and totals equal its finalized immutable detail rows;
- exactly one mapping snapshot per candidate Distributor row;
- candidate revision derives from the same source batch;
- reconciliation exception count equals actual exception rows;
- review hashes/date equal the immutable source/candidate/run;
- permission/membership still active at decision commit;
- exactly one terminal decision under concurrent calls.

Enforce these through trusted transaction logic, uniqueness/FKs where possible, compatible locking, and executable concurrency tests.

## 7. Security and access model (proposed, not granted)

- RLS enabled and forced where compatible with the trusted server ownership model; exact policy strategy requires live role/owner review.
- Revoke direct INSERT/UPDATE/DELETE from anon/authenticated for all evidence tables.
- Client reads only explicitly approved tenant-scoped summaries, if any; no raw payment reference or private source object access by default.
- Writes only through narrowly scoped server-side RPC/worker functions.
- No new Finance role is introduced. Exact existing permission key, grant source, tenant membership and Admin semantics must be verified before any approval endpoint.
- SECDEF, if necessary, uses dedicated least-privilege owner, fixed safe search_path, schema-qualified relations, no dynamic SQL and tightly scoped EXECUTE grants.
- Storage bucket private; object access mediated by tenant-scoped server authorization.
- Secrets and full bank/payment credentials never stored.

## 8. Critical unresolved policy decisions

1. Authoritative Finance source system, report owner, source keys and duplicate-file rules.
2. Used Credit meaning, especially when Credit Limit is NULL.
3. Whether one payment can be allocated across multiple Distributors.
4. Exact payment status mapping and verification authority.
5. Whether payment allocation may be edited/released after reconciliation and how invalidation propagates.
6. Source/candidate retention and private object storage policy.
7. Canonicalization format/version and hash test vectors.
8. Mapping snapshot fields and whether hierarchy history is available.
9. Approval authority, permission key, scope, invalidation authority and Admin/Finance semantics.
10. Idempotency retention and key length/format.
11. Reconciliation totals and rounding rules.
12. Whether candidate rows may contain negative balances/adjustments (current draft assumes nonnegative).
13. Final schema namespace, naming and UUID/FK compatibility with current project.

No default is silently chosen for unresolved policy items.

## 9. Implementation and migration dependency order

1. Obtain read-only live schema/migration evidence and confirm target project.
2. Confirm source owner and finance data definitions.
3. Verify canonical Company/Concern/Distributor/Location keys and tenant membership.
4. Approve accounting and payment allocation policy.
5. Finalize immutable object storage and canonicalization.
6. Finalize exact table names, FKs, indexes and lifecycle states.
7. Create a disposable PostgreSQL schema using reviewed executable DDL.
8. Run unit, RLS, permission, tampering, idempotency, rollback and two-session concurrency tests.
9. Independent security review of triggers, function owner, search_path, RLS and grants.
10. Only then request separate approval for additive migration and RPC implementation.

## 10. Explicit non-actions

- No executable SQL or migration was created.
- No RPC, trigger, RLS policy or permission grant was created.
- No live Supabase/PostgreSQL schema or data was read.
- No Finance source file, bank/payment evidence or real Distributor balance was used.
- No account, balance, payment, ledger, approval, import or stock was changed.
- No Supply Chain, Demand, Sales, IMS or Production module was changed.
- No test was executed and no Production deployment occurred.

**Readiness: LOGICAL MODEL DRAFTED / IMPLEMENTATION NOT READY.** This blueprint is for review only and does not authorize financial import, account activation or Primary Order submission.
