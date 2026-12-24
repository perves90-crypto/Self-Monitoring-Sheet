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

# Phase 34 — Supply Chain Master Import UI Integration

## Scope
Connects the existing Excel template/upload/preview component to the Phase 33 RPCs. No migration is included in this phase and no production data is imported by the deployment.

## Browser workflow
1. Download the sample workbook and complete its four worksheets: Central Depots, Factories, Distributor Master and Role Assignments.
2. Upload the workbook for local worksheet/header/duplicate/required-field checks and preview.
3. Only an authenticated actor whose active Supply Chain role is Admin Department or Distribution Manager, with one explicit active Company + Concern context, can run server preflight.
4. Browser converts YES/NO flags to JSON booleans and calls supply_chain_master_import_preflight with explicit Company + Concern IDs. Tenant identity and actor authorization are independently verified by PostgreSQL.
5. Server errors are displayed and included in the downloadable validation report. A passing preflight exposes a separate final confirmation panel.
6. Final confirmation calls supply_chain_master_import_commit with a client-generated idempotency key. A failed network retry retains the same key for the same workbook; a new workbook resets it.
7. A successful receipt shows the created counts. The UI does not auto-import after upload or preflight.

## Authorization and data safety
- Master Data Import navigation and component are restricted to Admin Department and Distribution Manager. RPCs remain the authoritative authorization boundary.
- Company + Concern context comes from the existing authenticated membership resolver, not workbook cells or browser-supplied role claims.
- No Auth account creation, password setting, update/upsert, hard delete, stock, demand or ledger operation is added.
- Commit remains one atomic transaction. Existing records are not updated.
- The browser does not call the commit RPC until the user explicitly confirms the final import summary.

## Validation
- Unit tests cover workbook-to-RPC payload mapping and YES/NO boolean conversion.
- Standard Web Build and unit-test CI validate the integration.
- Production import remains a separate user action and is not performed during development, PR merge or deployment.
