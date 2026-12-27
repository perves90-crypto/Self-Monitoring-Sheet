# Primary Demand — Tenant, Role and Price Mapping Gate

Audit date: 2026-12-26
Branch: `feature/ims-reminder-voice-alert`

## Confirmed source mappings

| Primary need | Existing source | Safe reuse |
|---|---|---|
| Distributor identity | `supply_chain_distributors` | Read-only lookup; resolve tenant through linked `supply_chain_locations` |
| Distributor DB point | `supply_chain_distributors.db_point_area_unit_id` and linked location `org_unit_id` | Validate both agree; do not accept client-provided DB scope |
| Employee role/scope | `user_scope_assignments` | Candidate authoritative employee mapping, subject to active tenant membership |
| Company / Concern | `companies`, `concerns`, `user_concern_memberships` | Resolve from authenticated actor and selected Distributor's linked location |
| Product identity | `sku_items` | Active SKU read-only lookup |
| Current SKU prices | `sku_items.dp_rate`, `sku_items.tp_rate` | Read as current master values only; not yet approved as Primary order price policy |
| Existing stock | `sku_stock_ledger` | Never use as financial balance or Primary Sales ledger |

## Role key mapping observed

The core employee scope schema and later role-alignment migrations contain variants including:
- SO: `so`, `sales_officer`
- ASM: `asm`
- RSM: `rsm`, `region_manager`
- Admin: `admin`, `system_admin`, `national_admin`, `admin_department`
- Distributor: `distributor`

The exact current role precedence and permitted Primary approval chain are not yet verified. The Supply Chain role table and Supply Chain stage routing are explicitly excluded. Do not infer Primary approval authority from those tables.

## Tenant boundary

Distributor tenant context is available through:
` supply_chain_distributors.location_id -> supply_chain_locations.company_id / concern_id `

Employee tenant eligibility must be established through active `user_concern_memberships` for the same Company and Concern. Before creating Primary RPCs, verify the exact membership schema, helper functions, and current admin permission checks. Every Primary record must carry immutable company/concern ownership and be checked against the linked Distributor tenant inside the database transaction.


## Verified tenant membership structure

The current `user_concern_memberships` table contains `user_id`, `company_id`, `concern_id`, `role_key`, `is_primary`, and `is_active`. Its `role_key` is limited to platform/company/concern membership labels (`platform_super_admin`, `company_admin`, `concern_admin`, `member`); it is not the RSM/ASM/SO job-role source. The Primary authorization design must therefore combine:
- active `user_scope_assignments` for operational role and org-unit scope;
- active `user_concern_memberships` for tenant membership;
- linked distributor location for the selected DB's Company/Concern.

The membership table enforces the Concern-to-Company pair with a composite foreign key. The Primary database should preserve the same Company/Concern pair integrity for its own records.

## Price policy — base rate approved

**Approved by the user on 2026-12-26: Primary Distributor order/invoice base price is the SKU Master DP Rate (`sku_items.dp_rate`). TP Rate must not be used as the Primary invoice base rate. VAT is conditional: charge it only when applicable; otherwise VAT is zero.**

Implementation requirements:
- The server reads the active SKU's current DP Rate; client-supplied unit prices are ignored/rejected.
- Snapshot the approved DP Rate onto each Primary order line and carry that immutable snapshot into the invoice line.
- Determine VAT applicability from the applicable, authorized tax rule. If applicable, calculate and show VAT separately; if not applicable, record VAT as zero. Snapshot the applicability, rate, and amount used on the invoice so historical invoices do not change when tax settings change.
- Preserve the rate snapshot for audit and historical statements even if the SKU Master DP Rate changes later.
- Validate SKU active status and tenant/company/concern eligibility server-side.
- Do not silently add VAT, freight, discount, surcharge, or other adjustments to the DP Rate base price. VAT, when applicable, is a separate invoice component.

Still unresolved and must not be invented:
- Whether DP Rate is tax-inclusive or tax-exclusive remains to be confirmed; do not infer or add VAT on top of a tax-inclusive DP Rate without an approved rule.
- The applicable VAT rate(s), tax classification, effective dates, and source of the authorized tax rule must be established before live invoicing. VAT is zero when no applicable rule exists.
- Whether DP Rate varies by Concern, effective date, or distributor type.
- Whether any price override is permitted and who may approve it.
- Rules for discounts, freight, and other invoice adjustments.

Until these remaining rules are confirmed, implement the base DP snapshot only and keep unapproved adjustments disabled.

## Financial-account source — unresolved

No existing authoritative Primary Advance Balance, unused credit, Credit Limit or verified/unallocated online-payment ledger has been identified. These balances must be created as a separate Primary ledger/account foundation, not copied from Supply Chain deposits or stock movements.

## Safe next implementation boundary

Before the first Primary database migration:
1. Finish verifying the exact membership and tenant helper definitions.
2. Confirm remaining DP tax treatment, effective-date/Concern variation, and any price override authority.
3. Define the Primary approval chain and authorized Admin/Finance permission mapping.
4. Then create isolated Primary tables, deny-by-default RLS, and transaction-safe RPCs.

No Supply Chain table, function, navigation, or role assignment is modified. No production migration or deployment is performed.
