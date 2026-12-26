# Primary Finance — Canonical Source, Candidate & Reconciliation Evidence Data Model Audit

Date: 2026-12-27  
Branch: `feature/ims-reminder-voice-alert`  
Status: repository design audit / live schema and source ownership NOT verified / no migration

## 1. Executive finding

Existing repository artifacts define a Finance intake template, a pure comparison engine, a dry-run validator, an exception report, and a proposed approval/audit record. They do **not** yet define one complete, durable, canonical data model that binds:
1. the original Finance source artifact and its provenance;
2. an immutable normalized candidate revision;
3. the exact Distributor/Company/Concern identity snapshot used for mapping;
4. payment evidence and its one-to-many allocations;
5. a reproducible reconciliation run and exception set; and
6. an approval decision to all of the above.

No live Finance source, table, migration state, or accounting system was verified. This audit therefore proposes a logical model only. It does not claim that any named source exists in the deployed database.

## 2. Canonical logical entities

The following are proposed Primary-owned entities. Names are logical labels, not approved SQL table names.

| Logical entity | Grain / identity | Required immutable evidence | Purpose |
|---|---|---|---|
| Finance Source Batch | One uploaded/extracted source package | source owner/system, report ID, extract timestamp, effective date, currency, original object reference, exact byte SHA-256, byte size, declared row count/totals, uploader/ingestion actor | Provenance of the authoritative Finance extract |
| Finance Source Record | One source row in one source batch | stable source row ID, original row number, raw-row hash, source batch ID | Preserve original row identity and traceability |
| Candidate Batch | One normalized proposal derived from a source batch | source batch ID, candidate revision, canonicalization version, normalized payload hash, row count/totals, creator/time | Immutable normalized opening-balance proposal |
| Candidate Distributor Record | One Distributor opening record per candidate revision | Company + Concern + canonical Distributor IDs, DB Code snapshot, mapping evidence/version, Credit Limit including NULL vs zero, Advance, Unused Credit, Used Credit, effective date | One opening-balance row per Distributor |
| Payment Evidence | One bank/provider transaction reference | provider, unique provider reference, gross/verified amount, currency, status, verification source/actor/time, posting state, source artifact reference/hash | Preserve payment proof independently of opening row |
| Payment Allocation | One payment-to-account/batch allocation | payment evidence ID, tenant/Distributor, allocated amount, allocation status, Advance-inclusion state, allocation revision | Prevent duplicate allocation and double counting |
| Reconciliation Run | One deterministic comparison execution | source batch ID, candidate revision ID, engine/version, mapping snapshot version, effective date, run actor/time, normalized report hash, row counts/totals, result | Reproducible comparison evidence |
| Reconciliation Exception | One issue from one reconciliation run | run ID, source/candidate row IDs, stable issue code, severity, expected/actual evidence, resolution reference/status | Explain every mismatch; no silent auto-correction |
| Finance Approval Review | One terminal decision for one exact candidate/reconciliation revision | tenant, source/candidate IDs and hashes, reconciliation run/hash, effective date, decision, reference/reason, actor/time | Immutable approve/reject decision |
| Finance Approval Event | One lifecycle event | review ID, event type, actor/time, reason, bounded evidence | Append-only decision history |

## 3. Relationships and cardinality

```text
Finance Source Batch 1 ─── N Finance Source Records
        │
        └─────────────── 1 ─── N Candidate Batch Revisions
                                      │
                                      ├── 1 ─── N Candidate Distributor Records
                                      │                 │
                                      │                 └── N ─── 1 Canonical Distributor
                                      │
                                      └── 1 ─── N Reconciliation Runs
                                                        │
                                                        ├── 1 ─── N Reconciliation Exceptions
                                                        └── 1 ─── 0..N Finance Approval Reviews
                                                                      │
                                                                      └── 1 ─── N Approval Events

Payment Evidence 1 ─── N Payment Allocations
Payment Allocation N ─── 1 Candidate Distributor Record / tenant account
```

A source batch can produce multiple candidate revisions. Each reconciliation run binds exactly one source batch and one candidate revision. An approval decision binds exactly one reconciliation run and exact immutable hashes. A changed candidate, mapping, payment allocation or report requires a new candidate/reconciliation revision; it must not mutate prior evidence.

## 4. Identity and tenant binding

- Canonical identity is the composite Company + Concern + Distributor UUID. DB Code is a display/cross-check attribute, never the join key.
- Every candidate row must resolve to exactly one active canonical Distributor and its canonical Location/DB Point/tenant mapping at the reviewed effective date.
- Store a versioned mapping snapshot/reference and its hash so later hierarchy changes cannot silently rewrite the historical review context.
- The snapshot is evidence, not a replacement for live server authorization. At approval and import, the server revalidates current tenant membership and any policy-required mapping state.
- Cross-tenant, inactive, duplicate, ambiguous or missing mappings are blocking exceptions.
- Do not create duplicate Distributor, Location, Company, Concern or organization masters.

## 5. Money and payment normalization

- Currency is BDT only unless a future owner-approved design expands it. Store money as integer paisa or fixed-precision numeric with explicit conversion and bounds; never use binary floating point.
- Preserve Credit Limit as three states: NULL = no formal limit, zero = formal zero limit, positive = formal limit.
- Store Advance Balance, Unused Credit Balance and Used Credit as separate source facts; never collapse them into one generic balance.
- Used Credit accounting definition remains unresolved and must be attached to a versioned Finance-approved definition before a batch can pass.
- Payment evidence is separate from Distributor opening rows because one Distributor can have many payments and one payment may have multiple lifecycle events. Enforce unique provider + transaction reference under the verified provider identity.
- Allocation must be atomic and cannot exceed verified amount. A payment included in Advance Balance cannot also be separately spendable. Pending, failed, reversed, disputed, reserved or already allocated amounts contribute zero.
- A payment status change or reversal after reconciliation invalidates the affected reconciliation and any unconsumed approval.
- Current comparison helper expects a pre-aggregated `verifiedUnallocatedOnlinePayments` value and does not itself prove payment evidence or allocation correctness. Upstream trusted normalization must provide the evidence.

### Open accounting assumption

The existing comparison helper rejects nonzero Used Credit when Credit Limit is NULL. The source policy documents do not conclusively establish that this is an accounting invariant. Treat it as an unresolved assumption, not a confirmed business rule. Finance owner must define whether Used Credit can exist without a formal Credit Limit and how it affects spendable capacity.

## 6. Reconciliation provenance and determinism

Every reconciliation run must bind:
- source batch ID and exact source byte hash;
- candidate revision ID and exact normalized payload hash;
- canonicalization algorithm/version;
- comparison engine code/version or commit;
- tenant/Distributor mapping snapshot version/hash;
- payment evidence and allocation snapshot/version;
- accounting definition version;
- effective date and timezone policy;
- source/candidate row counts and monetary totals;
- per-row results and stable exception codes;
- report payload hash and server-generated timestamp/actor.

A report hash alone is insufficient unless the underlying inputs, engine version and serialization rules are immutable and recoverable. The server must reproduce or independently verify the run before approval. Client-provided status flags or hashes are not authority.

## 7. Revision and lifecycle rules

1. Source batches are immutable after ingestion. Corrected Finance exports create a new source batch.
2. Candidate batches are immutable revisions. Editing one row creates a new candidate revision.
3. Reconciliation runs are append-only snapshots; reruns create a new run.
4. Exceptions are not silently deleted. A resolution creates an auditable resolution record or a new reconciliation run.
5. Approval review is terminal for its exact candidate + reconciliation revision. A new revision requires a new review.
6. Approval invalidation is a new append-only event with separate authority; it never edits the original review/event.
7. Import is a separate transaction and lifecycle, with its own idempotency, account/ledger writes, read-back and rollback contract. Approval does not itself import or activate.

## 8. Gaps in existing repository artifacts

| Area | Existing artifact | Gap / required next design |
|---|---|---|
| Source intake | CSV template and source audit | No durable source-batch/object metadata schema or ingestion immutability contract |
| Source rows | Source record ID in template | No normalized source-record entity or raw-row hash contract |
| Candidate | Pure comparison input and dry-run validator | No durable immutable candidate revision schema or revision lineage |
| Tenant identity | Composite IDs in helper | No persisted historical mapping snapshot/version and canonical FK contract |
| Payments | Intake fields and verified unallocated aggregate | No separate payment-evidence/event/allocation model or atomic allocation API |
| Reconciliation | Comparison and exception engines | No persisted run, engine version, input snapshot, report hash provenance or exception lifecycle schema |
| Approval | Proposed review/event tables | Review draft lacks explicit reconciliation_run_id, candidate revision FK and complete source artifact/object provenance FK |
| Idempotency | RPC blueprint | No durable idempotency record schema or uniqueness contract yet |
| Canonicalization | SHA-256 fields | No versioned canonical serialization specification/test vectors |
| Accounting definitions | Finance source intake | Used Credit definition and NULL-limit semantics remain unresolved |

## 9. Proposed dependency order

A. Confirm actual Finance source systems, report owners and source record keys.  
B. Verify live canonical Company/Concern/Distributor/Location/DB Point schema and tenant membership.  
C. Approve accounting definitions, effective date/cutover and payment posting/allocation rules.  
D. Define immutable source artifact and source-row provenance.  
E. Define candidate revision and mapping snapshot.  
F. Define payment evidence and allocation lifecycle.  
G. Define deterministic reconciliation run, exception and report provenance.  
H. Extend approval review to bind exact reconciliation run and candidate revision.  
I. Define durable idempotency and append-only invalidation events.  
J. Build disposable PostgreSQL schema and executable tests.  
K. Only after separate approval, prepare additive migration and implementation plan.

Do not reverse this order by creating the approval RPC against guessed source tables.

## 10. Readiness decision

**Canonical data model: PARTIALLY SPECIFIED / NOT IMPLEMENTATION-READY.**

The logical entity relationships can now guide detailed design, but live source ownership, exact foreign keys, tenant mapping, payment evidence, accounting semantics, immutable storage and reconciliation provenance remain unverified.

## 11. Non-actions and safety boundary

- No live Finance or Distributor data read.
- No source export or payment statement uploaded.
- No PostgreSQL/Supabase connection or schema query.
- No executable DDL, migration, RPC, RLS policy or permission grant created.
- No account, balance, payment, ledger, approval or import changed.
- No Supply Chain, Demand, stock, sales, IMS or Production workflow changed.
- No tests executed and no Production deployment.

This document is a logical model audit only. It does not authorize importing financial data, activating accounts or enabling Primary Order submission.
