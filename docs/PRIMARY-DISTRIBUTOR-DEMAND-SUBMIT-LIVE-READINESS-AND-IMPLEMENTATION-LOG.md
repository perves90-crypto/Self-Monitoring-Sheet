# Primary Distributor Demand Submit — Live Readiness & Implementation Log

Date: 2026-12-27
Branch: `feature/primary-demand-submit-implementation`
Status: FRONTEND REQUEST-HANDLING IMPROVED / LIVE BACKEND ABSENT / PRODUCTION SUBMIT BLOCKED

## 1. Owner-approved workflow preserved

- Primary Demand is a standalone Primary module, not Supply Chain Demand.
- Authorized submitter classes remain Distributor/DB, SO, ASM and RSM, each restricted to its verified own operational scope.
- Order pricing is server-sourced SKU Master DP Rate; TP Rate is not used.
- Carton quantity precision is three decimals.
- Party-specific previously approved but undelivered quantity is informational only and must not be re-reserved.
- Pending/unverified/failed/reversed payment evidence is not spendable balance.
- Stock and financial capacity must be enforced server-side and atomically; the UI estimate is not an authority.
- Order approval routing is not invented; submitted is the only currently approved initial state.

## 2. Confirmed live target preflight (read-only)

Project: `self-monitoring-sheet` (`ezfgtfkdjcfhkblnmsxl`), PostgreSQL 17.12.

Applied migration history ends at `20261225102500 founder_depot_inventory_read_access` in the inspected list. The following are absent in the live target according to `to_regclass`:

- `public.supply_chain_distributors`
- `public.primary_orders`
- `public.primary_order_lines`
- `public.primary_order_idempotency`
- `public.primary_financial_accounts`
- `public.primary_financial_payments`

Also confirmed in the live target:
- `public.supply_chain_locations` exists, with `company_id` and `concern_id` columns.
- `public.supply_chain_depot_inventory_batches` exists with Depot, SKU, on-hand, reserved and batch/expiry fields.
- `public.sku_items` exists with `sku_code`, `sku_name`, `category`, `sub_category`, `pieces_per_carton`, `dp_rate` and active flag.
- `public.user_concern_memberships` exists with user, Company, Concern and active membership fields.
- `public.user_scope_assignments` exists with operational role, org unit and active flag.
- No public function matching `primary_submit_order` or another Primary submit function was found.

These were catalog/migration-history checks only. No business rows, balances, payment evidence or stock quantities were read or changed.

## 3. Current frontend root cause

`src/App.tsx` currently mounts `PrimaryDemandEntry` with empty `parties`, `bankAccounts`, and `skus` arrays. Its payment and order callbacks deliberately throw “service is not connected”. Therefore the visible page is a UI shell, not a connected submit flow.

`src/PrimaryDemandEntry.tsx` previously did not attach a stable idempotency key to an order attempt. This branch now:

- retains one `crypto.randomUUID()` idempotency key for a failed retry of an unchanged order draft;
- resets the key whenever the user changes a quantity or Party context;
- passes the key to the future trusted submit callback;
- shows the returned Order Number only after the callback reports success;
- labels the bank-evidence action `SUBMIT` as specified by the approved three-step UI.

This is client request hygiene only. It does not create an Order or provide server-side security.

## 4. Why a live Submit cannot safely be enabled yet

1. The canonical Distributor table is absent from the live target. The old 0030/0031 migrations are not in the applied migration history; applying them as-is would introduce the legacy non-Model-B provisioning path and known Auth/code-allocation recovery weaknesses.
2. The Primary Order/Lines/Idempotency tables are absent. The V3 schema is still a draft and references the absent `supply_chain_distributors` table.
3. The Primary submit RPC and permission grants do not exist in the live target.
4. The authoritative Primary bank receiving-account configuration, payment evidence storage/verification and financial account/payment ledger are not present under the inspected candidate names. Finance source reconciliation is still blocked.
5. Depot batch inventory exists, but the repository audit did not find an operational batch writer/RPC set that coordinates all receipts, adjustments, reservations, releases and dispatches under one shared lock protocol. Primary stock reservations must remain disabled until that complete writer inventory and lock protocol are proven.
6. Model B `org_units` Company/Concern ownership and legacy mapping remain incomplete. A membership or scope row alone is not enough to infer the exact tenant.
7. The live Primary permission registry / submit grant and role-to-scope resolution are not deployed and verified.

## 5. Implementation order

1. Finish Model B shared Distributor identity/provisioning design against the actual live schema, including canonical DB Point, Company/Concern membership and same-tenant Depot.
2. Implement and test read-only Primary entry data services: authorized Party list, hierarchy, approved bank accounts, SKU DP rates, Depot batches, Party-specific approved-undelivered quantities, and current balance status. Return no rows on ambiguous identity.
3. Close Finance source mapping and payment verification/advance-posting rules; do not count pending evidence as spendable.
4. Inventory every live Depot stock writer and adopt one batch-row locking protocol; then implement Primary-owned reservation rows and atomic allocation.
5. Complete Primary-owned Order/Lines/Idempotency/Event schema and server-side submit RPC. The RPC must derive actor/tenant/Depot/scope from trusted records, recompute DP pricing and amount, enforce stock and available-balance limits, and write the full transaction atomically.
6. Add disposable PostgreSQL tests for same-key retries, conflicting payloads, concurrent code/stock/balance contention, forged IDs/prices, tenant/scope violations and rollback.
7. Connect the React route to those real read/submit services; test UI and server together.
8. Obtain explicit approval for staging/Production migration and Edge Function/RPC deployment; verify read-back before enabling the Submit button for real accounts.

## 6. Explicit non-actions

- No migration applied and no Edge Function deployed.
- No Distributor, bank account, payment, Primary Order or stock record created.
- No financial balance or Depot reservation changed.
- No Production or Staging data changed.
- No claim of successful end-to-end tests or live Submit.

## 7. Latest frontend validation work (2026-12-27)

Added `src/domain/primaryDemandValidation.ts` and `src/domain/primaryDemandValidation.test.ts`, and connected the validator to `PrimaryDemandEntry` before calling the submit callback.

Client-side preflight now rejects empty, negative, non-finite or over-precision quantities; missing SKU/DP Rate; unverified or insufficient Available Stock; unverified Available Balance; and estimated amount above the displayed Available Balance. It does not lock or disable any SKU quantity input, so the user can still edit other SKUs and correct the draft. These checks are UX guardrails only; the trusted server must repeat every check from canonical database records in the same transaction.

The automated tests are authored but their latest CI run has not yet been confirmed. This work does not connect the App route to real data services and does not make live Submit available.

## 8. Next coding task

Build the disposable PostgreSQL contract harness for the Primary submit transaction and its authorization/rollback boundaries, while separately resolving the canonical Distributor and Finance/Depot source dependencies. The harness must use synthetic isolated tables and must not execute against the live Supabase project.