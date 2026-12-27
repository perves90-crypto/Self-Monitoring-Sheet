# Primary Finance Approval RPC — Implementation Blueprint

Date: 2026-12-27  
Branch: `feature/ims-reminder-voice-alert`  
Status: implementation blueprint only / no executable RPC / no migration / no permission grants

## 1. Scope and non-goals

Define the future server-side transaction for recording one Finance approve/reject decision against one immutable source batch and candidate revision.

This RPC is limited to the review decision and its audit event. It must NOT:
- import or post opening balances;
- create, enable or activate Distributor credit accounts;
- post payments, collections, journal entries or ledger movements;
- change Credit Limit, Advance Balance or Unused Credit Balance;
- reserve Depot stock or submit Primary Orders;
- mutate Supply Chain, Demand, Distributor master or operational roles.

A durable approved review is evidence for a separate import gate, not an import token.

## 2. Proposed API boundary

Illustrative name: `primary_record_finance_review_decision`. Do not create this function until prerequisites in section 10 are satisfied.

Authenticated caller supplies only:
- immutable candidate revision ID;
- expected source SHA-256;
- expected candidate SHA-256;
- expected normalized payload SHA-256;
- expected reconciliation report SHA-256;
- expected effective date;
- decision: `approved` or `rejected`;
- approval/reference string and decision reason;
- idempotency key.

The RPC must reject unknown fields if exposed through an API wrapper. It must never accept an authoritative actor ID, permission flag, role, Company/Concern, Distributor, source totals, row counts, exception count, payment verification result or tenant mapping from the client.

All expected hashes/date are optimistic concurrency assertions, not proof. The server loads the canonical evidence and independently verifies them.

## 3. Preconditions resolved inside the transaction

1. Derive actor exclusively from `auth.uid()`; reject NULL.
2. Resolve the candidate revision and its source batch through canonical foreign-key relationships.
3. Resolve Company/Concern from the candidate/source records, not from request parameters.
4. Verify active membership for that exact tenant.
5. Verify an existing, explicitly granted permission for this exact approval action and tenant/scope. No new Finance role; no generic Admin/Finance label bypass.
6. Revalidate Finance source authority, accounting definitions, cutover/effective date, payment verification and no-double-count allocation evidence.
7. Revalidate canonical Distributor → Location → DB Point and Company/Concern relationships for every candidate row.
8. Reject if any prerequisite evidence is missing, stale, ambiguous or outside the same tenant.

The current permission registry draft is not proof of deployed schema or grants. Do not assume its rows, role aliases or scope joins exist in the live database.

## 4. Locking and transaction sequence

Use one database transaction with a documented isolation/locking strategy. Acquire locks in a single deterministic order to reduce deadlocks:

1. Idempotency key namespace/record (or a transaction-scoped advisory lock derived from the authenticated actor and key).
2. Candidate revision row.
3. Source batch row.
4. Dry-run/reconciliation report row and its immutable evidence references.
5. Tenant membership and permission grant rows used for authorization.
6. Canonical mapping rows needed to establish tenant consistency.

Use `SELECT ... FOR UPDATE` only after exact canonical tables and keys are verified. Locking a permission row does not automatically serialize every revocation path; permission revocation must use a compatible lock/version protocol, and authorization must be rechecked immediately before persistence.

Do not lock broad tables or accept caller-selected row IDs outside the candidate's verified relationship graph.

After locking:
- re-read all records;
- verify active status, tenant identity, batch/revision identity and current permission;
- recompute or independently verify source/candidate hashes from immutable stored objects/bytes;
- recompute normalized payload hash using a versioned canonicalization algorithm;
- recompute/verify reconciliation report hash and report provenance;
- verify effective date, row counts, totals and zero exceptions;
- verify no evidence mutation occurred since the candidate was prepared.

If object storage bytes cannot be fetched and hashed in a trusted server environment, the RPC cannot claim to verify the file hash. A client-provided hash alone is insufficient.

## 5. Idempotency and uniqueness

The existing schema proposal defines uniqueness for one exact candidate revision but does not yet define a complete idempotency record. Before implementation, choose and review one durable strategy:

- dedicated idempotency table keyed by authenticated actor + tenant + idempotency key; or
- a verified unique key on the review record with enough request identity to distinguish exact retries from changed-payload key reuse.

Persist a canonical request fingerprint that includes candidate revision, all expected hashes, effective date, decision, reference and reason. Store no secrets.

Rules:
- same actor/key + identical fingerprint + committed result → return the original review ID/result;
- same actor/key + different fingerprint → conflict, no writes;
- same candidate revision + competing terminal decision → one wins; the other receives a stable conflict;
- a changed candidate/evidence revision requires a new idempotency key and new review;
- a rejected decision is terminal for that exact revision.

Do not return success for an uncommitted or partially inserted result.

## 6. Persistence and audit

Within the same transaction:
1. Insert one immutable review row with server-derived tenant, actor and database timestamp.
2. Insert exactly one initial event (`review_approved` or `review_rejected`) with the same actor and server timestamp.
3. Persist the idempotency outcome/fingerprint.
4. Commit.
5. Return review ID, decision, timestamp and a minimal status response only after successful commit.

Any failure in steps 1–3 rolls back all three records. Event evidence should contain hashes, stable source references and bounded status metadata only—not bank credentials, payment secrets or unnecessary PII.

Invalidation is a separate append-only event with its own authorization and reason. It does not edit the original review or initial event. The invalidation lifecycle and authority must be specified before adding an invalidation RPC.

## 7. SECURITY DEFINER and privilege requirements

If SECURITY DEFINER is ultimately required:
- use a dedicated least-privilege owner role, not a superuser or broad service role;
- set a fixed safe `search_path` (prefer `pg_catalog` plus explicitly schema-qualified objects);
- schema-qualify every referenced relation and function;
- revoke function EXECUTE from PUBLIC and anon; grant only to the intended authenticated role after review;
- derive identity from trusted Supabase auth context; reject missing auth context;
- avoid dynamic SQL and caller-controlled object names;
- do not trust caller-set custom GUCs as identity or permission evidence;
- handle exceptions without leaking sensitive row existence across tenants;
- ensure no alternate direct table path bypasses the RPC;
- review owner privileges, RLS bypass behavior and trigger execution explicitly.

RLS and grants must be tested independently. SECURITY DEFINER does not make an unsafe function safe.

## 8. Error contract

Use stable, non-sensitive error categories:
- `AUTH_REQUIRED`
- `NOT_AUTHORIZED`
- `TENANT_SCOPE_INVALID`
- `CANDIDATE_NOT_FOUND`
- `EVIDENCE_STALE`
- `HASH_MISMATCH`
- `RECONCILIATION_NOT_CLEAN`
- `SOURCE_AUTHORITY_UNVERIFIED`
- `DECISION_ALREADY_RECORDED`
- `IDEMPOTENCY_CONFLICT`
- `CONCURRENT_CHANGE_RETRY`
- `INTERNAL_FAILURE`

Do not disclose whether another tenant owns a supplied candidate ID. Log detailed diagnostics only to a protected server audit channel.

## 9. Response contract

Success response should contain only:
- durable review ID;
- decision;
- server decision timestamp;
- whether response is the original idempotent result.

It must not return a bearer token, import authorization, account activation permission or reusable approval secret.

## 10. Blocking prerequisites before implementation

- Exact live candidate/source/reconciliation schema and immutable storage model verified.
- Live Company/Concern, membership and canonical tenant relationships verified.
- Existing exact approval permission source and revocation semantics verified.
- Approval authority and actor scope explicitly approved by system owner.
- Finance source authority, accounting definitions, cutover date and payment allocation/no-double-count evidence verified.
- Hash canonicalization/versioning and object-storage trust model finalized.
- Idempotency persistence model and conflict semantics approved.
- Disposable PostgreSQL fixture environment available.
- Security test plan converted to executable tests and passes, including two-session concurrency and rollback.
- Independent review of SECURITY DEFINER owner, search_path, RLS, grants and triggers.

Until all gates pass, keep this as a design artifact. Do not add it to migrations or implement a placeholder RPC.

## 11. Current verification boundary

This document was authored and committed as a design artifact only. No executable RPC or migration was created. No database was connected to or queried; no tests were run; no permission was granted; no Finance approval, import, account activation or production change occurred.
