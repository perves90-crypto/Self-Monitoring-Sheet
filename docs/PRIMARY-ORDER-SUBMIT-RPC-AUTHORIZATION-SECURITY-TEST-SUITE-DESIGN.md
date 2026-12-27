# Primary Order Submit RPC — Authorization & Security Test Suite Design

Status: TEST IMPLEMENTATION SPECIFICATION ONLY. The submit RPC and authorization helpers do not exist yet. This document defines how to build the executable disposable-database suite after the exact schema and function contract are approved. It is not runnable SQL and is not a Production test instruction.

## 1. Objective and scope

Build an executable PostgreSQL/pgTAP suite for the future Primary-only \`primary_submit_order\` RPC and its private authorization helpers.

The suite must prove:
- actor identity comes from authenticated JWT context (\`auth.uid()\`), not request payload;
- only the four approved submitter classes can submit within their own canonical scope: Distributor, SO, ASM, RSM;
- missing, inactive, ambiguous, stale, cross-tenant or out-of-scope identity/permission data fails closed;
- generic Admin/Finance labels do not grant submit authority;
- authenticated clients cannot write authoritative Primary tables or permission registry tables directly;
- SECURITY DEFINER owner, RLS, function grants and search_path are least-privilege;
- failed authorization leaves no Order, Line, Idempotency completion, reservation or success event;
- concurrent revocation/deactivation follows the documented transaction linearization rule.

This suite does not test approval, invoice, delivery, collection, payment verification, financial reservation or Depot reservation authorization as allowed operations. Those permissions remain unapproved.

## 2. Test environment and safety gate

Run only in a freshly created, local disposable PostgreSQL database. Never run against Production, shared staging, a shared Supabase project or a database containing business data.

Preconditions:
1. Record PostgreSQL major/minor version and exact migration commit/set.
2. Apply the reviewed baseline migrations and Primary draft only in the disposable database after separate approval.
3. Install pgTAP and required extensions from the same supported baseline.
4. Seed synthetic company, concern, Location, Distributor, DB Point hierarchy, Depot, users, memberships, operational assignments, permission grants and SKUs. Do not copy live customer/payment data.
5. Use distinct synthetic users for Distributor, SO, ASM, RSM, unrelated employee, Admin-labelled user, Finance-labelled user, anon and function owner.
6. Verify all fixture tenant and hierarchy relationships before running tests.
7. Use actual PostgREST/Supabase JWT claim context and the real database roles. A test that merely calls a helper as a superuser does not prove client authorization.
8. Destroy the disposable database after evidence capture.

The suite must abort if the target is not local and the database name does not match the explicit disposable prefix. The runner must not infer safety from a caller-supplied label alone: verify \`inet_server_addr()\`, \`current_database()\`, current role and connection identity.

## 3. Fixture topology

Create two independent tenants (A and B), with:
- one active Distributor and linked active Distributor Location per tenant;
- distinct DB Points and Area/Region ancestors;
- an active same-tenant Depot per eligible Distributor;
- one Distributor login per Distributor;
- one SO assigned only to Tenant A / DB Point A1;
- one ASM assigned only to Area A;
- one RSM assigned only to Region A;
- one unrelated employee assigned to Tenant B;
- one Admin-labelled and one Finance-labelled actor with no explicit Primary submit grant;
- active and inactive SKU rows in each tenant context where the SKU master is tenant-aware;
- permission grants scoped at Distributor, DB Point, Area and Region levels;
- revoked, expired, inactive, wrong-tenant and wrong-scope grant fixtures.

Use fixed documented synthetic UUIDs or generated IDs captured in a fixture manifest. Do not hard-code production UUIDs. Each test must run inside a transaction or a disposable schema that is removed after the suite.

## 4. Authentication simulation contract

The executable suite must use the same JWT claim mechanism as the target Supabase/PostgREST version. Before authoring executable setup SQL, inspect the installed \`auth.uid()\` implementation and supported request claim GUCs.

For a supported Supabase test harness, the intended pattern is conceptually:
- set the request JWT subject to the synthetic actor UUID;
- set the request JWT role to \`authenticated\` or \`anon\`;
- set role to the actual database role used by the API;
- invoke the RPC as that role;
- reset role and claim context between actors.

Do not treat \`SET LOCAL ROLE\` alone as proof of JWT identity. Do not trust a caller-set custom variable other than the verified JWT claim path consumed by \`auth.uid()\`. Record the exact claims and role for each test.

## 5. Executable test layers

### Layer A — catalog and privilege assertions

Use pg_catalog/information_schema assertions to prove:
- submit RPC exists with exactly the reviewed signature;
- function is not SECURITY INVOKER/DEFINER contrary to the approved design;
- function owner is the dedicated expected role;
- owner is NOLOGIN, non-superuser, NO-BYPASSRLS and has no unexpected role memberships;
- function configuration pins the approved safe search_path;
- PUBLIC and anon have no EXECUTE;
- authenticated has EXECUTE only on the approved submit entry point;
- private helpers are not client-executable;
- no schema-wide EXECUTE grant exists that exposes helpers;
- all Primary authoritative tables have RLS enabled;
- authenticated and anon have no direct INSERT/UPDATE/DELETE on Primary order, idempotency, event, reservation and permission tables;
- no unexpected table owner or BYPASSRLS path can access unrelated tenant data;
- permission grant event protections and append-only triggers exist.

Every expected object name and signature must be read from the final reviewed migration, not guessed in this design document.

### Layer B — allow cases

Each allow case must submit a minimal valid synthetic Order through the public RPC and assert exactly one persisted Order, the expected Distributor/tenant identity, server-derived submitter, server DP snapshots, one submitted event and one completed idempotency result.

| ID | Actor | Target | Required evidence |
|---|---|---|---|
| ALLOW-01 | Distributor user | Own canonical Distributor | Exact user_id link, active membership, active Distributor/Location/Depot, explicit own-Distributor grant |
| ALLOW-02 | SO | Distributor DB Point in assigned DB Point scope | Verified active SO alias, one active assignment, hierarchy match, explicit grant |
| ALLOW-03 | ASM | Distributor DB Point in assigned Area | Verified Area ancestry and explicit grant |
| ALLOW-04 | RSM | Distributor DB Point in assigned Region | Verified Region ancestry and explicit grant |

A positive test is not valid if it inserts rows directly instead of invoking the submit RPC.

### Layer C — deny cases

Each deny case must call the public RPC as the synthetic actor and assert a stable denial result/SQLSTATE plus zero new business rows.

| ID | Negative condition |
|---|---|
| DENY-01 | Null or absent authenticated actor |
| DENY-02 | Forged actor UUID in payload |
| DENY-03 | Forged role label (e.g. RSM) without active server assignment |
| DENY-04 | Distributor submits for another Distributor |
| DENY-05 | Missing/inactive tenant membership |
| DENY-06 | Missing/inactive Distributor or linked Location |
| DENY-07 | Wrong Location type or cross-tenant Location |
| DENY-08 | Distributor DB Point differs from canonical Location org_unit_id |
| DENY-09 | Missing, inactive, wrong-tenant or wrong-type Depot |
| DENY-10 | SO target outside assigned DB Point scope |
| DENY-11 | ASM target outside assigned Area |
| DENY-12 | RSM target outside assigned Region |
| DENY-13 | Unknown or ambiguous operational role alias |
| DENY-14 | Multiple conflicting active operational assignments |
| DENY-15 | Stale/deactivated assignment or membership |
| DENY-16 | Missing, inactive, expired, revoked or wrong-tenant grant |
| DENY-17 | Grant scope does not contain target Distributor DB Point |
| DENY-18 | Generic Admin label without explicit Primary submit grant |
| DENY-19 | Generic Finance label without explicit Primary submit grant |
| DENY-20 | Cross-tenant SKU, order, Location, Depot or reservation reference |
| DENY-21 | Client attempts to provide or override Company/Concern/Location/Depot |
| DENY-22 | Client attempts to provide or override DP Rate, VAT, total, balance or stock |
| DENY-23 | Inactive SKU, invalid quantity, duplicate SKU line or excess Carton precision |
| DENY-24 | Prerequisite tenant mapping or Distributor membership is incomplete |
| DENY-25 | Direct authenticated INSERT/UPDATE/DELETE on authoritative Primary tables |
| DENY-26 | Direct authenticated permission grant creation/activation/revocation |
| DENY-27 | anon attempts to execute the submit RPC |
| DENY-28 | Caller tries to invoke a private authorization helper directly |

Do not assert a particular SQLSTATE until the RPC's stable error contract is finalized. Test both the machine-readable denial code and absence of side effects.

### Layer D — idempotency and atomicity

- Same actor/tenant/key + same normalized payload: one Order; retry returns same Order ID.
- Same actor/tenant/key + different payload: conflict; no second Order.
- Different actor with same key: separate identity namespace; no cross-actor result disclosure.
- Different tenant with same key: no cross-tenant result disclosure.
- Owner transaction abort before commit: no idempotency claim or business rows remain.
- Injected failure after Order header, each line, reservation, event and idempotency completion: entire transaction rolls back.
- Completed idempotency fingerprint/result cannot be updated or deleted.
- Client cannot forge the submitter, event actor, Order status, Order number, DP snapshot or VAT provenance.

### Layer E — concurrency and revocation

Use two independent database sessions and deterministic barriers, not timing sleeps alone.

1. Same-key/same-payload concurrent submit: exactly one Order; both calls resolve to the same Order ID.
2. Same-key/different-payload concurrent submit: one winner; other receives conflict.
3. Permission revocation concurrent with submit: outcome must match the approved serialization point; no stale grant is used after a revocation that wins the lock order.
4. Membership deactivation concurrent with submit: same defined linearization rule.
5. Assignment/scope change concurrent with submit: target is checked against locked/current assignment.
6. Distributor/Location deactivation concurrent with submit: no submit can commit using a stale active mapping.

Financial capacity and Depot stock contention tests are a separate release gate and must not be represented as passed by authorization tests.

## 6. Side-effect assertion helper

Every negative test should snapshot counts for the target actor/tenant/request before the call and assert after the expected denial:
- no new \`primary_orders\`;
- no new \`primary_order_lines\`;
- no completed \`primary_order_idempotency\` result;
- no \`primary_order_events\` submitted event;
- no stock reservation;
- no financial reservation/payment allocation.

The fixture harness may record a test-run ID in an isolated test schema, but must not add test-only columns or weaken production constraints. Ensure the count checks are scoped to the exact synthetic actor, tenant and run ID.

## 7. pgTAP organization and expected output

Once the actual function signature and schema are frozen, organize the suite as:
- \`primary_submit_catalog.sql\`
- \`primary_submit_allow.sql\`
- \`primary_submit_deny.sql\`
- \`primary_submit_idempotency_atomicity.sql\`
- \`primary_submit_concurrency.sql\`
- \`primary_submit_privilege_matrix.sql\`

Use pgTAP assertions such as \`has_function\`, \`function_privs_are\`, \`has_table_privilege\`-equivalent catalog checks, \`throws_ok\`/stable denial assertions and row-count assertions. The exact pgTAP API must match the installed extension version.

Each file must emit a planned assertion count and finish with \`finish()\`. The runner must use \`psql -v ON_ERROR_STOP=1\` or the approved pgTAP runner and fail the build on any failed assertion.

## 8. Evidence artifact

For every run, save:
- Git commit SHA and exact migration filenames/checksums;
- PostgreSQL and pgTAP versions;
- database host classification and disposable database name;
- function signature, owner, security mode, search_path and ACL snapshot;
- fixture manifest with synthetic IDs;
- test ID, actor UUID, JWT role, target Distributor, expected outcome, actual outcome, SQLSTATE and side-effect counts;
- concurrency session logs and final persisted row counts;
- final pgTAP summary and runner exit code.

Redact credentials, JWTs and payment data. Evidence must not contain secrets.

## 9. Stop conditions

Stop before executing if:
- the submit RPC or helper signature differs from the approved contract;
- exact target DDL/migration state is unknown;
- any fixture references a non-synthetic/shared/Production row;
- database is not verified local disposable;
- pgTAP/auth extension version is unknown;
- owner has superuser/BYPASSRLS or unexpected memberships;
- RLS or direct table grants differ from the reviewed model;
- any prerequisite authorization source is ambiguous;
- the test runner can touch a non-disposable database.

A failed precondition is a blocked test, not a passed test.

## 10. Current status

- This document is a test implementation specification; it is not executable SQL.
- The Primary Submit RPC and authorization helpers are not implemented.
- No test fixtures were created and no test was executed.
- No PostgreSQL parser, pgTAP, Supabase query, migration, RLS change, grant, deployment or Production operation occurred.
- Financial and Depot stock reservation gates remain separate and unresolved.
