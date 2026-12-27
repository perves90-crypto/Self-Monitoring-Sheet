# Primary Demand / DB Order System — RLS & Authorization Specification

Date: 2026-12-26  
Branch: `feature/ims-reminder-voice-alert`  
Status: design specification only. No migration applied, no production data changed, and no order UI enabled.

## 1. Non-negotiable isolation boundary

Primary Demand is a new standalone system. It must not read/write or reuse the Supply Chain Demand workflow as its order engine. In particular, do not attach Primary policies to `supply_chain_demands`, `supply_chain_demand_lines`, `supply_chain_demand_events`, Supply Chain RPCs, or `supply_chain_role_assignments`.

Permitted shared read-only master sources are the existing Distributor/Location master, organization hierarchy, operational employee scope assignments, Company/Concern directory and membership, and active SKU master. SKU price is read from `sku_items.dp_rate` only. No stock ledger is a financial ledger.

## 2. Verified identity facts and authorization implications

The current tenant migration defines `user_concern_memberships` with:
- `user_id`, `company_id`, `concern_id`, `role_key`, `is_primary`, `is_active`;
- membership role values are `platform_super_admin`, `company_admin`, `concern_admin`, `member`;
- a composite FK ensures the selected Concern belongs to the selected Company.

These are tenant-membership labels, not operational RSM/ASM/SO roles. Never infer an employee's operational role from `user_concern_memberships.role_key`.

Operational employee roles and hierarchy come from `user_scope_assignments` and `org_units`. Existing observed role spellings include `so`/`sales_officer`, `asm`, `rsm`/`region_manager`, and admin variants. The production role mapping must be normalized from the live schema and data before a migration is authored; do not hardcode an unverified subset.

Distributor identity is represented in the shared Distributor master and linked location/DB Point. The exact live distributor/location column and FK definitions must be re-read immediately before writing executable SQL. A Distributor user is valid only when its authenticated user link, active Distributor record, linked Location, DB Point hierarchy, and active Company/Concern membership all agree.

The existing Supply Chain tenant helper demonstrates an active Company + Concern + exact user membership check. Primary must have its own namespaced helper functions and must not call Supply Chain role authorization helpers.

## 3. Primary-owned data security contract

Every Primary-owned business row must carry immutable `company_id` and `concern_id`. Where a Distributor is involved, it must carry the canonical shared Distributor ID and, if needed for stable scope, the linked Location/DB Point ID. Use composite foreign keys to ensure the Distributor/Location belongs to the same tenant wherever the source schema permits.

Required Primary-owned data families:
- order header, order lines, order events;
- credit account, credit reservation, credit adjustments;
- online payment evidence and payment allocation state;
- invoice header, invoice lines, invoice events;
- delivery records;
- collection records;
- financial ledger entries and statement projection/read model.

All rows must be tenant-bound. Child rows must inherit tenant identity from their parent and be protected against mismatched Company/Concern or cross-order references. Prefer composite keys/FKs such as (order_id, company_id, concern_id) and corresponding unique parent keys, rather than trusting client-supplied tenant IDs.

Tenant identity, actor ID, role, Distributor ID, price, VAT, amounts, approval stage, and financial status are server-derived. The client must never be authoritative for these fields.

## 4. RLS default-deny policy

Enable RLS on every Primary-owned table. Start with no client policies. Add only explicit SELECT policies after the role/scope helpers have been reviewed. Do not grant authenticated direct INSERT/UPDATE/DELETE on financial or workflow tables.

Recommended access matrix:

| Actor | Orders | Invoices | Deliveries | Collections / ledger |
|---|---|---|---|---|
| Distributor | Own Distributor only | Own Distributor only | Own Distributor only | Own statement and own payment status only |
| SO | Orders they submitted or assigned within their DB Point scope | Related invoices in permitted scope | Related delivery status | No ledger mutation; only explicitly permitted operational summary |
| ASM | Own Area scope | Own Area scope | Own Area scope | Read-only area summary only if separately authorized |
| RSM | Own Region scope | Own Region scope | Own Region scope | Read-only regional summary only if separately authorized |
| Admin | Authorized tenant(s), according to verified Admin permission | Same | Same | Read-only by default; financial writes only through audited server RPC |

This matrix describes intended boundaries, not a grant of new permissions. Admin/Finance approval authority and any additional role remain subject to explicit user approval and verified existing permission records.

## 5. Required server-side predicate checks

A Primary authorization helper must fail closed and verify all of the following for every request:
1. Authenticated `auth.uid()` exists.
2. Company and Concern are active and the Concern belongs to that Company.
3. The caller has an active membership in that exact Company/Concern pair.
4. The requested Distributor is active and belongs to that same Company/Concern through its canonical linked Location.
5. Distributor account: authenticated user link matches the selected Distributor; its linked DB Point is the canonical one; no arbitrary Distributor ID accepted.
6. SO/ASM/RSM: active operational assignment is resolved from `user_scope_assignments`; scope is derived from the assignment, not client input; selected DB Point is a descendant of the permitted scope.
7. Admin: global/tenant access is based on verified existing Admin permissions, not merely a client-supplied role string.
8. Every referenced order, invoice, payment, delivery and ledger row belongs to the same Company/Concern and Distributor as its parent.
9. A changed/deactivated membership or scope assignment blocks subsequent reads/mutations immediately (subject only to transaction snapshot semantics).

Do not accept `actor_user_id`, `actor_role`, `company_id`, `concern_id`, `db_point_id`, or scope IDs as proof of authority. Tenant selection may be supplied as a requested context, but the server must independently validate it and derive the authoritative tenant from the canonical Distributor/Location mapping.

## 6. Write-path architecture

Authenticated clients receive EXECUTE only on narrowly scoped Primary RPCs. Revoke direct table writes and default PUBLIC function execution. Each SECURITY DEFINER function must:
- set a fixed safe `search_path` (for example `pg_catalog, public`);
- derive actor from `auth.uid()`;
- re-check active membership, operational role/scope, Distributor mapping and tenant pair;
- validate all parent-child references and SKU activity;
- derive DP Rate from the database and snapshot it;
- calculate conditional VAT only from an approved active tax rule; absent rule means zero VAT, and DP inclusive/exclusive treatment must be explicit;
- lock relevant credit account/payment/reservation rows and use integer paisa or exact numeric arithmetic;
- enforce hard capacity, idempotency and no double allocation;
- write business state and immutable audit event in the same transaction;
- return only the minimum result needed by the client.

No direct client write to credit accounts, payment verification, reservations, ledger entries, invoice approval, or audit events. Admin/Finance cannot bypass the hard credit ceiling. Do not enable these RPCs until opening-balance and payment sources are reconciled and approved.

## 7. Financial data visibility

- Distributor can read only its own account, own orders, invoices, payment evidence/status and statement.
- Employee access to financial details is limited by its operational scope and an explicitly approved permission. The base matrix grants no ledger mutation to SO/ASM/RSM.
- Online payment proof and sensitive bank references must not be exposed to unrelated employees or other Distributors.
- Pending, unverified, failed, reversed, reserved or allocated payment amounts cannot be reused as available capacity.
- For credit-limit accounts, online payment already posted to Advance Balance is not counted a second time.
- For no-limit accounts, only verified and unallocated payment may be included separately.
- A statement is a read-only projection from approved ledger events, never a manual editable balance.

## 8. Audit and immutability

Primary order/invoice/financial events must be append-only. Record actor from `auth.uid()`, server timestamp, tenant, parent ID, event type, prior/new status, reason, and safe metadata. Do not permit client updates/deletes to event or ledger rows. Corrections use compensating, approved entries; do not rewrite history. Sensitive proof/document access must be separately authorized and logged.

## 9. Security test specification

The database test suite must include at least:

### Authentication and tenant isolation
- anonymous read and write denied;
- authenticated user with no active tenant membership denied;
- inactive Company, Concern, or membership denied;
- membership in Company A / Concern A cannot access Company B / Concern B;
- cross-Company Concern pairing rejected by FK and RPC;
- client-forged actor, role, tenant, Distributor, Area, Region or DB Point rejected.

### Distributor ownership
- Distributor A cannot read or mutate Distributor B's orders, invoices, payments, deliveries, collections or statement;
- Distributor user linked to a different Distributor ID is denied;
- inactive or remapped Distributor/Location fails closed;
- Distributor whose DB Point does not match canonical Location hierarchy is denied.

### Employee scope
- SO cannot see peer SO data outside authorized ownership/scope;
- ASM cannot access another Area;
- RSM cannot access another Region;
- a role assignment outside the selected tenant cannot authorize access;
- revoked/deactivated scope assignment blocks further access;
- role spelling aliases are normalized only by a verified mapping.

### Workflow and financial integrity
- direct table INSERT/UPDATE/DELETE denied for authenticated users;
- only authorized RPC can create an order;
- concurrent requests cannot reserve/spend the same balance or payment twice;
- amount one paisa above available capacity is rejected;
- hard credit limit cannot be bypassed by Admin/Finance approval;
- unverified, failed, reversed, already allocated or reserved payment is unavailable;
- payment posted to Advance Balance is not counted twice;
- invoice approval posts Primary Sales exactly once; all other statuses post zero;
- child row with mismatched tenant or parent rejected;
- client-supplied DP Rate, VAT, total, actor, tenant, or status is ignored/rejected;
- immutable event/ledger update and delete denied;
- idempotent retries return the same logical result without duplicate ledger postings.

### Regression isolation
- Primary migrations do not alter Supply Chain tables, policies, RPCs, or workflow states;
- existing Daily Sales, IMS, Target, SKU Stock and Market Return tests remain unchanged and pass;
- Primary policies cannot expose existing non-Primary records.

## 10. Preconditions before executable migration

Do not write or apply a live RLS migration until:
1. exact current DDL for Distributor and Location master is verified;
2. exact operational scope hierarchy and helper function definitions are verified;
3. Admin permission mapping is confirmed;
4. tenant context and DB Point composite keys are selected;
5. approval chain is approved;
6. financial opening balances and payment allocations are reconciled;
7. VAT tax-rule authority and DP inclusive/exclusive treatment are defined.

This document is a security design and test contract only. It does not authorize a production migration, data backfill, deployment, or activation of Primary Order submission.
