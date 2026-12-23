# AI Insight & Recommendations — Implementation Guardrails

This work is isolated on `feat/ai-insight-final-requirements`, based on the existing AI planner branch. It must not be merged into production until validation and user review.

## Non-negotiable protections
- Do not change Market Return code, tables, policies, triggers, or workflows.
- Do not change existing Sales, IMS, Approval, or Target workflows.
- Keep AI analysis read-only; no automatic Order, Supply, Stock, Delivery, or Return writes.
- Preserve existing RED / ORANGE / GREEN monitoring logic.
- Do not merge or deploy this branch to Live before explicit user approval.

## Required AI capabilities
1. Outlet / Sales Point activity: latest order and IMS dates, inactivity days, SKU-wise stopped sales, date-range trends, inactive-point list, configurable 3/6/10/custom-day alerts.
2. Distributor and SO stock: opening/current stock and SKU-wise movement/coverage.
3. Pending execution: SO pending orders, distributor pending orders, pending supply, pending delivery, partial quantities and stage status.
4. Lifting recommendation: calculate from verified sales velocity, opening/current stock, and each outstanding stage; never treat requested/pending quantities as received stock.
5. Explainability: each recommendation exposes formula, inputs, date window, exact source records, and missing-data warnings.
6. Access: use authenticated database row-level scope for SO/ASM/RSM and other explicitly authorized roles; UI role labels are not an authorization boundary.
7. Demo/Test: use visibly marked synthetic fixtures only; never write fixtures into production tables or mix them with live query results.

## Duplicate accounting rules
- Identify an order by its immutable central order/report reference, and a supply/delivery by its immutable document/line reference.
- Count each source record once, even if it appears in multiple workflow lists.
- Reconcile partial quantities by stage and outstanding balance; do not add the same demand again as both pending order and pending delivery.
- Cancelled/deleted records are excluded; returned/rolled-back/reopened records must follow their canonical current state.
- If the schema does not provide a stable reference or stage reconciliation, mark the calculation unavailable rather than guessing.

## Verified schema constraints (2026-12-23)
- Production has `org_units`, `sales_entry_reports`, `sales_entry_lines`, `sku_items`, `user_scope_assignments`, and `role_permissions`.
- Production `sales_entry_reports.status` currently permits `pending_approval`, `approved`, `pending_correction`, and `deleted`; do not assume the draft planner's `pending_asm` / `pending_rsm` values.
- The draft planner references `sku_stock_documents`, `supply_chain_demands`, `supply_chain_demand_lines`, `supply_chain_locations`, and `supply_chain_role_assignments`; these were not confirmed in the production table inventory.
- Therefore supply, dispatch, transit, partial delivery, and receipt must remain explicitly unavailable until their actual central source tables and stable references are verified. Never infer missing quantities as zero.

## Delivery sequence
1. Map the real production schema and RLS policies without writing to production.
2. Implement read-only source adapters and deterministic calculation functions with unit tests.
3. Add isolated synthetic Demo/Test fixtures and explainable recommendation details.
4. Verify role-scoped results and duplicate/partial-stage reconciliation.
5. Run build/tests and produce a separate Preview for user review.
6. Only after approval, plan any necessary schema migration and production rollout separately.


## Production RLS and view verification (2026-12-23)
- `org_units` SELECT policy requires `is_active AND can_access_org_unit(id)`; this is database-enforced assigned-scope filtering.
- `sales_entry_reports` SELECT policy requires `sales_entry_can_act_for_so(so_unit_id) OR sales_entry_is_admin()`.
- `sales_entry_lines` SELECT policy checks the parent report through the same SO-scope/action guard.
- `sku_items` exposes active SKU rows to authenticated users.
- The existing `sales_entry_approved_report` view is configured with `security_invoker=true`, so it does not bypass underlying RLS.
- The existing `user_scope_assignments` policy restricts users to their own assignments or authorized team/global-admin scope.
- The verified production inventory contains 18 public tables. No stock snapshot, distributor demand/location, supply, dispatch, transit, delivery or receipt tables were found.
- The planner now queries only confirmed organization, sales-report and SKU sources. It uses `approved` for historical IMS and `pending_approval` for SO pending order lines; all unverified stock/supply sources are explicitly unavailable and block lifting calculation/export.
