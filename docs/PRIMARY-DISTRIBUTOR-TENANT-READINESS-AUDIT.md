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
- Returns one row per flagged Distributor.
- Lists stable Distributor/User/Location identifiers and issue codes.
- Checks tenant pair, membership, profile, operational scope, Supply Chain role, hierarchy and Depot consistency.
- Performs no DDL, DML, RPC calls, inserts, updates, deletes or automatic repairs.

It is not executed by this work. A separate summary query is included as a commented template. Before use, validate the exact deployed schema and run under a read-only database role.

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
