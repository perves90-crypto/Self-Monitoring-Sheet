-- NON-EXECUTABLE TEST CONTRACT — Primary Order / Invoice SQL Draft v2
-- Comments only. This file intentionally contains no executable SQL.
-- It defines required tests before any migration or RPC may be approved.
-- Target: supabase/drafts/primary-demand-order-invoice-foundation-v2.sql

-- A. Schema/DDL preflight
-- [ ] All referenced shared relations and columns exist in target schema.
-- [ ] Composite parent keys exist before child FKs are created.
-- [ ] Existing object/migration collisions are reported; no IF NOT EXISTS
--     behavior masks a partially installed or structurally different object.
-- [ ] Constraints, indexes, trigger names and function signatures are unique.
-- [ ] All Primary tables have RLS enabled and intended owner/privileges recorded.

-- B. Tenant and parent-child integrity
-- [ ] Cross-company or cross-concern order line cannot reference another order.
-- [ ] Cross-Distributor child row is rejected.
-- [ ] Invoice cannot reference an order from another tenant/Distributor.
-- [ ] Invoice line cannot pair Invoice A with source Order Line from Order B.
-- [ ] Invoice Location must equal the source order's canonical Location.
-- [ ] Distributor/Location/tenant/DB Point/Depot mismatch is rejected by
--     trusted server-side canonical mapping validation.
-- [ ] SKU ID and snapshot identity are resolved from the authorized SKU master.

-- C. VAT and monetary correctness
-- [ ] Applicable VAT with NULL rate is rejected.
-- [ ] Applicable VAT missing rule reference/version/classification/effective
--     date/treatment is rejected.
-- [ ] Non-applicable VAT requires all rule fields NULL and VAT amount zero.
-- [ ] Rate lower/upper boundaries and out-of-range values are tested.
-- [ ] Inclusive/exclusive arithmetic uses the approved rule and rounding.
-- [ ] Subtotal equals sum of authoritative line base amounts.
-- [ ] Line amount is calculated from Cartons × server-read DP Rate.
-- [ ] Total amount reconciles with subtotal and VAT exactly.
-- [ ] Client-supplied DP/TP rate, subtotal, VAT and total are ignored/rejected.

-- D. Idempotency
-- [ ] Fingerprint is canonicalized and computed server-side.
-- [ ] Same actor + tenant + operation + key + fingerprint returns same order.
-- [ ] Same key with changed fingerprint is rejected.
-- [ ] Different tenant/actor/operation does not collide or reuse result.
-- [ ] Concurrent identical submissions create exactly one order.
-- [ ] Failed submission leaves no completed idempotency row or partial order.
-- [ ] Completed result cannot be changed, deleted or rebound to another order.
-- [ ] Fingerprint must match the required digest encoding, not length alone.

-- E. Lifecycle and audit
-- [ ] Order remains submitted until user-approved workflow migration exists.
-- [ ] Invoice approval requires valid authorized transition.
-- [ ] Non-approved invoice has both approved_by and approved_at NULL.
-- [ ] Approved invoice has both fields populated from trusted server identity.
-- [ ] Invalid status jumps and approval reversals are rejected.
-- [ ] Every transition and its event insert commit or roll back together.
-- [ ] Client cannot spoof actor_user_id, role, tenant, status or event action.
-- [ ] Event UPDATE/DELETE is rejected for authenticated and service paths.
-- [ ] Order/invoice commercial snapshots and lines cannot be silently edited.
-- [ ] Correction requires a separately authorized compensating document.

-- F. RLS, grants and privileged execution
-- [ ] anon and authenticated cannot INSERT/UPDATE/DELETE Primary tables.
-- [ ] No unintended PUBLIC EXECUTE on functions.
-- [ ] Function owners, search_path, schema CREATE privileges and grants verified.
-- [ ] Table owner, service_role and BYPASSRLS behavior explicitly tested.
-- [ ] RLS scoped reads (when later designed) do not expose peer/cross-tenant data.
-- [ ] Trigger behavior verified under invoker/definer and service-role contexts.

-- G. Regression and concurrency
-- [ ] Existing Supply Chain Demand workflow remains unchanged.
-- [ ] Existing Distributor setup workflow remains unchanged.
-- [ ] Existing Depot inventory and reservation data remain unchanged.
-- [ ] Concurrent submits cannot overspend account/payment capacity.
-- [ ] Concurrent submits cannot over-reserve shared Depot batch stock.
-- [ ] Stock tests remain blocked until every source stock writer follows the
--     same proven row-lock protocol.
-- [ ] Only approved invoices are counted as Primary Sales.

-- H. Release gate
-- [ ] Static review findings F1–F12 are closed with evidence.
-- [ ] Read-only preflight has been executed on the intended non-production DB.
-- [ ] Disposable database migration test and rollback/forward-fix review pass.
-- [ ] Explicit user approval obtained before migration application.
-- [ ] Explicit Production/deployment approval obtained separately.

-- RESULT: NOT RUN. This is a test plan, not evidence of passing tests.
