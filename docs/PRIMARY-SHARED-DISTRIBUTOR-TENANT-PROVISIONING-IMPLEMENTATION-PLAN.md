# Shared Distributor Tenant Provisioning — Implementation Plan

Date: 2026-12-26  
Status: DESIGN / APPROVAL GATES ONLY — NO CODE OR DATABASE CHANGE

## 1. Objective

Define a safe, staged correction for the existing shared Distributor provisioning path so a newly created Distributor has one consistent canonical Company/Concern identity across its Location, Distributor record relationships, operational role assignment and tenant membership.

This is a shared Distribution/Supply Chain master-data change. It is not a Primary-only workaround. Existing Supply Chain Demand workflows, data, screens, role behavior and navigation remain unchanged.

## 2. Current source incompatibilities

Repository review of migration 0031 and candidate Phase 31B establishes:

1. The current \`admin_create_distributor_setup\` inserts Distributor Location and Supply Chain role assignment without \`company_id\` / \`concern_id\`.
2. It does not create \`user_concern_memberships\`.
3. Phase 31B adds required tenant columns to shared Location, role assignment and demand records.
4. Phase 31B refuses to proceed while legacy Supply Chain rows remain unmapped.
5. The existing Edge Function creates an Auth user outside PostgreSQL, then invokes the database provisioning function; these two systems cannot be committed atomically.

Therefore do not apply Phase 31B first and hope the existing provisioning function continues to work. Do not patch only the Primary helper to bypass missing shared tenant identity.

## 3. Explicit unresolved business decisions

These items must be confirmed by the shared Distribution/Supply Chain owner and tenant/security owner before implementation:

- **Tenant selection source:** Is a Distributor created under one fixed Company/Concern, or can the authorized Admin choose among several? If selectable, what trusted Admin-to-tenant authorization source governs the choice?
- **Org hierarchy ownership:** Are Division, Region, Area and DB Point global organizational units or tenant-owned? If tenant-owned, where is the authoritative mapping stored?
- **Depot ownership:** Must the assigned Depot always belong to exactly the same Company/Concern? Confirm whether cross-Concern fulfillment is ever a supported business case. Default safe behavior is reject cross-tenant Depot.
- **Membership role:** \`member\` is the least-privilege proposal; tenant/security owner must confirm.
- **Role assignment cardinality:** Confirm whether one user may have more than one active operational assignment, and how a primary assignment is selected.
- **Admin authority:** Confirm the canonical source for Distribution Setup Admin permission. Do not equate a profile label or generic \`admin\` role string with authority to create a Distributor in every tenant.
- **Legacy mapping owner:** Identify who can approve the Company/Concern mapping evidence for each existing record.

No default tenant, automatic region-to-tenant inference, or fallback is permitted.

## 4. Target provisioning contract

### 4.1 Trusted request context

The browser may provide business fields and a tenant selection candidate, but the server must independently:
- authenticate the caller;
- resolve the actor using the verified bearer token;
- verify Distribution Setup authorization for the selected tenant;
- verify active Company and Concern and the Company–Concern relationship;
- validate DB Point hierarchy and Depot eligibility;
- reject missing, inactive, ambiguous or conflicting mappings.

The database function must not treat \`p_actor_user_id\` or service-role execution by itself as proof of human Admin authorization. The trusted Edge Function must pass a verified actor/tenant context through a narrowly protected service-only boundary, and the database must revalidate all relational constraints.

### 4.2 One relational transaction

After the Auth user exists, a single database transaction/RPC must create:
1. Distributor Location with canonical Company/Concern.
2. Distributor master linked to that Location and validated DB Point/Depot.
3. User profile.
4. Distributor operational \`user_scope_assignments\` row.
5. Tenant-bound Supply Chain Distributor role assignment.
6. Active \`user_concern_memberships\` row for the same user and exact Company/Concern.
7. Audit record with actor, operation ID and resulting canonical identifiers.

All rows must use the exact same Company/Concern pair. The Location's DB Point must match the Distributor's DB Point. The assigned Depot must satisfy the approved tenant policy. Membership is tenant access only; it grants no Primary submit, Supply Chain approval, Finance or Admin permission.

The DB Code sequence lock, allocation and all relational inserts must commit or roll back together. A failed insert must not consume a code.

### 4.3 Auth user orchestration

Auth Admin API creation is outside the PostgreSQL transaction. Use a durable operation state machine:
- \`PRECHECKED\`
- \`AUTH_USER_CREATED\`
- \`DATABASE_COMMITTED\`
- \`COMPLETED\`
- \`COMPENSATION_REQUIRED\`
- \`FAILED\`

A unique request key must prevent duplicate provisioning. Retry behavior:
- Completed request: return the same Distributor result.
- In-progress request: resume or report a recoverable state; do not create a second user.
- Database failure after a newly created Auth user: delete only that operation's newly created, still-unlinked Auth user.
- Compensation failure: retain an alertable recovery record; never silently ignore it.
- Existing/reused Auth user: never delete it as compensation.

Do not log passwords, password hashes, ciphertext, bearer tokens, access tokens or refresh tokens.

## 5. Recommended phased implementation

### Phase A — Read-only discovery
- Confirm actual deployed migration history and function signatures in an explicitly authorized target.
- Run schema preflight and tenant readiness inventory under read-only credentials.
- Inventory every legacy Supply Chain Location, role assignment, demand, demand line/event, Depot batch and Depot ledger row affected by Phase 31B.
- Record row counts, stable IDs and missing/mismatched tenant identity.
- Do not update any row.

Exit: exact target schema known and complete legacy exception inventory retained.

### Phase B — Tenant mapping approval
- Identify authoritative source evidence for each Company/Concern mapping.
- Approve hierarchy-to-tenant relationship and Depot policy.
- Obtain owner approval for each ambiguous/conflicting legacy record.
- Mark unresolved records blocked; do not guess.

Exit: every legacy row has an approved mapping or an explicit exclusion/remediation plan.

### Phase C — Shared provisioning revision
- Design a versioned replacement for the existing Distributor provisioning RPC and Edge Function contract.
- Preserve current input validations, DB Code allocation semantics, profile and operational assignment behavior, audit, and compensation safeguards.
- Add canonical tenant identity to Location and Supply Chain role assignment.
- Add exact tenant membership.
- Add operation idempotency and retry recovery.
- Keep existing Demand UI/workflow semantics unchanged.

Exit: static security review, function privilege review, rollback plan and staging approval complete.

### Phase D — Disposable PostgreSQL verification
- Use synthetic Company, Concern, org hierarchy, Depot, Auth users and Distributor records only.
- Test same-tenant success; cross-tenant, inactive, ambiguous and missing-tenant denial.
- Test membership exactness, duplicate/retry idempotency, concurrent DB Code allocation, transaction rollback and Auth compensation.
- Test RLS and role privileges.
- Run existing Supply Chain regression tests to prove the Demand workflow remains unchanged.

Exit: all disposable tests pass and evidence is captured. A test plan or static check is not a passing runtime test.

### Phase E — Staging rollout
- Apply approved migration set to isolated staging only after explicit approval.
- Deploy matching Edge Function/RPC version as a coordinated release.
- Test new Distributor creation and existing Supply Chain workflows.
- Verify idempotent retry and recovery operations.
- Run tenant readiness inventory again.

Exit: owner signs off on evidence and zero unresolved required mappings.

### Phase F — Production approval gate
Production requires a separate explicit approval covering exact migration IDs, function version, deployment window, rollback procedure and data-repair scope. No automatic Production rollout follows from staging success.

## 6. Legacy data migration rules

- Never infer Company/Concern from DB Code, DB name, phone number, Division, Region, Area, Depot or the current user's membership.
- Never populate all legacy rows with one default tenant.
- Never delete or recreate Distributor Locations to avoid mapping.
- Do not overwrite an existing non-null tenant pair if it conflicts with approved evidence.
- Keep a before/after mapping ledger with source evidence, approver, timestamp, operation ID and affected row IDs.
- Backfill only through an explicitly approved, reviewed, idempotent migration with preconditions and rollback strategy.
- Phase 31B's current empty-table guard is not a legacy migration plan; it is a stop condition.

## 7. Required acceptance tests

| ID | Scenario | Expected result |
|---|---|---|
| TENANT-01 | Authorized Admin provisions in approved tenant | All shared records use same canonical tenant pair |
| TENANT-02 | Admin requests tenant outside their authority | Denied; no Auth/business record leak |
| TENANT-03 | Missing/inactive Company or Concern | Denied; no relational writes |
| TENANT-04 | Concern belongs to another Company | Denied |
| TENANT-05 | Missing or ambiguous tenant source | Denied; no default fallback |
| TENANT-06 | Cross-tenant/inactive Depot | Denied under approved Depot policy |
| TENANT-07 | DB Point hierarchy mismatch | Denied |
| TENANT-08 | Location, role and membership tenant pair mismatch | Transaction rollback |
| TENANT-09 | Membership already exists/conflicts | Idempotent same-result or safe conflict; never duplicate |
| TENANT-10 | Duplicate request retry | Same operation/result; no second Auth user or code |
| TENANT-11 | Concurrent code allocation | Unique sequential allocation, no duplicate |
| TENANT-12 | Relational failure after Auth creation | Newly created unlinked Auth user compensated or recovery state recorded |
| TENANT-13 | Compensation attempts existing Auth user | Existing user is never deleted |
| TENANT-14 | Tenant membership without explicit Primary grant | Primary Submit denied |
| TENANT-15 | Existing Supply Chain Demand workflow | Existing behavior/data unchanged |
| TENANT-16 | Cross-tenant read/write attempt | RLS and server authorization deny |

## 8. Rollback and recovery

- Keep previous Edge Function/RPC versions available for controlled rollback, but do not roll back schema columns or tenant backfills blindly.
- Use additive, forward-compatible schema changes where possible.
- If the new provisioning path fails before DB commit, recover or compensate its Auth operation according to operation state.
- If database commit succeeds but response is lost, retry must return the committed Distributor result, not create another.
- If a tenant mapping is found incorrect after commit, block the account from Primary eligibility and run an approved audited correction; do not silently rewrite tenant identity.
- Never remove tenant columns or memberships as a quick rollback if dependent records have been created.

## 9. Separation from Primary activation

Even after shared provisioning is corrected, Primary Submit remains separately gated on:
- verified active tenant membership;
- canonical Distributor/Location/Depot consistency;
- approved Primary role/scope mapping;
- explicit Primary Submit permission grant;
- authoritative financial balance and payment reconciliation;
- shared Depot stock writer coordination and reservation locking;
- reviewed Submit RPC, RLS, function owner and executable security tests.

Shared Distributor provisioning success does not itself grant Primary permission.

## 10. Current implementation status

- This plan is design only.
- No Edge Function, migration, RPC, SQL, role, grant, membership or data row was changed.
- No live Supabase query, PostgreSQL test or staging deployment was performed.
- Existing Supply Chain code and workflows remain untouched.
- Production change requires separate explicit approval.
