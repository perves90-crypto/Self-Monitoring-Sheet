# Primary Demand / DB Order System — Existing Schema Audit

Audit date: 2026-12-26
Branch: `feature/ims-reminder-voice-alert`

## Confirmed reusable master records

### Distributor / DB master
- `supply_chain_distributors` is the current distributor account directory.
- It links `user_id`, `location_id`, DB ID/name/code/login, contact details, division, region, area, DB Point, assigned depot and active status.
- `supply_chain_locations` stores the distributor location record and organization-unit link.
- Distributor identity is also represented in `user_profiles`, `user_scope_assignments` (role `distributor`) and `supply_chain_role_assignments` (role `distributor`, location-bound).
- The existing distributor master is a candidate shared master. Primary must read it under strict tenant and scope checks; do not create a duplicate distributor directory.

### Organization / employee scope
- `org_units` provides the hierarchy; `user_scope_assignments` is the existing employee role/scope source.
- `supply_chain_role_assignments` is a separate Supply Chain workflow assignment model with company/concern membership controls added in Phase 31B.
- The Supply Chain assignment table must not be treated as the authoritative Primary role system.
- The current role constraint in migration 0030 includes `so`, `sales_officer`, `asm`, `rsm`, `region_manager`, `distributor`, `admin_department`, `admin`, `national_admin`, `system_admin`, `mis`, `it`, and management variants. Earlier role-alignment migrations use canonical `so`/`asm`/`rsm`; later migrations add compatibility aliases. Primary server authorization must normalize only explicitly allowed active roles and enforce the matching org scope plus active Company/Concern membership. Do not copy Supply Chain stage roles or approval routing.
- Distributor accounts are linked by `supply_chain_distributors.user_id` and `location_id`; `user_scope_assignments` records the `distributor` role at its DB Point. This is sufficient as a candidate identity/scope mapping only when the selected distributor row, linked location, DB Point hierarchy and active tenant membership all agree. Do not rely on `supply_chain_role_assignments` for Primary authorization.
- Existing `role_permissions` supports only its listed role keys and is configuration, not sufficient by itself as a server security boundary.

### SKU / price
- `sku_items` is the shared SKU master.
- Migration 0023 adds `dp_rate` and `tp_rate` as `numeric(18,2)` current SKU master fields. The user has approved `sku_items.dp_rate` as the Primary order/invoice base price; `tp_rate` must not be used. Server-side code must read and snapshot DP Rate; never trust a client price.
- Primary should reference active SKU IDs and snapshot DP Rate and SKU description onto each order/invoice line so later master changes cannot rewrite history. VAT is conditional: apply it only when an applicable authorized tax rule requires it, otherwise VAT is zero; snapshot the tax applicability/rate/amount used. Do not infer whether DP Rate is tax-inclusive or tax-exclusive.
- Do not assume Supply Chain demand's requested-carton lines define Primary price or sales.

## Existing Supply Chain workflow — explicitly not reusable as Primary
- `supply_chain_demands`, `supply_chain_demand_lines`, `supply_chain_demand_events` and their RPCs implement a separate demand process.
- Existing demand requires bank/deposit details and proof at submission and follows its own Primary/Distributor → ASM → RSM → Admin Department → Order Management → Finance → Distribution Manager → Depot path.
- Existing `supply_chain_role_assignments` includes roles such as `primary`, `distributor`, `finance`, `depot`; these are not approval permissions for the new Primary Order System.
- Existing deposit verification is tied to the Supply Chain demand. It is not a Primary Collection Ledger or a reusable cleared-payment balance.
- No modifications or reuse of these demand tables, events, functions, or approval routes are permitted for Primary Demand.

## Existing stock / ledger
- `sku_stock_documents` stores central SKU/stock workspace JSON documents.
- `sku_stock_ledger` is an append-only DB stock movement ledger, scoped by DB Code and SKU.
- This is inventory movement, not a distributor financial ledger. Do not post Primary invoice debit or collection credit into stock ledger.
- Primary Delivery may need a separately designed inventory integration, but that must be designed after stock ownership, reservation and dispatch rules are confirmed. Delivery must not create a second Primary Sales posting.

## Financial schema finding
The audited migrations and named tables show no confirmed standalone distributor financial account ledger, approved Advance Balance balance, unused credit balance, Credit Limit account record, verified/unallocated online-payment allocation ledger, Primary invoice register, Primary collection register or Primary statement ledger.

Therefore the new Primary financial data model must be separate and purpose-built. The exact authoritative source and accounting meaning of the three balance terms must be verified before writing credit-account migrations or enabling order submission.

## Current implementation guardrails
- The frontend credit calculation added in this branch is a pure calculation helper and tests only. It is not a source of truth and does not authorize orders.
- Server/database atomic credit reservation is mandatory before any Primary order can be accepted.
- All financial amounts must use integer paisa or PostgreSQL NUMERIC(18,2), with a hard reject on any excess.
- Primary Sales posting is gated by approved Primary Invoice only.
- Primary Statement is generated from posted Primary ledger transactions; no manual statement entries.
- Do not introduce a new Finance/Accounts role; first map the existing approved Admin/Finance permissions.
- No production migration, live data change, Supabase deployment, or release was performed as part of this audit.

## Primary invoice price and conditional VAT decision (2026-12-26)
- Base price: SKU Master DP Rate (`sku_items.dp_rate`), not TP Rate.
- VAT: charge only when an applicable authorized tax rule requires it; otherwise VAT is zero and no VAT is added.
- The tax rule, rate, effective date and DP tax-inclusive/exclusive treatment must be explicit and snapshotted per invoice. No tax rate or inclusion rule is assumed by this audit.
