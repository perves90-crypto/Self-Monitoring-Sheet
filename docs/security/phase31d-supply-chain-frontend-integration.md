# Phase 31D — Supply Chain demand frontend integration

## Scope
Phase 31D connects the existing Supply Chain page to the tenant-bound Phase 31C demand workflow RPCs. It also provides the first secured Distributor/Primary demand-entry path and private bank-deposit proof storage.

## Tenant context
- The app reads the signed-in user's own active user_concern_memberships rows.
- It uses the tenant pair only when exactly one active membership exists; multiple memberships fail closed rather than selecting a tenant arbitrarily.
- The app calls only supply_chain_actor_role(company_id, concern_id). The legacy tenant-unaware role helper remains disabled.
- Demand and location reads are additionally filtered by the exact tenant pair; PostgreSQL RLS remains the authorization boundary.

## Demand entry
- Primary and Distributor entry options come from supply_chain_list_demand_entry_locations.
- Distributor users receive only their assigned Distributor location. Primary users receive locations within their assigned organization scope.
- Depot selection is derived from the selected Distributor's parent_location_id and returns only its active assigned default Depot. A database trigger independently rejects a Demand that attempts another Depot. Alternate Depot selection remains reserved for a future Distribution Management approval flow with reason and audit history.
- The approved master-data workbook's Assigned Depot Code must be resolved to a Depot location ID and stored in the Distributor's parent_location_id. The current workbook screen is still preview-only; this PR does not import or seed master data.
- Initial ASM options come from supply_chain_list_initial_asm_recipients, which verifies same-Concern membership, active primary role assignment, and Distributor hierarchy.
- The form requires Bank Name, Branch, Deposit Date, Amount, Slip/Transaction Reference, at least one active SKU line, an initial ASM, a Depot, and a proof document.
- Submit uses the Phase 31C tenant-explicit RPC and a stable client idempotency key. The database remains responsible for Demand Number generation and atomic writes.

## Private proof storage
- Bucket: supply-chain-deposit-proofs (private, 10 MB maximum, PDF/PNG/JPEG only).
- Object path: company_id/concern_id/distributor_location_id/uploader_user_id/random-file.ext.
- Storage INSERT policy validates the exact tenant membership, role assignment, Distributor scope, uploader, bucket and file type.
- Storage SELECT policy allows only users authorized to view the linked demand. Unlinked uploads are not readable through Storage.
- Storage DELETE policy allows only the active uploader while the object is not linked to a demand. Membership or role revocation removes unlinked-object access. No UPDATE policy is created.
- Database triggers reject Demand inserts or Distributor/Depot changes unless the Distributor's assigned default Depot matches, and reject proof-path changes unless the uploaded private object exists and matches the exact Company, Concern, Distributor and authenticated submitter.
- The frontend creates short-lived signed URLs only after an authorized proof read; it never makes the bucket public.

## Review workflow
- The inbox is tenant-filtered and remains subject to demand RLS.
- Detail view loads the demand lines and private proof.
- Forward recipient choices use the Phase 31C supply_chain_list_demand_recipients RPC for the exact next role.
- Rollback choices are limited to earlier approval roles; Distributor/DB accounts are never offered as rollback recipients.
- Edit, Forward and Rollback call only the tenant-bound Phase 31C RPCs. Every edit requires a reason and retains the existing proof object; Finance reverification is reset by the database RPC.
- UI visibility is convenience only. The database RPCs remain authoritative.

## Explicitly not included
- No Depot stock movement, dispatch, delivery confirmation, receipt, stock adjustment or ledger write.
- No changes to Market Return or existing SKU & Stock behavior.
- No production migration, merge or deployment is performed by this PR. The Phase 31D migration requires separate production approval.
- Demand frontend write actions must not be enabled in production until the Phase 31D migration is applied and verified.

## Automated checks
- Vitest covers stage-to-role mapping, rollback recipient boundaries, proof path construction and proof file validation.
- PostgreSQL 17 harness executes the exact Phase 31D migration and checks tenant-scoped entry options, same-Concern ASM lookup, private bucket configuration, proof-path trigger validation, uploader/reviewer access and cross-Concern denial.
- Web Build CI runs TypeScript compilation, Vitest and Vite build.
