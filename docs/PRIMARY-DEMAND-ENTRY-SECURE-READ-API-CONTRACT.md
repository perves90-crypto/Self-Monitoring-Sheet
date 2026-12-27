# Primary Demand Entry — Secure Read API Contract

Date: 2026-12-27
Branch: `feature/ims-reminder-voice-alert`
Status: IMPLEMENTATION CONTRACT + FRONTEND RESPONSE SHAPE — no deployed Edge Function, migration, production data access, or production change is authorized.

## 1. Objective

Define the server-owned read contract needed to populate the approved three-step Primary Demand Entry UI:
1. National → Zone → Division → Region → Area → selected Area's DB/Distributor list.
2. Company receiving bank account selection and account-number auto-fill.
3. Category → Sub Category → SKU rows with Depot stock and the selected Party's approved-undelivered quantity.

The current React component is a UI scaffold. It must not query protected Distributor, bank, payment, stock, or tenant tables directly from the browser.

## 2. Proposed endpoint boundary

Create a dedicated authenticated read-only Edge Function only after the authorization-source blockers in `PRIMARY-AUTHORIZATION-SOURCE-SCHEMA-READINESS-AUDIT.md` are closed. Suggested name: `primary-demand-entry-read`.

Input:
- Optional hierarchy selector IDs for cascading requests (not trusted as authorization).
- Optional selected Party UUID.
- Optional request section: `hierarchy`, `parties`, `bank_accounts`, or `order_catalog`.

The function derives actor identity exclusively from the verified Supabase JWT. It must never accept actor ID, role, tenant, Company, Concern, allowed scope, Depot ID, balance, stock, or price from the client as authority.

Output should be sectioned and minimal:
- `hierarchy`: only active authorized National/Zone/Division/Region/Area values and stable IDs, each child constrained to its selected authorized parent.
- `parties`: only active DB/Distributor records under the authenticated actor's exact permitted scope; include canonical Party ID, display name, Area/DB Point identity, and verified current balance summary only if the finance source gate has passed.
- `bank_accounts`: only active, approved company receiving accounts visible to the selected Party's validated Company/Concern; include account ID, display label, masked or policy-approved account number, and currency. Never expose inactive/unapproved accounts.
- `order_catalog`: only active eligible SKU master rows grouped by Category/Sub Category; authoritative DP Rate and carton conversion metadata; assigned active Depot name; eligible batch stock totals; selected Party's own approved-undelivered remainder per SKU.

All values must be returned from canonical sources, not UI labels or client caches. Every response must include a request timestamp and a non-sensitive readiness status for each section. If a required source is not ready, return an explicit unavailable state rather than fabricated zeroes or empty values that look authoritative.

## 3. Scope enforcement

- Resolve `auth.uid()` on the server.
- Distributor actor: resolve the one active Distributor identity tied to that Auth user, then verify canonical Location, DB Point, Company/Concern membership, active Depot assignment and Party eligibility.
- Employee actor (RSM/ASM/SO): resolve active operational role and scope from canonical `user_scope_assignments` and parent ancestry. Do not infer role from `user_concern_memberships.role_key`, designation text, or client input.
- National/Zone/Division/Region/Area choices are intersections with the actor's authorized scope. A lower-level selection cannot broaden access.
- Admin access must use an existing explicit permission source; do not grant access based only on a role label or add a new role.
- Reject conflicting or duplicate active assignments, missing ancestry, inactive entities, tenant mismatch, missing membership, or unknown role aliases. Fail closed.
- Do not relax RLS on `supply_chain_distributors`, `team_directory`, or other shared tables to make the UI work.

## 4. Source constraints and known blockers

Repository audits currently show:
- `team_directory` contains text labels for Zone/Division/Region/Area/DB Point and its base RLS is Admin-only. It is not a canonical Party UUID source and must not be opened to RSM/ASM/SO as a shortcut.
- `supply_chain_distributors` has Admin-only read policies in the inspected repository. Do not query it directly from the browser or weaken its RLS.
- The reviewed Distributor provisioning function does not create the required active Company/Concern membership.
- Phase 31B tenant enforcement is a guarded candidate and may be incompatible with existing Distributor provisioning; migration application state is unknown.
- The reviewed organization hierarchy is not durably linked to Company/Concern ownership. The owner has not selected global hierarchy, tenant-owned hierarchy, or explicit mapping-bridge model.
- Live schema, rows, active scope cardinality, and tenant/Depot mapping have not been verified against an authorized target.
- Financial source reconciliation is still gated. Pending bank evidence must not become spendable balance.
- Company bank-account approval/configuration source has not yet been verified for the target tenant.
- Depot stock read/availability and shared writer-lock protocol remain gated. Do not expose a stock figure as authoritative until the source and reservation arithmetic are validated.

Consequently, this contract does not authorize implementing or enabling the endpoint against Production now.

## 5. UI interaction contract

- On initial load request only the top-level authorized National options.
- When a parent changes, clear all descendant selections and the selected Party.
- Fetch only the next child level after its parent is selected.
- After Area selection, fetch only DB/Distributor records within that Area and actor scope.
- Selecting a Party displays the server-returned balance with its exact type/status label. If not verified, display `Not verified` / `Unavailable`, never 0.
- The Bank Information screen lists only returned approved receiving accounts. Account number auto-fills from the selected account and remains read-only.
- Payment evidence submission remains a separate write endpoint and must create a pending evidence record only. It must not post Advance Balance until the separately approved Finance policy is implemented.
- The NEXT action after payment evidence succeeds navigates to a fresh SKU page. It does not imply payment verification.
- SKU rows render Category → Sub Category → SKU, with one row per SKU containing SKU name/code, Party-specific approved-undelivered marker, Depot Stock, Unapproved Demand, Depot Approved Undelivered, Available Stock, and inline DO Quantity.
- The party-specific marker is informational only and must not be added to stock, balance, or new DO totals.
- SKU DO values remain editable if draft total exceeds Available Balance. Server-side submit performs final atomic stock and balance checks.

## 6. Required tests before wiring

1. National actor sees only authorized National branches; no cross-scope IDs accepted.
2. Zone/Division/Region/Area cascades return only active descendants.
3. RSM, ASM and SO scopes each enforce exact ancestry and cannot enumerate peers outside scope.
4. Distributor actor resolves only self and cannot choose another DB/Distributor.
5. Unknown/conflicting active roles and memberships fail closed.
6. Tenant mismatch or cross-tenant Depot fails closed.
7. Inactive Distributor, Area, DB Point, Depot, bank account, or SKU is excluded.
8. Bank account number is sourced from approved configuration and never client-supplied.
9. Pending/unverified/reversed payment is excluded from spendable balance.
10. Party-specific approved-undelivered quantity is filtered by Party + SKU and reflects partial dispatch.
11. Stock figures do not double-subtract reservations and are not returned as authoritative until shared writer coordination is proven.
12. No direct browser SELECT path bypasses RLS.
13. Response contains no other Party's balance, payment, order or undelivered data.

## 7. Release gate

Do not wire the live service, create permissions/memberships, modify shared provisioning, apply migrations, or deploy until:
- Model B organization mapping is selected: Company → Concern → Zone → Division → Region → Area → DB Point → SO. Its live schema ownership links and migration state must still be verified and completed;
- a read-only live preflight confirms exact migration state and source schema;
- Distributor provisioning/membership remediation is separately approved and reviewed;
- operational role aliases and scope cardinality are verified;
- bank account and Finance balance sources are reconciled;
- Depot stock source and writer concurrency protocol are approved;
- the endpoint has reviewed authorization tests and RLS/Edge Function security tests.

Until then, keep the UI in explicit disconnected/empty-state mode. Never substitute mock or hardcoded production-looking records.


## 8. Frontend response contract added (2026-12-27)

The branch now contains:
- `src/domain/primaryDemandReadContract.ts`: typed response envelopes for hierarchy, parties, bank accounts and catalog; explicit readiness states; timestamp checks; and a guard that rejects data attached to unavailable sections or missing data on ready sections.
- `src/domain/primaryDemandReadContract.test.ts`: unit tests for valid envelopes, missing readiness metadata, misleading unavailable payloads, malformed catalog data, and safe display of verified numeric values.

This is a response-shape validator only. It does not call Supabase, authorize a user, prove tenant/scope membership, or make any live source authoritative. The React page remains disconnected until the approved server-side read endpoint and its authorization tests exist. Null or unavailable values must remain unavailable, not be converted to numeric zero.

The previously selected Model B mapping is no longer an unresolved owner choice. The remaining blocker is implementation and verification of the Company/Concern ownership links, exact active assignments, Distributor identity/location/depot mapping, and the other source gates listed above.
