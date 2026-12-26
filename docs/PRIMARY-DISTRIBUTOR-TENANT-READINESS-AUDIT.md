# Primary Distributor Tenant Readiness Audit — Read-only Dry-run

Status: repository-side audit design and SQL review draft only. No live database was queried, no data was changed, and no tenant mapping was inferred.

## Purpose

Before Primary Demand enables Distributor order submission, verify that every canonical Distributor account is internally consistent across:
- Distributor master and linked Supply Chain Location.
- Company and Concern tenant pair.
- Active user tenant membership.
- Distributor operational DB Point scope.
- Supply Chain Distributor role assignment.
- Division → Region → Area → DB Point hierarchy.
- Assigned active Depot in the same tenant.
- Active user profile.

This is a readiness gate, not a repair tool. Any missing or mismatched value must be resolved from an approved source and audited; never infer tenant identity from DB name/code, region, login ID or profile.

## Repository schema basis

The design uses fields present in the reviewed source migrations:
- `supply_chain_distributors`: `user_id`, `location_id`, `division_unit_id`, `region_unit_id`, `area_unit_id`, `db_point_area_unit_id`, `assigned_depot_location_id`, `is_active`.
- `supply_chain_locations`: tenant pair, location type, active flag and org unit ID after Phase 31B.
- `user_concern_memberships`: user, company, concern, role key and active flag.
- `user_scope_assignments`: operational role, org unit, active flag.
- `supply_chain_role_assignments`: tenant pair, role key, location, primary and active flags after Phase 31B.
- `companies`, `concerns`, `user_profiles`, and `org_units`.

The SQL draft assumes Phase 31B's tenant columns exist. If they do not, stop; do not alter schema to make the audit run. Confirm actual migration state first.

## Read-only SQL artifact

`supabase/drafts/primary-distributor-tenant-readiness-dry-run.sql` is a SELECT-only review draft. It:
- Returns one row per canonical Distributor, including READY rows, so the denominator and readiness counts are visible in the same query result.
- Lists stable Distributor/User/Location identifiers, READY/BLOCKED result, issue codes, and windowed total/ready/blocked counts.
- Checks tenant pair, membership, profile, operational scope, Supply Chain role, hierarchy and Depot consistency.
- Performs no DDL, DML, RPC calls, inserts, updates, deletes or automatic repairs.

It is not executed by this work. The result includes complete evaluated Distributor rows and windowed total/ready/blocked counts. A zero-row result still requires independent confirmation that the canonical Distributor population is genuinely empty. Before use, validate the exact deployed schema and run under a read-only database role.

## Issue code interpretation

| Issue code | Meaning |
|---|---|
| `TENANT_PAIR_MISSING` | Location has no Company or Concern identity |
| `CONCERN_MISSING_OR_COMPANY_MISMATCH` | Concern is absent or belongs to another Company |
| `NO_ACTIVE_TENANT_MEMBERSHIP` | User has no active tenant membership |
| `NO_MEMBERSHIP_FOR_DISTRIBUTOR_TENANT` | Active membership does not match Location tenant |
| `DISTRIBUTOR_OPERATIONAL_SCOPE_MISSING` | No active Distributor scope at canonical DB Point |
| `DISTRIBUTOR_SUPPLY_CHAIN_ROLE_MISSING` | No matching active primary Distributor role assignment |
| `*_HIERARCHY_INVALID` | Stored organization path does not match active parent chain |
| `ASSIGNED_DEPOT_TENANT_MISMATCH` | Depot is not in the Distributor's Company/Concern |

Other issue codes are self-descriptive and retained in the SQL output.

## Readiness decision

- **READY:** no issue codes and every required entity is active and consistent.
- **BLOCKED:** one or more issue codes; Primary Distributor submission must remain unavailable.
- **REVIEW REQUIRED:** schema/migration state cannot be established, or source mappings are ambiguous. Do not run the SQL or mark accounts ready.

Do not count an account as ready merely because the SQL query returns no rows if the migration prerequisite or schema validation has not been established.

## Execution and approval boundary

1. Confirm deployed migration state from an authorized read-only Supabase session.
2. Compare live column definitions and constraints with the source migrations.
3. Validate the SQL draft against that exact schema in a non-production read-only environment.
4. Review flagged records with the data owner and record approved mapping evidence.
5. Re-run after separately approved corrections; require zero unresolved issues.
6. Keep Primary Submit permission disabled until readiness and the separate provisioning correction are approved.

No live Supabase inspection, SQL execution, migration, backfill, Supply Chain provisioning change, Primary permission grant, or production deployment is part of this commit.


## Repository schema review update (2026-12-26)

The draft was compared with the repository source migrations for the referenced tables:
- `0001_initial_schema.sql`: `org_units`, `user_profiles`, and the base `user_scope_assignments` columns.
- `0013_allow_division_org_unit.sql`: Division hierarchy type and parent chain.
- `0030_admin_distribution_setup.sql` and `0031_distributor_auto_code_common_password.sql`: Distributor master, DB Point/Depot mapping, Distributor operational scope and provisioning inserts.
- `20261223100000_concern_tenant_and_password_isolation.sql`: Company, Concern and user tenant membership.
- `0029_supply_chain_demand_workflow.sql` and `20261224170000_depot_inventory_foundation.sql`: Supply Chain Location and role assignment structure.
- `20261224211500_phase31b_supply_chain_tenant_enforcement.sql`: tenant columns expected by this audit.

The query was hardened to:
- Return every Distributor, not only exceptions.
- Include total evaluated, READY and BLOCKED counts in the same snapshot result.
- Detect extra active Distributor operational scopes, not merely absence of the exact expected scope.
- Detect active primary Distributor role assignments that do not match the canonical Distributor Location/tenant.
- Use explicit inner aliases in the membership aggregate for readability.

Important limitation: this is a repository-source comparison, not a live Supabase schema verification. Phase 31B remains a candidate migration in the reviewed source and explicitly aborts when legacy Supply Chain rows exist. Until live applied migration state and exact columns are confirmed, the global result remains REVIEW REQUIRED and the audit must not be executed against production. The SQL draft has not been run or syntax-tested against PostgreSQL.
