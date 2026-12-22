# Company Database Blueprint & Data Onboarding Plan

## Purpose

This is the canonical database plan for the Self Monitoring System. The application must use one connected relational Supabase database—not separate feature databases. The institution name and operational master data will be entered later through controlled Admin screens and validated Excel imports.

The system must be data-ready before the first bulk import. Adding company data later should be configuration/import work, not a new round of schema redesign.

## Where the database lives

- Provider: Supabase (PostgreSQL).
- Organization: Perves.
- Connected project: self-monitoring-sheet.
- Project ref: ezfgtfkdjcfhkblnmsxl.
- Supabase Dashboard: open the project, then use Table Editor to view rows, SQL Editor for reviewed SQL, Authentication for accounts, and Storage for private documents.
- GitHub repository migrations are the version-controlled source of schema changes. The live database is not automatically updated just because a migration is merged to GitHub.

## Database principles

1. One shared PostgreSQL database is the source of truth for the whole application.
2. Use UUID primary keys and foreign keys; do not join business records by display names.
3. Keep master data (company, org units, employees, SKUs, factories, depots, distributors) separate from transactions.
4. Record stock as immutable movements plus a derived balance. Do not use a client-edited number as the stock ledger.
5. Preserve batch, production date and expiry date from factory production through depot and distributor receipt.
6. Use database constraints, transactions, RPCs and RLS for integrity. Hiding a button is not authorization.
7. Every approval, rollback, edit, alternate-depot selection, stock movement and receipt must be auditable.
8. Use soft deactivation for master records with history. Never delete submitted demands or posted stock movements.
9. Imports must have Preview → Validate → Confirm → Import Result stages, duplicate detection, row-level errors and an import batch log. A preview must never write data.
10. Keep existing Sales Management tables and reports intact while adding Supply Chain tables.

## Existing connected database — verified inventory

The connected project already contains the core organization, employee, sales, target, calendar, permission and SKU tables, including:

- org_units, user_profiles, user_scope_assignments, role_permissions, team_directory
- sku_items
- daily_sales_entries, sales_entry_lines, sales_entry_reports, sales_entry_workflow_events, approval_events
- monthly_targets, reporting_cycles, work_calendar_days, sales_work_calendar-related tables
- audit_log, team_login_security, sales_entry_date_unlocks

The live organization hierarchy is Zone → Division → Region → ASM Area → DB Point → SO. The live database has 60 active SKUs and 10 employee profiles at the time of the last read-only audit.

The following Supply Chain foundation is not yet present in the live database and must be created through reviewed migrations: supply_chain_locations, supply_chain_role_assignments, supply_chain_demands, supply_chain_demand_lines, supply_chain_demand_events, supply_chain_distributors, factory/production tables, depot stock and dispatch tables, receipt tables and their RPCs.

The repository contains migration files for part of the feature, but its migration history is empty in the connected project. There are duplicate 0012 migration prefixes and a missing 0028 prefix. Do not run the entire folder blindly against the existing production database. First reconcile the migration history with the schema that is already present, then test on an isolated staging database and confirm a recoverable backup.

## Target data catalog

### A. Institution and system settings

| Table / entity | Purpose | Initial data needed |
|---|---|---|
| company_settings | Institution identity and global defaults | Legal/display name, logo, address, phone, timezone, currency, financial year |
| system_sequences | Safe numbering for DB codes, demands, challans and imports | Prefix, year rule, next number, padding |
| system_settings | Configurable workflow and operational defaults | Default unit, FEFO policy, document retention, approval settings |
| import_batches / import_row_errors | Traceable Excel imports | File name, uploader, counts, status, row errors |

### B. Organization and people (existing core; extend only where required)

| Existing entity | Purpose | Data to load/update |
|---|---|---|
| org_units | Company hierarchy | Zone, Division, Region, ASM Area, DB Point, SO |
| user_profiles | Employee identity | Employee ID, full name, phone, active status |
| user_scope_assignments | Role and scope | Employee login, role, assigned org unit |
| role_permissions | Module/action permissions | Admin-approved role permissions |
| team_directory | Employee directory and hierarchy display | Designation, manager, contact and assigned scope |
| supply_chain_role_assignments | Supply Chain-specific roles | Primary, ASM, RSM, Admin Department, Order Management, Finance, Distribution Manager, Depot |

Never create a second employee identity table. Supply Chain role assignments must refer to the same Auth user and employee profile.

### C. Product master

| Entity | Purpose | Required data |
|---|---|---|
| sku_items | Single central SKU master | SKU code, product name, category, subcategory, pack size, unit, pieces/carton, DP/TP rate, active flag |
| SKU aliases/barcodes (if needed) | Alternate codes used by factory/import systems | SKU, barcode/alias, source |

SKU is created once and referenced by all factories, depots, distributors, demand lines and stock movements. Do not create separate SKU lists per depot.

### D. Supply Chain locations and masters

| Entity | Purpose | Required data |
|---|---|---|
| supply_chain_locations | Common location identity for factories, depots and distributors | Type, code, name, active status |
| supply_chain_factories | Factory master | Factory code, name, address, contact, active |
| supply_chain_depots | Central Depot master | Depot code, name, address, active |
| supply_chain_distributors | Distributor/DB master | DB ID, DB name, DB type, DB code/Login ID, address, mobile, org mapping, permanent assigned depot |
| supply_chain_role_assignments | User-to-location/role mapping | User, role, org scope or assigned location |

DB Types (12): General Distributor; Commission Distributor; Wholesale Distributor; Export; Corporate; Chain Shop; Institutional Distributor; Sub-Distributor; E-commerce Distributor; Project & Tender Distributor; Exclusive Distributor; Regional Distributor.

Distributor mapping must include Division → Region → Area → DB Point Area, and one permanent/default Assigned Central Depot. The seven initial depot records are:
1. Jashore Central Depot — DEP-JSR
2. Mymensingh Central Depot — DEP-MYM
3. Chittagong Central Depot — DEP-CTG
4. Bogura Central Depot — DEP-BOG
5. Faridpur Central Depot — DEP-FAR
6. Rangpur Central Depot — DEP-RNG
7. Dhaka Warehouse Central Depot — DEP-DHK

These are master records to seed after the depot schema is deployed. Do not insert fake factories or distributor accounts. Every factory may send stock to every active depot; there is no fixed factory-to-depot pairing.

### E. Factory production and batch traceability

| Entity | Purpose | Key fields |
|---|---|---|
| supply_chain_batches | Batch identity | SKU, batch number, production date, expiry date |
| supply_chain_production_entries | Factory production input | Factory, category, subcategory, SKU, batch, cartons, production date, expiry date, actor |
| supply_chain_inventory_movements | Immutable stock ledger | Location, SKU, batch, movement type, signed quantity, source document, actor, timestamp |
| supply_chain_stock_balances | Current quantity by location/SKU/batch | Location, SKU, batch, on-hand, reserved, in-transit |

Production adds stock to the factory's batch-level stock. Corrections must be adjustment movements with reason and audit event, not direct balance edits.

### F. Factory → Depot transfers

| Entity | Purpose | Key fields |
|---|---|---|
| supply_chain_transfers | Transfer header | Unique Factory Challan No., source factory, destination depot, status, dispatched/received dates |
| supply_chain_transfer_lines | SKU/batch quantities | SKU, batch, cartons dispatched, accepted, short, rejected |
| supply_chain_transfer_events | Transfer history | Actor, action, reason, before/after state |

Factory dispatch reserves/reduces factory available stock and creates in-transit stock. Depot receipt is a separate action. Only accepted quantities increase depot stock. Partial, short and rejected receipt quantities remain visible and auditable. Duplicate receipt is blocked.

### G. Demand and approval

| Entity | Purpose | Key fields |
|---|---|---|
| supply_chain_demands | Demand header | Unique Demand No., Distributor, assigned depot, status, current role/user, idempotency key |
| supply_chain_demand_lines | Requested products | SKU, requested cartons, approved cartons, remarks |
| supply_chain_demand_payments | Bank/payment details | Bank, branch, deposit date, amount, reference |
| supply_chain_demand_documents | Private proof metadata | Storage path, file name, MIME type, uploader |
| supply_chain_demand_events | Immutable workflow history | Actor, role, from/to stage, recipient, reason, before/after |
| supply_chain_demand_versions | Optional full version snapshots | Demand version and editor |

Approval route: Distributor/authorized Primary → ASM → RSM → Admin Department → Order Management → Finance → Distribution Manager → Depot Delivery Pending.

Every pre-approval stage must support Rollback with a required reason and selection of a specific earlier recipient. The earliest rollback recipient is the assigned ASM; it must never be the Distributor/DB. Finance must re-verify whenever bank/payment details change. Submitted demands are cancelled/voided with history, never hard-deleted.

Distributor can only submit for its own mapped account and cannot select an alternate depot. Demand defaults to the permanent assigned depot.

### H. Alternate depot routing and depot fulfillment

| Entity | Purpose | Key fields |
|---|---|---|
| supply_chain_demand_routes | Per-demand depot routing | Original depot, selected alternate depot, reason, actor, timestamp |
| supply_chain_dispatches | One depot challan per dispatch | Unique challan base number, actual dispatch depot, Distributor Code, dispatch status |
| supply_chain_dispatch_lines | Batch-level dispatch | SKU, batch, quantity, FEFO allocation |
| supply_chain_dispatch_events | Dispatch history | Actor, action, reason, status |

Only Distribution Management may choose an alternate depot for a specific demand. It does not permanently change the Distributor's assigned depot. Display challan as CH-YYYY-000001 (DBCODE) while storing base challan number and Distributor Code separately.

Depot sees available quantity by batch. Default allocation is FEFO. If 100 cartons are approved and 60 are available, dispatch 60 and leave 40 pending. Multiple dispatch challans may fulfil one demand. If stock is unavailable, the demand remains pending.

### I. Distributor receipt and stock

| Entity | Purpose | Key fields |
|---|---|---|
| supply_chain_receipts | Receipt against an existing depot challan | Challan, Distributor, received by, received date |
| supply_chain_receipt_lines | SKU/batch receipt | Dispatched, received, short, damaged, reason |
| supply_chain_distributor_stock | Current Distributor stock by batch | Distributor, SKU, batch, quantity |
| supply_chain_distributor_statement | View/report over demand, challan and receipt events | Demand, depot, challan, SKU, dispatched, received, pending |

Distributor Receiving must show only pending challans for that Distributor. Manual challan entry is allowed only when it matches an existing dispatched challan addressed to the same Distributor. Duplicate receipt is blocked globally. Short/damaged quantities require reason and do not receive full stock credit. SO assistance must create a receipt attributed to the actual actor and cannot create a second receipt.

### J. Existing Sales Management

Do not replace or duplicate the current sales tables. Keep Daily Sales, Order Entry, Market Visit, Target & Achievement, SKU & Stock and Reports connected to the same organization, user and SKU masters. The Supply Chain inventory ledger is not a substitute for the existing sales-entry workflow; integrations must be explicit and transactional.

## Data import order

1. Confirm institution settings and financial/timezone defaults.
2. Validate organization hierarchy and employee directory.
3. Validate the central SKU master.
4. Import Factory Master.
5. Import the seven Central Depots.
6. Import Distributor Master and permanent depot mapping.
7. Assign Supply Chain roles and verify account provisioning.
8. Import opening factory/depot/distributor stock by SKU + batch + date, with a source document and approved opening-stock audit.
9. Begin production, factory challan, demand, depot dispatch and receipt transactions.

Imports must resolve references by stable codes, not row order or display names. A failed row must not partially create a linked account or stock movement. Provide a downloadable error report and allow corrected re-import using an idempotent import batch.

## Release gates before production activation

- Reconcile migration history with the already-existing live schema; resolve duplicate migration prefixes and missing sequence numbers.
- Confirm a recoverable backup and restore path.
- Apply all migrations to an isolated staging database first.
- Verify every foreign key, unique constraint, RLS policy, RPC grant and private Storage policy.
- Test the complete Factory → Depot → Demand → Approval → Dispatch → Distributor Receipt flow with test records.
- Test unauthorized users, duplicate submissions/receipts, partial receipt, short/damaged stock, alternate depot routing, rollback recipients and FEFO.
- Run existing Sales Management regression tests before enabling Supply Chain menus for production users.

## Important current limitation

This document defines the target data model and loading sequence. It does not claim that the absent Supply Chain tables have already been created in the live Supabase project. Production schema changes are a separate controlled deployment after staging and backup checks.
