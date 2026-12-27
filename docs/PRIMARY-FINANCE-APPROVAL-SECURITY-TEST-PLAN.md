# Primary Finance Approval Audit — Security Test Plan

Date: 2026-12-27  
Branch: `feature/ims-reminder-voice-alert`  
Status: test contract authored / tests NOT executed / approval and import BLOCKED

## 1. Goal

Define a security and transaction test matrix for the proposed Primary Finance approval review and append-only audit event. This plan validates that an approval is attributable to the authenticated actor and bound to one exact source/candidate revision, and that no approval path can perform a financial import.

The companion SQL file is comments-only. It is not pgTAP or executable SQL.

## 2. Test groups

| Group | Coverage | Required result |
|---|---|---|
| Authorization & actor provenance | Anonymous, missing permission, generic role label, inactive membership, cross-tenant, spoofed actor and concurrent revocation | Deny by default; actor from `auth.uid()` only |
| Evidence binding | Source/candidate/normalized/report hashes, effective date, row counts, totals, exceptions and tenant mapping | Any mismatch blocks approval |
| Decision lifecycle | Approve, reject, duplicate terminal decision, idempotency, changed payload, stale/invalidation | One immutable decision per exact candidate revision |
| Atomicity & concurrency | Event insert failure, two concurrent approvals, evidence mutation race, permission revocation race, retries | All-or-nothing; no duplicate or mixed-snapshot approval |
| RLS & immutability | anon/authenticated direct access, RPC execute grants, UPDATE/DELETE attempts, event actor/timestamp | Least privilege; append-only history |
| Separation of duties | Import, account, ledger, payment, Supply Chain and sales/IMS side effects | Approval RPC has none of these side effects |

## 3. Critical assertions

1. Review row and first decision event commit together or neither commits.
2. Every decision binds source SHA-256, candidate SHA-256, normalized payload hash, reconciliation report hash, effective date, row counts and tenant identity.
3. Any change to reviewed evidence requires a new candidate revision and review.
4. Same idempotency key plus identical request returns the original result; changed payload under the same key is rejected.
5. Two concurrent terminal decisions for the same candidate revision cannot both succeed.
6. Actor and timestamp are server-derived; browser-supplied actor, role, permission and tenant values are never authoritative.
7. Existing Admin/Finance permission must be verified for the exact action. No new role and no generic label bypass.
8. Approval alone cannot import balances, create/activate accounts, post payments or authorize Primary Order submission.
9. Review and event history cannot be updated or deleted by application roles. Invalidation is a new event.

## 4. Execution prerequisites

Before converting this plan into executable pgTAP/SQL tests:
- confirm exact live schema and migration state in a disposable environment;
- finalize canonical foreign keys and candidate/source batch identity;
- identify and verify the existing permission source and exact approval action;
- implement the reviewed RPC with fixed safe `search_path`, least privilege and explicit EXECUTE grants;
- implement immutability protections and RLS;
- prepare isolated synthetic tenant/actor/batch fixtures;
- run authorization, evidence, concurrency and rollback cases using independent DB sessions.

Do not infer success from a static source scan or from authored test cases.

## 5. Current result

- Test cases defined in `supabase/tests/primary-finance-approval-security-contract.sql`.
- No executable tests run; no PostgreSQL output exists.
- No live Supabase inspection or migration application.
- No RPC, permission grant or RLS policy deployed.
- No approval persisted, import executed, account activated or production data changed.

**Status remains NOT READY.** A passing disposable-database suite and separate explicit release authorization are required before any executable migration or production action.
