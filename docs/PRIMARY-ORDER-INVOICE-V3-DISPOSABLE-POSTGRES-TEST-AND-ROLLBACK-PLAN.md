# Primary Order / Invoice V3 — Disposable PostgreSQL Test Contract & Rollback Plan

## 1. Purpose and boundary

This document defines how to validate `supabase/drafts/primary-demand-order-invoice-foundation-v3.sql` in an isolated, disposable PostgreSQL environment that matches the intended Supabase PostgreSQL major version and relevant extensions.

This is a test plan, not an executable migration, not a claim that PostgreSQL tests have passed, and not permission to access or change any Supabase project. The V3 file must remain under `supabase/drafts/`.

## 2. Mandatory environment safety gates

Before creating the disposable database, record:

- PostgreSQL server version and major version.
- Supabase local/remote compatibility target and enabled extensions used by the baseline schema (at minimum verify `pgcrypto`/UUID generation availability).
- Baseline migration commit and exact migration versions applied.
- Test database name, host classification (local/container only), and creation timestamp.
- Confirmation that no Production, staging, or user-data connection string is loaded into the test shell.

Use a fresh local PostgreSQL container or an isolated disposable database created solely for this test. Do not point the test runner at the linked Supabase project. Do not copy production credentials or unredacted personal/business data. If an exact sanitized schema snapshot is unavailable, the result is a syntax/isolated-object test only and must not be reported as target-schema compatibility.

Stop if the host, database name, connection target, or baseline schema cannot be positively identified as disposable.

## 3. Baseline construction

1. Create a fresh disposable database with the target PostgreSQL major version.
2. Install only the extensions required by the repository baseline; record each extension and version.
3. Apply the repository's prerequisite shared-schema migrations to this database in their documented order, excluding unrelated migrations that require live external services or secrets.
4. Use synthetic fixtures only for Company, Concern, Distributor, Location, SKU and Auth identity references. Do not invent a schema substitute and then claim it proves the real target schema.
5. Capture the pre-test catalog inventory using the read-only query set in `primary-order-migration-read-only-preflight.sql`.
6. Confirm there are no pre-existing `primary_*` objects that would cause name collisions, or document why the test is a repeatability/conflict test.

## 4. V3 application test

Run the V3 draft only against the disposable database, using a client that stops on the first SQL error (for example, `psql -v ON_ERROR_STOP=1`). Capture the complete output and exit code.

Required checks:

- Script parses and completes without syntax, missing relation, missing column, unsupported feature, or constraint creation errors.
- All seven tables are present with expected column types and constraints.
- Every composite foreign key has the intended referenced key and matching column order/types.
- All six trigger functions exist and are attached to the intended tables/events.
- RLS is enabled on all seven tables.
- PUBLIC, anon and authenticated have no direct table privileges granted by this draft.
- Trigger functions have the expected owner and EXECUTE privilege posture; explicitly test whether trigger execution still works for permitted DML and whether direct invocation is denied.
- The resulting catalog matches the V3 design and does not create/alter any Supply Chain, Distributor, Depot, SKU or other shared source objects.

Do not use a successful SQL exit code alone as proof of security or business correctness.

## 4A. Automated post-apply catalog assertions

After the V3 draft has been applied successfully to the disposable database, run:

```sh
psql "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/primary-order-invoice-v3-catalog-assertions.sql
```

The test script is read-only. It asserts the seven expected Primary tables, six trigger functions, eight triggers, the named V3 constraints, RLS enabled on every Primary table, and absence of direct table/function privileges for PUBLIC, anon and authenticated (when those Supabase roles exist).

This catalog assertion script does NOT insert synthetic fixtures and does NOT exercise actual FK/CHECK/trigger behavior. It is a first automated gate only. The positive/negative fixture tests, transaction atomicity, the two-session idempotency probe and runtime privilege tests remain separate required work.

Never set `DISPOSABLE_DATABASE_URL` to a linked Supabase or Production connection.

## 5. Positive and negative constraint tests

Use isolated transactions and synthetic rows. Roll each fixture transaction back after its assertions, unless the test specifically requires a committed record for a subsequent test.

### Positive cases

- Valid order header with a valid Company/Concern pair and a valid Distributor/Location reference under the fixture's agreed schema.
- Valid order line whose tenant, Distributor, Location, Order and SKU all match its parent.
- Valid invoice linked to the exact order and same tenant/Distributor/Location.
- Valid invoice line linked to the exact invoice and exact source order line with matching SKU.
- Idempotency row in processing state, then a valid processing-to-completed transition bound to the same actor/tenant/order.

### Negative cases — each must fail

- Concern from a different Company.
- Order line with a different tenant, Distributor, Location, Order or SKU.
- Invoice with a different source Order, tenant, Distributor or Location.
- Invoice line whose source order line belongs to another order or SKU.
- Invoice line whose invoice belongs to a different order.
- Invalid currency, negative amount, zero/negative quantity or quantity precision beyond three decimals.
- Applicable VAT with missing rule provenance, NULL rate, invalid rate or missing treatment.
- Non-applicable VAT with non-zero VAT amount or non-null provenance.
- Idempotency fingerprint not exactly 64 lowercase hexadecimal characters.
- Reuse of the same idempotency identity with a conflicting request fingerprint (the uniqueness collision must be handled by the future RPC; the schema alone does not implement response semantics).
- Mutation/deletion of order/invoice commercial snapshots, lines, events or completed idempotency records.
- Any invoice approval status/approver/timestamp transition while approval is frozen.

For each negative test, record the exact SQLSTATE/message and confirm no partial fixture rows remain.

## 6. Trigger and transaction tests

- Confirm append-only event triggers reject UPDATE and DELETE.
- Confirm order/invoice line immutability triggers reject UPDATE and DELETE.
- Confirm invoice snapshot guard permits only intended non-commercial metadata changes and rejects commercial snapshot changes.
- Confirm idempotency guard permits only processing-to-completed with a result order and completion timestamp.
- Confirm a transaction that fails after creating some test rows leaves no partial order/invoice/event/idempotency records after rollback.
- Confirm the draft does not accidentally create any approval workflow or allow approval metadata changes.

Note: V3 does not yet implement the trusted submit RPC, event/row atomic orchestration, amount arithmetic, stock reservation, financial reservation, or a full invoice state machine. These must not be marked as tested by this contract.


## 6A. Atomicity and two-session idempotency probe

The fixture script additionally forces a child-row FK failure after inserting a synthetic Primary Order header inside a PL/pgSQL exception subtransaction. It asserts that the earlier header is absent after the failed child write. This tests PostgreSQL subtransaction rollback behavior for that synthetic write sequence; it does not prove a future submit RPC is correctly implemented.

The disposable runner also launches two independent psql sessions against the same tenant, actor, operation and generated idempotency key. A committed two-session barrier ensures both sessions reach the insert attempt. Both use the exact V3 unique identity with ON CONFLICT DO NOTHING. Acceptance for this limited probe is:
- both sessions register and complete;
- exactly one session records that it inserted the idempotency row;
- exactly one matching idempotency row exists.

The concurrency harness uses a disposable-only primary_v3_test_harness schema. Harness barrier/result rows are cleaned after a successful run. The immutable idempotency test row remains until the entire disposable database/container is destroyed.

**Important limit:** V3 has no trusted Order Submit RPC. This probe demonstrates uniqueness arbitration for the idempotency row only. It does not prove exactly-once Order creation, request replay response, same-key/different-payload conflict response, concurrent credit/advance-balance reservation, Depot stock reservation, or cross-process atomic Order + Lines + Events writes. Those require the future trusted submit transaction and its own integration/concurrency tests.

## 7. RLS and privilege test matrix

Test using separate database roles that accurately model the intended Supabase roles, not only the database owner:

- `anon`: no direct access to Primary tables and no direct trigger-function invocation.
- `authenticated`: no direct Primary table SELECT/INSERT/UPDATE/DELETE under this foundation draft; no direct trigger-function invocation.
- Migration/table owner: catalog and DDL access as expected; document that owner-level access is privileged and can bypass ordinary RLS unless FORCE ROW LEVEL SECURITY is used.
- Service role/BYPASSRLS-equivalent: record actual bypass behavior and ensure no assumption that RLS protects against it.
- A non-owner role performing permitted fixture DML through the eventual trusted RPC is OUT OF SCOPE until that RPC exists.

Do not add FORCE ROW LEVEL SECURITY or change object owners as part of this test. Record findings for a separately reviewed security change.

## 8. Rollback and cleanup plan

V3 contains its own transaction wrapper and is a foundation draft. Do not treat a manual reverse-DDL script as a safe rollback.

For the disposable test:
1. Save logs and catalog snapshots outside the database.
2. If the V3 transaction fails, confirm PostgreSQL reports the transaction aborted/rolled back and inspect for any surviving V3 objects.
3. If it succeeds, export the test evidence, then destroy the entire disposable database/container and its volume.
4. Recreate a fresh disposable database before any repeat run; do not manually drop individual objects and reuse a partially tested database.
5. Verify the disposable database/container and volume are removed. Retain only sanitized logs and test results.

For any accidental execution against a non-disposable environment:
- Stop all further writes and do not attempt improvised DROP/rollback commands.
- Record the target project, command, time, migration history and observed object state.
- Escalate for an explicit, reviewed recovery plan. Prefer a reviewed forward-fix when data may exist; never assume destructive rollback is safe.

## 9. Evidence and acceptance record

The test report must include:

- Environment identity and proof it was disposable.
- PostgreSQL version, extensions and baseline migration set.
- Exact V3 file SHA tested.
- Command used, start/end time, exit code and complete sanitized logs.
- Positive/negative test result for every case above.
- Catalog snapshots before/after.
- RLS, owner, function owner and role privilege results.
- Cleanup verification.
- Open defects and deviations.

Acceptance is limited to the exact environment and file SHA tested. A disposable test does not establish live Supabase schema compatibility, correct Distributor business data, financial reconciliation, stock-writer coordination, or authorization correctness.

## 10. Current gate

**NOT RUN.** Test scripts and the two-session harness are authored but have not been executed. No disposable PostgreSQL database has been created, no PostgreSQL parser or migration test has been executed, and no Supabase project has been queried or changed. No Production migration or deployment is authorized by this document.
