# Phase 5 — Frontend, Edge Function and Live Runtime Dependency Audit

**Repository:** `perves90-crypto/Self-Monitoring-Sheet`  
**Supabase project:** `self-monitoring-sheet` (`ezfgtfkdjcfhkblnmsxl`)  
**Review date:** 2026-12-23  
**Review type:** Read-only source-to-live dependency audit  
**Production changes:** None.

## 1. Executive summary

Phase 4 established that nine SKU & Stock, Supply Chain and Distributor database relations are absent. Phase 5 traced the frontend and Edge Function paths that depend on them.

The source code contains UI components and backend calls for these modules, but the live database/functions do not contain all required backend objects. Therefore, menu visibility or a source file in GitHub must not be interpreted as proof that a module is operational.

Key findings:
- SKU & Stock writes are saved to browser localStorage first, then queued for central synchronization. The central table and several required RPCs are absent, so central synchronization cannot currently complete.
- Supply Chain Management calls a role RPC and reads three absent relations. The role RPC is absent, so its role-aware menu and workflow cannot resolve a live Supply Chain role.
- Distribution Setup reads two absent relations and invokes an Edge Function that exists in the repository but is not deployed in the live Supabase project.
- Company Setup Wizard only exports an Excel workbook. It does not create a Company record, Company ID, Concern, or persisted configuration.
- The four deployed team/login Edge Functions use the existing single-organization model and do not yet resolve Company/Concern membership.

## 2. Frontend dependency trace

### SKU & Stock

Source path:
- `src/SKUStock.tsx`
- `src/domain/centralSkuStock.ts`
- Rendered by `src/App.tsx` together with `CentralSkuSync`.

Central backend dependencies:
- Table: `sku_stock_documents`.
- RPCs: `sku_stock_can_edit()`, `sku_stock_save_db_stock(jsonb)`, `sku_stock_save_transfer(jsonb)`, `sku_stock_commit_transfer(jsonb,jsonb,jsonb)`.
- SKU master sync additionally calls `sales_entry_admin_sync_skus(jsonb)`, which exists in the live database.

Live status:
- `sku_stock_documents` is absent.
- All four stock-specific RPCs above are absent.
- The 60-row `sku_items` master exists, but the live table has only its nine core columns. Additional stock/product fields sent by the frontend are not present in the live schema.

Data-preservation implication:
- The component writes localStorage values and maintains a durable local pending-sync outbox before/while attempting remote persistence.
- Failed remote writes remain queued and errors are surfaced. The absence of the central table/RPCs therefore means the local browser may hold unsynchronized stock records.
- A server-side database audit cannot see browser localStorage. Do not clear localStorage, replace the stock module, or assume all device-local stock changes are already in Supabase.
- Before a stock backend migration, define a safe export/collection and reconciliation process for each authorized device's local data, with duplicate detection and preview. Do not blindly overwrite the central master.

### Supply Chain Management

Source path:
- `src/SupplyChainManagement.tsx`
- Rendered by `src/App.tsx`.

Dependencies:
- On authenticated app load, `src/App.tsx` invokes `supply_chain_actor_role()`.
- The page reads `supply_chain_demands`, `supply_chain_locations`, and `supply_chain_demand_events`.
- These relations and the role RPC are absent from the live database.
- The page itself explicitly states that Demand Entry / Bank Deposit Details are not enabled until private proof-upload storage and scoped recipient lookup are completed.

Observed behavior:
- A failed role lookup sets the Supply Chain role to null.
- The demand register's load operation calls the missing relations and reports a load error.
- The Admin Master Data Import view is separately exposed through the team-management permission path; its presence does not mean demand submission or approvals are live.

### Distribution Setup

Source path:
- `src/DistributionSetup.tsx`
- Edge Function source: `supabase/functions/distribution-setup/index.ts`.

Dependencies:
- Reads `supply_chain_locations` and `supply_chain_distributors`, both absent.
- Invokes Edge Function `distribution-setup`.
- That function calls `admin_get_distributor_code_status`, `admin_save_distributor_code_config`, `admin_get_distributor_common_password_ciphertext`, `admin_allocate_distributor_code`, and `admin_create_distributor_setup`. These RPCs are absent.
- The repository contains the Edge Function source, but the live Supabase Edge Function list contains only four functions: `employee-login`, `team-auth-admin`, `team-create-account`, and `team-account-preflight`. `distribution-setup` is not deployed.

Conclusion: Distribution Setup is not currently backed by a complete live database/Edge Function path. Do not deploy the function alone; its required tables, RPCs, encryption configuration, authorization and rollback behavior must be prepared and tested together.

### Company Setup Wizard

Source path: `src/CompanySetupWizard.tsx`; rendered inside the Supply Chain Master Data Import view.

Observed behavior:
- Collects company display/legal name, address, phone, email, website, currency, timezone, financial-year start, logo filename and tax ID.
- Generates `Company_Initial_Setup.xlsx`.
- The form explicitly states that it exports a workbook and does not write to the live database.
- No Company/Concern tables, stable IDs, persistence RPCs or tenant-context propagation exist in the live schema.

Conclusion: retain the useful intake fields, but replace the export-only wizard with a real, authorized, database-backed Company Setup workflow only after the tenant model and initial data mapping are approved internally.

## 3. Live Edge Function inventory and tenant implications

The live project currently has four ACTIVE Edge Functions. The repository contains a fifth function (`distribution-setup`) that is not deployed.

| Edge Function | Current observed authorization/data behavior | Multi-tenant work required |
|---|---|---|
| `employee-login` | Looks up a profile by globally matched `employee_code`; common-password fallback reads singleton `team_login_security.id = 1`. | Login must resolve Company/tenant context and an unambiguous membership before signing in. Shared password configuration must be tenant-scoped or explicitly redesigned. |
| `team-create-account` | Requires active primary `admin`; reads a directory member and all active organization units; provisions profile and role assignment using service-role access. | Resolve caller's Company and allowed Concern/scope first; filter every lookup and write; do not treat tenant Admin as platform authority. |
| `team-account-preflight` | Requires active primary `admin`; reads all directory rows, profiles and assignments and lists Auth users. | Scope all source data and results to the caller's Company/Concern; prevent cross-company account existence disclosure. |
| `team-auth-admin` | Requires active primary `admin`; updates the single shared Team Login password record. | Make the credential policy tenant-aware; log the tenant context and actor; prevent one tenant Admin changing another tenant's login configuration. |
| `distribution-setup` (repository only) | Source checks an authenticated user and one of the current global roles, then uses service-role RPCs to configure/create distributors. | Deploy only after its missing tables/RPCs exist and authorization is rewritten around Company/Concern membership. |

All service-role Edge Function queries bypass ordinary client-side RLS. Each function must therefore authenticate the caller, resolve trusted membership, authorize the requested operation, constrain every service-role query/write to that membership, and audit the action. Checking that a JWT is valid is not sufficient authorization.

## 4. Existing single-tenant assumptions that must not be carried into the platform

1. Employee codes and team directory lookups are currently global rather than Company-qualified.
2. Organization hierarchy lookups are global and have no Company/Concern ownership.
3. The existing `admin` and `system_admin` roles are application roles, not platform ownership proof.
4. The common Team Login password is a single shared record.
5. Menu visibility is currently driven by role keys and panel permissions, not by a trusted tenant membership plus Concern scope.
6. Browser-local stock state is not centrally recoverable through the current database.
7. The Company Setup Wizard does not establish tenant context for any module.

## 5. Safe implementation order

1. Preserve browser-local SKU & Stock data. Design an explicit local export/collection and reconciliation workflow before changing the module's persistence layer.
2. Recover the exact source of the two ledger-only migrations and finish the migration manifest.
3. Define the Company, Concern, Company Membership, Concern Membership and Platform Super Admin authority model.
4. Add tenant resolution to authentication and all service-role Edge Functions before enabling tenant Admin operations.
5. Introduce tenant-scoped RLS, including the existing broad-read policies, and secure views/RPCs/triggers consistently.
6. Build persisted Company/Concern setup and import validation.
7. Implement missing SKU & Stock, Supply Chain and Distributor backend migrations as reviewed forward-only changes, then deploy their Edge Functions.
8. Run staging and regression tests before production release.

## 6. Explicit no-change confirmation

This audit was read-only. It did not deploy `distribution-setup`, run SQL migrations, change RLS, modify Edge Functions, alter browser data, or change application source code.

**Phase 5 conclusion:** the current UI has dependencies on missing central objects, and some local-first data may be waiting on synchronization. The next implementation must protect device-local stock data and establish the tenant security model before turning on the incomplete modules.
