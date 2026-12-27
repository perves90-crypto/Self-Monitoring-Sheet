# Model B Distributor Auth Recovery — Disposable Test Runbook

Status: instructions only. The SQL fixture has not been executed.

## Safety boundary
- Use a throwaway PostgreSQL database only.
- Do not run against production, staging, or the connected Supabase project.
- The SQL creates only the isolated `model_b_auth_recovery` schema and rolls it back at the end.
- It does not call Supabase Auth, create/delete users, or alter application tables.
- It is a contract fixture, not a test of the deployed Edge Function.

## Files
- Contract SQL: `supabase/tests/model_b_distributor_auth_recovery_contract.sql`
- Design: `docs/PRIMARY-ORG-TENANT-MAPPING-MODEL-B-DISTRIBUTOR-AUTH-FAILURE-RECOVERY-DESIGN.md`

## Run
1. Provision a disposable PostgreSQL database with a supported PostgreSQL version.
2. Connect with a role permitted to create schemas and tables in that disposable database.
3. Run the full SQL file with stop-on-error enabled, for example:
   `psql -v ON_ERROR_STOP=1 -f supabase/tests/model_b_distributor_auth_recovery_contract.sql`
4. Confirm the command exits successfully. The script uses assertions and raises an error if a contract check fails.
5. Confirm the final transaction is rolled back and the `model_b_auth_recovery` schema does not persist.

## Contract cases
- R01 exact idempotent request lookup.
- R02 duplicate actor/tenant/key with different payload cannot create a second request.
- R03 unknown Auth outcome remains in reconciliation state.
- R04 reconciled Auth ID binds to the original request.
- R05 one Auth ID cannot bind to two requests.
- R06 simulated database failure leaves no partial Distributor record.
- R07 retry reuses the same Auth ID and atomically creates the application-side records in the fixture.
- R08 completed retry resolves to exactly one Distributor.

## Important limitations
This fixture does not exercise:
- Supabase Auth Admin API, network timeouts, or actual Auth user creation/deletion;
- real two-session concurrency;
- deployed Edge Function code or service-role isolation;
- actual Model B schema, RLS, membership/scope policies, or Distributor provisioning RPC;
- Auth identity quarantine or manual operator tooling;
- production audit and retention policies.

A separate isolated Supabase project is required for Auth integration tests. Simulate lost createUser responses and lost final HTTP responses there, using disposable identities only. Never infer from this SQL fixture that those external Auth behaviors have passed.

## Next engineering gate
Before modifying the current `distribution-setup` Edge Function, review the real Distributor provisioning RPC and deployed schema, approve the membership/role policy, and implement a durable idempotency request store plus reconciliation procedure. Do not add automatic Auth deletion as a generic failure handler.
