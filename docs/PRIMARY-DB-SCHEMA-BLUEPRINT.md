# Primary Demand / DB Order System — PostgreSQL Schema Blueprint

Date: 2026-12-26  
Branch: `feature/ims-reminder-voice-alert`  
Status: reviewed design blueprint only — NOT an executable migration. No Supabase changes or production data changes.

## 1. Scope and isolation

Create a new Primary-owned data domain. Do not alter or reuse:
- `supply_chain_demands`, `supply_chain_demand_lines`, `supply_chain_demand_events`;
- Supply Chain RPCs, policies, or `supply_chain_role_assignments`;
- Daily Sales, IMS, existing Order Entry, SKU & Stock, Market Return, or existing Demand features.

Read-only shared masters:
- `supply_chain_distributors` and linked `supply_chain_locations`;
- `org_units`, `user_scope_assignments`;
- `companies`, `concerns`, `user_concern_memberships`;
- `sku_items` (DP Rate only).

The shared Distributor master is the identity source; Primary does not create a second DB directory. Tenant resolution must validate the linked Location's Company/Concern and the employee's active membership. The exact current Distributor DDL and all tenant key constraints must be rechecked before writing an executable migration.

## 2. Namespace and common database rules

All Primary-owned tables use the `primary_` prefix and UUID primary keys. Each business row includes:
- `company_id uuid not null`;
- `concern_id uuid not null`;
- `created_at timestamptz not null default now()`;
- `created_by uuid` where actor attribution applies.

Use a composite FK to `concerns(id, company_id)` on every tenant-owned table. The existing `concerns` schema already exposes that composite unique key.

For each parent table, add `unique(id, company_id, concern_id)`. Child tables carry the same tenant pair and use composite FKs to the parent. This prevents a valid UUID from another tenant being attached accidentally.

All currency is `numeric(18,2)` at the PostgreSQL boundary. Application values remain integer paisa. Reject negative values and invalid precision. Quantities use `numeric(18,3)` unless SKU unit rules require a different precision. Never use floating point for money.

Every mutable business header has an explicit status CHECK. Events and ledger rows are append-only. Corrections use compensating entries.

## 3. Core order tables — proposed DDL shape

The following is a schema contract, not ready-to-run SQL. Names and references must be checked against live schema before migration.

### primary_orders
- `id uuid primary key`
- `company_id uuid not null`, `concern_id uuid not null`
- `distributor_id uuid not null` → shared `supply_chain_distributors(id)`
- `distributor_location_id uuid not null` → shared `supply_chain_locations(id)`
- `db_point_org_unit_id uuid not null` → `org_units(id)`
- `order_number text not null`
- `idempotency_key text not null`
- `request_fingerprint text not null`
- `submitted_by uuid not null` → `auth.users(id)`
- `submitted_as_role text not null` — server-derived allow-listed role
- `status text not null` — initial state only until approval chain is approved
- `currency_code text not null default 'BDT'`
- `base_amount numeric(18,2) not null check (base_amount >= 0)`
- `vat_amount numeric(18,2) not null default 0 check (vat_amount >= 0)`
- `grand_total numeric(18,2) not null check (grand_total >= 0)`
- `created_at, updated_at timestamptz`

Constraints:
- `unique(company_id, concern_id, order_number)`
- `unique(company_id, concern_id, submitted_by, idempotency_key)`
- `unique(id, company_id, concern_id)`
- composite FK `(concern_id, company_id) -> concerns(id, company_id)`
- FKs to shared Distributor, Location and DB Point are individually necessary but not sufficient: a SECURITY DEFINER validation trigger/RPC must prove that all three are the canonical linked records and same tenant.

The idempotency retry must compare the stored request fingerprint. Same key + same payload returns the original order; same key + different payload rejects.

### primary_order_lines
- `id uuid primary key`
- `order_id uuid not null`, `company_id uuid not null`, `concern_id uuid not null`
- `sku_id uuid not null` → `sku_items(id)`
- `sku_code_snapshot text not null`, `sku_name_snapshot text not null`
- `quantity numeric(18,3) not null check (quantity > 0)`
- `dp_rate_snapshot numeric(18,2) not null check (dp_rate_snapshot >= 0)`
- `base_line_amount numeric(18,2) not null check (base_line_amount >= 0)`
- `created_at timestamptz not null default now()`
- `unique(order_id, sku_id)`
- composite FK `(order_id, company_id, concern_id) -> primary_orders(id, company_id, concern_id)`

DP Rate must be read from active `sku_items.dp_rate` on the server. Client price, TP Rate, tax, and line totals are never authoritative. The snapshot is immutable after submission.

### primary_order_events
- `id uuid primary key`
- `order_id, company_id, concern_id`
- `actor_user_id uuid not null`
- `actor_role_snapshot text not null`
- `event_type text not null`
- `from_status text`, `to_status text`
- `reason text`, `metadata jsonb not null default '{}'`
- `created_at timestamptz not null default now()`
- composite FK to order; index `(order_id, created_at desc)`

No UPDATE/DELETE for authenticated users or service workflows. Actor and timestamp are server-derived.

## 4. Invoice and Sales tables

### primary_invoices
Tenant and Distributor references, unique invoice number per tenant, unique source order reference as workflow policy permits, invoice status, currency, immutable base/VAT/total snapshots, approval actor/time, and unique `sales_posting_key`. Include `unique(id, company_id, concern_id)` and tenant composite FK.

### primary_invoice_lines
Tenant-bound composite FK to invoice; SKU ID plus SKU code/name snapshots; quantity; DP Rate snapshot; base amount; VAT applicability/rate/tax treatment/rule version snapshot; VAT amount; total. A line's source order line reference must also be tenant-composite.

### primary_invoice_events
Append-only event stream with actor, event, before/after status, reason, server timestamp and tenant-bound invoice FK.

**Sales invariant:** Only exact approved invoice status may post Primary Sales. Approval + exactly-once posting must occur in one database transaction with a unique posting key. Delivery must never post Sales again.

## 5. Financial tables — schema reserved; activation blocked

### primary_credit_accounts
One row per tenant + Distributor. Fields: nullable `credit_limit`, `advance_balance`, `unused_credit_balance`, `used_credit`, `account_status`, `version`, reconciliation reference and verification metadata. Unique (company, concern, distributor). Money CHECKs nonnegative.

Do not create or activate opening balances until the accounting definitions, source export, cutover date, and Finance verification are approved. NULL Credit Limit means no formal limit; zero is a configured hard zero limit, not NULL.

### primary_online_payments
Tenant + Distributor; provider/reference; amount; payment status; verified amount; verifier/time; allocation state; unique provider/reference within tenant. Store proof object reference with private access. Payment lifecycle includes submitted, under_review, verified, posted_to_advance, available_unallocated, reserved, allocated, reversed, failed. Only verified unallocated payment may contribute separately to no-limit capacity. Once posted to Advance Balance, it must not be counted separately.

### primary_credit_reservations
Tenant + Distributor + order; amount; source split; status reserved/consumed/released; unique order reservation and idempotency reference. A database transaction locks the account and eligible payment rows before recalculating and reserving. No two concurrent orders can spend the same amount.

### primary_credit_adjustments
Tenant + Distributor; amount; direction/type; reason; approved_by; approved_at; source reference; immutable audit metadata. No manual balance overwrite.

### primary_ledger_entries
Tenant + Distributor; entry type; signed debit/credit amount; source table and source ID; unique posting reference; effective timestamp; actor; metadata. Append-only. Invoice debit, cleared collection credit and approved compensating adjustments only. Statement is a read-only projection:
Opening + approved invoice debits - cleared collection credits ± approved adjustments = Closing.

No client direct write on any financial table. Do not enable account or order RPCs before financial source reconciliation is signed off.

## 6. Delivery and collection tables

### primary_deliveries
Tenant + Distributor + invoice/order reference; delivery reference; status; dispatched/delivered quantities; actor/time; immutable event history. Inventory ownership and stock deduction policy remain unresolved. Delivery does not create a Sales posting.

### primary_collections
Tenant + Distributor; received amount; channel/reference; evidence; verification state; verified actor/time; ledger posting reference. Only cleared collection posts one ledger credit. Duplicate payment references and duplicate posting must be rejected.

## 7. Tax and DP pricing

- Primary base rate is approved SKU Master `dp_rate`, not `tp_rate`.
- Snapshot DP Rate at order/invoice line level.
- VAT is conditional; no applicable authorized tax rule means zero VAT.
- Tax rate, classification, effective dates, tenant applicability and DP inclusive/exclusive treatment are not yet defined. Do not create an active tax rule or assume a tax treatment.
- Do not silently add discount, freight, surcharge or price override.
- Tax-rule table and invoice VAT columns may be introduced only after the tax-rule owner and policy are approved.

## 8. Index plan

At minimum:
- `primary_orders(company_id, concern_id, distributor_id, created_at desc)`
- `primary_orders(submitted_by, created_at desc)`
- `primary_orders(company_id, concern_id, status, created_at desc)`
- `primary_order_lines(order_id)`
- `primary_order_events(order_id, created_at desc)`
- `primary_invoices(company_id, concern_id, distributor_id, created_at desc)`
- `primary_ledger_entries(company_id, concern_id, distributor_id, effective_at, id)`
- unique tenant/idempotency, invoice number, payment reference and posting-reference indexes.

Add partial indexes for active/unallocated payment rows and open reservations after final status vocabulary is approved. Avoid speculative indexes until query plans are available.

## 9. RLS, grants and RPC outline

- Enable RLS on every Primary table; begin with zero client policies.
- Revoke all direct INSERT/UPDATE/DELETE from `anon` and `authenticated` on orders, events, invoices, credit, payments, reservations, collections and ledger.
- Grant only SELECT where the final row-level policy and role/scope rules have been tested.
- No SECURITY DEFINER function may rely on caller-supplied actor ID/role/tenant/scope. Derive `auth.uid()`, validate membership and resolve canonical Distributor and DB Point inside the transaction.
- Fixed safe `search_path`, least privilege, explicit revoke from PUBLIC, narrow EXECUTE grants.
- Separate RPC names under `primary_*`; never call Supply Chain workflow functions.

Future RPCs (not to implement until business decisions are complete):
1. `primary_create_order_and_reserve`
2. `primary_submit_order` / `primary_transition_order` — approval stages still unapproved.
3. `primary_create_invoice_from_approved_order`
4. `primary_approve_invoice_and_post_sales` — permission mapping still unapproved.
5. `primary_verify_payment_and_allocate`
6. `primary_clear_collection_and_post_ledger`
7. `primary_record_delivery`
8. `primary_get_distributor_statement` — read-only.

## 10. Security and integrity test gates

Before enabling any Primary UI:
- anonymous and non-member access denied;
- Company/Concern mismatch FK rejected;
- Distributor A cannot read Distributor B records;
- SO/ASM/RSM cross-scope access denied;
- client-forged actor, role, tenant, DB Point, price, VAT and status rejected;
- inactive membership or Distributor blocks access;
- direct financial writes denied;
- duplicate idempotency key with altered payload rejected;
- concurrent reservations cannot overspend;
- one-paisa over capacity rejected;
- pending/failed/reversed/allocated payment excluded;
- posted-to-advance payment is not counted twice;
- DP Rate used, TP Rate ignored; historical snapshot unchanged after master price update;
- no authorized VAT rule means zero VAT;
- approved invoice posts Sales once, all other statuses post zero;
- duplicate collection/invoice posting prevented;
- ledger and event UPDATE/DELETE denied;
- statement equation reconciles;
- Primary migration does not change Supply Chain, Daily Sales, IMS, Target, Stock or Market Return behavior.

## 11. Explicit blockers before executable migration

1. Re-read exact current DDL for `supply_chain_distributors` and `supply_chain_locations`, including their tenant key and uniqueness constraints.
2. Verify exact role aliases and Admin permission mapping in live schema.
3. Approve Primary approval chain and return/reject permissions.
4. Approve definitions and authoritative sources for Advance Balance, Unused Credit Balance, Used Credit and online payment allocation.
5. Approve VAT tax authority/rates and DP inclusive/exclusive treatment.
6. Confirm price override, discount, freight and reservation expiry policies.
7. Reconcile opening balances and in-flight transactions before activating any Distributor account.

No migration is applied by this document. Production deployment, financial data changes, and Primary Order activation remain disabled.
