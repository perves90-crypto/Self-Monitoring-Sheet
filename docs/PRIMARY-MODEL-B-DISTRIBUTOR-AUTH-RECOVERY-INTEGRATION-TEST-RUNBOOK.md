# Model B Distributor Provisioning — Auth Recovery Integration Test Runbook

Status: test plan only. No Supabase project, Auth identity, Edge Function, or database was changed.

## Purpose
Define a repeatable integration test in a disposable Supabase project for the boundary between the durable provisioning coordinator and Supabase Auth Admin. The SQL state-machine fixture is not enough: Auth creation is an external side effect and must be tested under ambiguous responses, retries, and process interruption.

## Safety boundary
- Use a newly created throwaway Supabase project with synthetic users and tenant rows only.
- Never point test environment variables at Production.
- Use a dedicated synthetic email domain/identifiers; disable outbound email or route it to a controlled test inbox.
- Keep the service-role key only in the isolated runner/Edge Function secret store. Never print or commit it.
- Do not use real Distributor names, phone numbers, bank details, passwords, or employee identities.
- Do not run against the current `distribution-setup` endpoint: inspected code creates Auth before durable request binding and attempts Auth deletion on RPC failure/catch. It is not the v2 recovery implementation.
- Do not deploy v2 to staging or Production as part of this runbook.

## Required test adapter
Implement an injectable Auth Admin adapter for the v2 Edge Function. Production adapter calls Supabase Auth Admin; test adapter simulates provider outcomes using the same interface:
- `createIdentity({ email, password, metadata })`
- `findIdentityByExactCorrelation({ reservedLoginId, requestId })`
- `getIdentityById(userId)`

The test adapter must simulate:
1. definite create success;
2. definite create rejection;
3. timeout before identity creation;
4. identity created but response lost;
5. exact identity found during reconciliation;
6. no matching identity;
7. multiple/conflicting matches;
8. reconciliation read failure;
9. process crash after Auth success but before request binding.

Do not assume Supabase Auth Admin supports a native idempotency key. The coordinator owns idempotency and must reconcile an ambiguous outcome before another create call.

## Test data
Create one synthetic Company, one Concern belonging to it, one authorized synthetic actor, one valid Model B operational chain, one active same-tenant Depot, and one unique synthetic provisioning request. Tag every fixture row with a run ID.

## Required scenarios

| ID | Injected event | Required result |
|---|---|---|
| A01 | Auth create succeeds and response returns | Persist exact Auth ID; advance to `auth_created`; no duplicate create |
| A02 | Auth rejects definitively before creating identity | Record definite failure; retry only after provider outcome is known |
| A03 | Auth times out before identity creation | Mark `auth_outcome_unknown`; reconcile before another create |
| A04 | Auth creates identity but response is lost | Find exact request-correlated identity; bind same ID; create count remains one |
| A05 | Process crashes after Auth success before DB bind | Restart resumes same request; reconcile and bind exact ID; no second identity |
| A06 | Reconciliation finds no identity | Keep unknown/manual-reconciliation state; no blind retry until absence is authoritative |
| A07 | Reconciliation finds conflicting/multiple identities | Move to `manual_review`; do not adopt or delete any identity |
| A08 | Auth ID already bound to another request | Reject; do not transfer ownership |
| A09 | Finalization transaction rolls back | Auth remains quarantined; no active profile, membership, scope, role, Distributor or Location remains |
| A10 | Finalization commits but HTTP response is lost | Same idempotency key returns original Distributor ID and login code |
| A11 | Same key with changed canonical payload | Reject without Auth call |
| A12 | Same key in another tenant namespace | Independent request, subject to exact tenant authorization |
| A13 | Generic exception after Auth ID is known | No generic Auth deletion/disable action |
| A14 | Caller lacks exact tenant membership/provisioning permission | Reject before Auth create |
| A15 | Org ancestry or Depot tenant check fails | Reject before Auth create |

## Assertions and evidence
For each scenario capture request ID, tenant IDs, actor ID, idempotency-key hash (never raw secrets), payload fingerprint, state/version, Auth create-call count, synthetic Auth ID, relevant row counts, audit correlation ID, redacted event sequence, HTTP result and replay result.

Pass criteria:
- one request per actor + Company + Concern + idempotency key;
- at most one Auth identity bound to a request;
- at most one Distributor and canonical Location per completed request;
- no app access before atomic finalization;
- ambiguous Auth outcomes never trigger blind duplicate creation;
- no generic failure handler deletes an Auth identity;
- completed replay returns identical IDs;
- no cross-tenant records or scopes are created.

## Cleanup
1. Export redacted test results.
2. Account for every synthetic request and Auth identity.
3. Delete the disposable Supabase project through its owner-controlled console.
4. Revoke isolated test secrets.
5. Never copy raw Auth records, credentials, or service keys into GitHub.

## Release gates
This runbook is not evidence tests have passed. Before any v2 staging proposal:
- implement the v2 Edge Function and secured versioned RPCs;
- verify exact deployed schema and Auth behavior in the disposable project;
- execute all scenarios and attach redacted evidence;
- complete two-session PostgreSQL contention tests;
- review RLS, grants, fixed search_path, tenant checks, logging, and credential lifecycle;
- obtain separate explicit approval for any staging deployment.

Production remains out of scope and requires separate explicit approval.
