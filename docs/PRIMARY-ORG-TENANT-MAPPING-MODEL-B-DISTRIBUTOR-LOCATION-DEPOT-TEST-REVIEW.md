# Model B — Distributor, Canonical Location and Depot Contract Test Review

Date: 2026-12-27
Status: Disposable fixture SQL authored; not executed

Test: `supabase/tests/model_b_distributor_location_depot_tenant_contract.sql`

## Scope

This test is an isolated PostgreSQL contract fixture derived from the approved Model B rules and repository design review. It is not an application migration, does not alter public tables, and does not prove that the live Supabase schema currently has these constraints.

It covers:
- Distributor's Division → Region → ASM Area → DB Point chain.
- Exact Company/Concern ownership across every referenced organization unit.
- Distributor canonical Location points to the exact same DB Point.
- Distributor Location is active and has type `distributor`.
- Assigned Depot is a `depot`, active, and in the exact same Company/Concern.
- Cross-tenant Depot and canonical DB Point references fail closed.

## Test cases

| ID | Scenario | Expected |
|---|---|---|
| D01 | Valid same-tenant chain, canonical DB Point and active Depot | Accept |
| D02 | Assigned Depot belongs to another tenant | Reject by composite FK |
| D03 | Canonical DB Point belongs to another tenant | Reject by composite FK |
| D04 | Division/Region/Area parent chain is structurally inconsistent | Reject |
| D05 | Assigned Depot is inactive | Reject |
| D06 | Distributor Location does not point to the exact DB Point | Reject |

## Important boundaries

- This fixture models the required contract; it does not claim that existing Distributor tables use these exact column names or keys.
- Existing Supply Chain provisioning RPCs are not invoked or modified.
- No Distributor, Location, Depot, Company, Concern, or organization record was created in the application database.
- No legacy ownership was inferred or backfilled.
- No Primary Demand access or stock reservation was enabled.

## Next required verification

Before translating this contract into an application migration or provisioning v2:
1. Fetch and inspect the exact current Distributor, Location and Depot table definitions and all provisioning functions from the target branch.
2. Confirm the actual Distributor-to-Location and Distributor-to-DB Point canonical relationship.
3. Resolve whether assigned Depot must be same Concern; the current Model B design is fail-closed same-tenant.
4. Run this fixture and the complete application migration sequence in a disposable PostgreSQL database.
5. Add concurrent provisioning/idempotency and RLS/permission tests.

No disposable PostgreSQL execution has occurred. No staging or Production database was queried or changed.
