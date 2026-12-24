# Phase 33 — Secure Supply Chain Master Data Import Backend

## Scope
Adds tenant-bound server-side preflight and atomic commit RPCs for the four workbook collections: depots, factories, distributors, and role assignments. This phase does not connect the browser upload component to the RPCs; a later UI integration phase must transform workbook rows into the documented JSON payload and show server results.

## RPCs
- `supply_chain_master_import_preflight(company_id, concern_id, payload)`: validates the authenticated actor's active membership and active primary Supply Chain role. Only `admin_department` and `distribution_manager` may preflight. Checks the seven required Central Depot names, tenant code collisions, active org-unit references, exact employee profile resolution, active Concern membership, role/location references, and one active primary assignment per employee in the workbook and target Concern.
- `supply_chain_master_import_commit(company_id, concern_id, payload, idempotency_key)`: repeats preflight inside the transaction, inserts all accepted rows atomically, and records an idempotent result. A repeated key with the same actor and payload returns the prior result; reuse with a different actor or payload fails.

## Payload shape
All collection keys are required arrays:
- `depots`: `code`, `name`, optional `address`, optional boolean `active`.
- `factories`: `code`, `name`, optional `address`, optional boolean `active`.
- `distributors`: `code`, `name`, `depot_code`, `db_point_area`, `db_id`, `address`, `mobile_number`, `login_id`, optional boolean `active`.
- `assignments`: `employee_id`, `role`, optional `org_unit_type`, `org_unit_code`, `location_code`, optional boolean `primary`, optional boolean `active`.

The browser must convert YES/NO flags to JSON booleans before calling RPCs. Company/Concern IDs must be explicit and the server independently verifies membership; never trust tenant IDs, actor IDs, approval flags, or role claims from the workbook.

## Data handling
- Adds JSONB `metadata` to Supply Chain locations for Distributor identity/address metadata without creating Auth users or setting passwords.
- Adds a tenant/type/case-insensitive location code unique index.
- Stores Distributor's permanent default Depot as `parent_location_id`; commit resolves only an active Depot in the same tenant.
- Stores DB Point Area as the matched active `org_units.id`; matching must resolve to exactly one active `db_point_area` name.
- Every Factory remains eligible to supply every Depot; no factory/depot routing restrictions are introduced.
- Role assignment employee IDs resolve to one active `user_profiles.employee_code` and an active membership in the exact Company + Concern.
- No hard delete, update/upsert, Auth provisioning, password operation, or legacy row mutation is performed.
- Import run receipts are RLS-enabled and inaccessible directly to client roles; only the two restricted RPCs can operate on them.

## Safety boundary
Migration application, frontend RPC integration, merge/deployment, and actual production import remain separate approval gates. The commit RPC is implemented but must not be called against production until the migration and a reviewed UI flow are approved.
