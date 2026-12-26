# Primary Order Submit RPC — Security Architecture & Function Ownership

Status: DESIGN ONLY. No SQL function, role, grant, RLS policy, migration, or live database change is included. This document is not deployment authorization.

## 1. Security boundary

The proposed entry point is \`public.primary_submit_order(...)\`, callable only by an authenticated application session after a future reviewed release. It is the sole client-facing write boundary for initial Primary Order submission.

It must:
- operate only on Primary-owned order, idempotency and event records;
- never call Supply Chain Demand submit/approve/forward/rollback functions;
- derive the actor from \`auth.uid()\` inside trusted database code;
- derive tenant, Distributor, Location, DB Point, Depot, role, scope, readiness and grant from canonical server-side records;
- calculate DP pricing, VAT and totals server-side;
- fail closed on missing, ambiguous, stale or conflicting authorization/source records;
- keep direct client writes to authoritative Primary tables revoked.

The RPC must not be callable with a service-role key from a browser or mobile client. A service-role server integration, if ever needed, is a separate trust boundary and is not approved by this design.

## 2. Recommended ownership model

Use a dedicated database role for the narrowly privileged RPC owner, provisionally named \`primary_order_rpc_owner\`.

Required properties:
- NOLOGIN; no password or interactive login.
- Not superuser; no \`BYPASSRLS\`; not a member of broad administrative roles.
- Not owner of the public schema, shared master tables, or Primary tables.
- No ability to create objects in any schema on its runtime search path.
- Receives only the table/sequence/function privileges needed by reviewed Primary RPCs.
- Role membership is not granted to \`anon\`, \`authenticated\`, application users, or service clients.
- Ownership changes and grants are performed only by a controlled migration/DB administrator after review.

The role name is a proposal. Before creating it, inspect actual PostgreSQL/Supabase role capabilities, ownership, default privileges, schema grants and extension placement. Do not assume managed Supabase permits the desired ownership model unchanged.

### Why not use broad owners

Do not make the RPC owned by:
- \`postgres\`, a superuser, or a BYPASSRLS role;
- the general Supabase service role;
- the table owner when that owner bypasses RLS;
- an application role shared with unrelated functions.

A broad owner turns a function defect into a database-wide privilege escalation. A dedicated NOLOGIN owner limits the blast radius.

## 3. SECURITY DEFINER versus SECURITY INVOKER

### Preferred candidate: SECURITY DEFINER with constrained owner

A SECURITY DEFINER function is a candidate only if all of the following can be proven on the target database:
1. Dedicated owner is NOLOGIN, non-superuser, NO-BYPASSRLS and not a Primary/shared table owner.
2. The function owner has only required privileges.
3. RLS behavior for that owner is explicit and tested. If FORCE ROW LEVEL SECURITY is required, confirm it is compatible with the actual policies and constraints.
4. Any policy granting the function owner access is narrowly scoped to the exact function's data needs and does not become a general cross-tenant read/write path.
5. Function source independently validates every tenant and scope boundary; RLS is defence in depth, not a substitute for authorization.
6. Direct authenticated table privileges remain revoked.

If the target platform cannot support a safe dedicated owner and explicit RLS behavior, do not weaken the model to make the function work. Reassess a SECURITY INVOKER design or a separately reviewed trusted server boundary.

### SECURITY INVOKER alternative

An invoker function avoids owner privilege elevation, but authenticated callers would need the underlying table privileges and RLS policies needed for every read/write. Direct writes could then become possible unless policies and grants are exceptionally precise. Do not grant broad table writes merely to make an invoker RPC operate.

No choice is finalized until target-database ownership, RLS and grant behavior is inspected and tested.

## 4. Function execution privileges

Proposed privilege posture after explicit approval:
- Revoke EXECUTE on the submit function from PUBLIC.
- Revoke EXECUTE from \`anon\`.
- Grant EXECUTE to \`authenticated\` only if the function is designed to run with an authenticated JWT context and its authorization derives from \`auth.uid()\`.
- Do not grant the function to general application roles or expose it through a generic dynamic dispatcher.
- No broad EXECUTE grant on a schema or all functions.
- Do not grant authenticated direct INSERT/UPDATE/DELETE on Primary order, line, idempotency, event, reservation, or permission tables.
- Read access is a separate permission/RLS design; submit permission does not imply order read permission.

Exact SQL grants are intentionally omitted pending target privilege preflight.

## 5. Function hardening requirements

Any future SECURITY DEFINER function must:
- use a fixed, minimal \`search_path\`, preferably \`pg_catalog\` only;
- schema-qualify every table, type, sequence, helper and function reference, including \`auth.uid()\`;
- avoid dynamic SQL; if unavoidable, use strict identifier allowlists and parameter binding;
- reject null actor and malformed input immediately;
- never accept actor, role, tenant, Company/Concern, Location, Depot, price, VAT, balance, stock, approval status, permission or reservation state from client payload;
- validate payload size, line count, UUID format, duplicate SKUs and exact Carton precision;
- generate Order Number and all snapshots on the server;
- write actor, tenant, action and timestamps from trusted database context;
- return stable, non-sensitive errors and never disclose another tenant's data;
- avoid logging secrets, tokens, raw payment credentials or unnecessary personal data;
- use a single database transaction and propagate failures so all writes roll back.

Do not use a mutable session variable or caller-set custom GUC as proof of identity or authorization. The authoritative actor is the verified JWT subject surfaced by \`auth.uid()\`.

## 6. Authorization helper boundaries

Future Primary-only helpers should be private implementation details, not general-purpose client APIs. Proposed logical separation:

1. \`primary_resolve_submit_context\`: resolve canonical Distributor/Location/tenant/DB Point/Depot and active identity context.
2. \`primary_check_submit_permission\`: verify tenant membership, verified operational assignment/scope and explicit \`primary.order.submit\` grant.
3. \`primary_calculate_order_amounts\`: derive SKU DP rates and applicable VAT rule, then calculate exact totals.
4. \`primary_claim_order_idempotency\`: claim or resolve actor/tenant/operation/key and compare server fingerprint.
5. \`primary_submit_order\`: orchestrate all validated steps and persist the atomic write set.

These names describe responsibilities only. They are not SQL signatures and must not be created as permissive public RPCs. Helpers should be non-executable by PUBLIC/anon/authenticated unless a separately justified internal grant is needed. Keep helper return values minimal.

Critical prerequisite: actual deployed role aliases, scope joins, Distributor tenant membership and readiness sources are unresolved. No helper implementation may guess them.

## 7. RLS and direct table access

- RLS remains enabled on every Primary-owned authoritative table.
- PUBLIC, anon and authenticated retain no direct write privileges.
- No broad client policy is introduced to compensate for a privileged function.
- If the dedicated function owner needs table access under RLS, define the narrowest explicit owner policy only after testing how SECURITY DEFINER, table ownership, FORCE RLS and function execution interact on the target platform.
- Shared Distributor, Location, SKU, Depot and tenant tables remain governed by their own canonical policies; Primary must not disable or bypass their RLS.
- Permission registry tables remain private. Grant management requires a separate, explicitly authorized audited RPC.
- Read/report policies are independent and must be separately scoped by tenant and approved visibility.

## 8. Audit and transaction consistency

Within the same transaction, record:
- actor from \`auth.uid()\`;
- canonical Company/Concern, Distributor and Location;
- operation version and idempotency identity (never credentials);
- resulting Order ID and server-generated Order Number;
- authoritative DP/VAT snapshots and calculated totals;
- explicit permission/grant reference used for authorization;
- timestamp and outcome.

Successful submit event and Order/Lines/idempotency completion must commit together. If audit insertion fails, submission fails and rolls back. Denied attempts may be recorded only through a protected audit path that does not leak tenant data and does not accidentally commit a partial Order.

Do not let clients supply event actor, grant reference, role snapshot or metadata that claims authorization.

## 9. Revocation and concurrency

Authorization must be revalidated in the submit transaction, not trusted from an earlier UI check. Membership, operational assignment, eligibility and grant revocation must have a defined serialization strategy.

Before implementation, decide whether relevant authorization rows are locked FOR SHARE / FOR UPDATE or checked under an agreed serializable/locking scheme. Concurrent revocation must not race into an unintended accepted submit. Document and test the intended linearization point.

The same principle applies to Distributor deactivation, tenant suspension and SKU deactivation. A stale cached readiness decision is not authority.

## 10. Required security test matrix

Run only against an isolated disposable database with the intended migration set and authenticated JWT claims.

### Caller and function boundary
- anon cannot execute submit RPC.
- authenticated can execute only after an explicit grant to the function.
- unauthenticated/null \`auth.uid()\` is rejected.
- client-supplied actor UUID, role, tenant, grant, Depot, price, VAT, balance, stock or status is ignored/rejected.
- no direct authenticated INSERT/UPDATE/DELETE on any authoritative Primary table.
- no PUBLIC function execution; no unsafe schema-wide EXECUTE grants.
- function owner cannot login, is not superuser/BYPASSRLS, and has no unrelated table/schema privileges.

### Tenant and operational authorization
- Distributor may submit only own canonical Distributor.
- SO limited to verified assigned DB Point.
- ASM limited to verified Area.
- RSM limited to verified Region.
- missing/inactive membership, assignment, grant, Distributor, Location, tenant or hierarchy denies.
- cross-tenant and cross-scope substitutions deny.
- multiple/ambiguous active assignments deny unless an approved resolver rule exists.
- expired/revoked/wrong-scope grant denies.
- no generic Admin/Finance bypass.
- concurrent grant/membership/assignment revocation has the documented result.

### RLS and privileged execution
- execute as anon, authenticated, function owner, table owner, service role and BYPASSRLS test principals where available.
- verify RLS and FORCE RLS behavior for every referenced table.
- verify SECURITY DEFINER owner cannot read or mutate unrelated tenant data through the function.
- verify trigger owner and event immutability cannot be bypassed through ordinary function calls.
- verify schema CREATE, object replacement and search_path poisoning are unavailable to untrusted roles.
- verify no dynamic SQL injection path.

### Atomic business behavior
- same idempotency key and payload creates one Order.
- same key and different payload conflicts.
- injected failure at every write boundary rolls back the complete transaction.
- financial and Depot gates remain hard-disabled until their authoritative sources and writer coordination are proven.
- server DP/VAT arithmetic and all snapshots match approved fixtures.

Record database version, migration set, function owner, grants, RLS mode, JWT role/subject, SQLSTATE and expected/actual outcome for every test.

## 11. Explicit blockers before executable code

1. Live target migration and schema state.
2. Distributor → Location → Company/Concern → DB Point → Depot mapping and Distributor membership provisioning.
3. Actual \`user_scope_assignments\` schema, role aliases, active assignment cardinality and hierarchy resolver.
4. Existing Admin permission semantics; no assumed bypass.
5. Actual PostgreSQL role ownership, default privileges, RLS/FORCE RLS and function execution behavior.
6. Authoritative financial ledger/payment source and every competing writer.
7. All Depot stock writers and common row-lock protocol.
8. Approved VAT configuration and DP inclusive/exclusive treatment.
9. Approved stock eligibility, FIFO/FEFO, expiry/quality-hold and allocation policy.
10. Disposable PostgreSQL tests for the exact target migration set.

## 12. Delivery boundary

This is a design document only. No function, role, grant, policy, migration, SQL test, live Supabase query, database mutation, UI change, deployment or release was performed. The existing V3 SQL remains in \`supabase/drafts\` and is not deployable. No tests are claimed as passed.
