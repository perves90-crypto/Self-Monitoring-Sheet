# Phase 25B — Employee Identity & Organization Reconciliation

**Review date:** 2026-12-23  
**Environment:** Live Supabase project `ezfgtfkdjcfhkblnmsxl` and repository source  
**Review type:** Read-only production SQL/catalog inspection + source review of account provisioning/login Edge Functions  
**Production changes:** None. No employee records, profiles, role assignments, Auth accounts, organization units, policies, functions, secrets or deployments were changed.  
**Privacy:** This report contains aggregate counts, role categories and internal structural findings only. No employee names, phone numbers, email addresses, passwords, hashes or personal Auth identifiers are copied.

## 1. Executive summary

The current Team Directory is not yet a complete login-ready identity and organization master. It contains 501 active directory rows, while only 11 user profiles and 11 Auth users exist. Ten directory employee IDs match profiles exactly after trim/case normalization; 491 active directory rows have no matching profile. This is not proof that all 491 need login accounts.

The largest structural blocker is organization readiness: the live organization tree has 112 units, but only one DB Point and one SO unit. In the directory, 500 of 501 rows have no DB Point value. The current account-creation function requires a complete hierarchy for SO/ASM/RSM accounts and refuses ambiguous or missing assignments. Therefore, bulk account provisioning before organization reconciliation would fail or create incorrect scopes.

No Company/Concern memberships currently exist. The identity model must not be treated as tenant-ready until directory/profile/role membership is designed together with Concern membership and verified login behavior.

## 2. Live identity counts

| Measure | Live count |
|---|---:|
| Team Directory rows | 501 |
| Active Team Directory rows | 501 |
| Inactive Team Directory rows | 0 |
| User Profiles | 11 |
| Active User Profiles | 11 |
| Inactive User Profiles | 0 |
| Auth users | 11 |
| Profiles linked to an Auth user | 11 |
| Profiles without an Auth user | 0 |
| Directory IDs matching a Profile employee code | 10 |
| Directory IDs without a matching Profile | 491 |
| Matching records requiring case/space normalization | 0 |
| Duplicate normalized directory Employee IDs | 0 |
| Duplicate normalized Profile employee codes | 0 |
| Synthetic employee login emails in Auth | 10 |

The 10 matched directory/profile employee codes are exact matches; no case/whitespace repair is currently indicated. One profile/Auth identity does not match a Team Directory employee ID. Its ownership and purpose must be resolved before tenant backfill; do not infer who it belongs to.

All 11 profiles have a valid Auth user. This is a positive integrity result, but it does not establish that all 501 directory members should receive accounts.

## 3. Team Directory composition

### Designation distribution

| Designation | Rows |
|---|---:|
| SO | 416 |
| ASM | 60 |
| RSM | 12 |
| Admin | 4 |
| AGM | 1 |
| DGM | 1 |
| DSM | 1 |
| Head of Business | 1 |
| MIS | 1 |
| PSM | 1 |
| RSI | 1 |
| Blank | 2 |
| **Total** | **501** |

The current `team-create-account` role mapper supports SO, ASM/ASI, RSM/RSI, DSM/SM, AGM/NSM, DGM, MIS, IT, Head of Sales and Admin variants. It does not currently map **Head of Business** or **PSM**, and blank designations cannot be mapped. These categories need an owner-approved role mapping; do not guess their access.

### Directory field gaps

| Field | Rows missing/blank |
|---|---:|
| Employee login ID | 0 |
| Email | 501 |
| Mobile | 6 |
| Zone | 0 |
| Division | 1 |
| Region | 1 |
| Area | 17 |
| DB Point | 500 |
| Reporting parent name | 501 |

Email being blank is not automatically a blocker because the current account function constructs an internal synthetic email from Employee ID. The missing DB Point values are a major blocker for SO account provisioning. Reporting-parent name is blank for every row and should not be treated as a reliable hierarchy source.

## 4. Organization hierarchy state

| Organization unit type | Total | Active |
|---|---:|---:|
| Zone | 3 | 3 |
| Division | 11 | 11 |
| Region | 21 | 21 |
| ASM Area | 75 | 75 |
| DB Point | 1 | 1 |
| SO | 1 | 1 |
| **Total** | **112** | **112** |

All 112 units have valid parent references; there are no orphan parent IDs. The hierarchy constraint currently requires Zones to be roots and every other unit to have a parent. Existing allowed unit types are zone, division, region, asm_area, db_point and so.

The hierarchy is structurally referentially valid but operationally incomplete relative to 416 SO directory rows and 500 missing DB Point values. A valid parent foreign key does not prove that the hierarchy is complete or that the directory's text assignments map to the correct unit.


### Canonical hierarchy path check

A read-only name-and-parent-path join was also run from Team Directory to the canonical Zone → Division → Region → Area → DB Point tree. It produced:

| Path result | Directory rows |
|---|---:|
| Full path matched through DB Point | 1 |
| Zone/Division/Region/Area matched, DB Point did not | 483 |
| Area did not match under the selected Region | 16 |
| Division did not match under the selected Zone | 1 |
| **Total** | **501** |

This confirms that the problem is broader than a blank DB Point field: 16 rows do not resolve to an Area beneath the directory's stated Region, and one row does not resolve to a Division beneath the stated Zone. The result is a name-and-parent join only; it does not prove that the intended business assignment is correct. All 501 rows require controlled exception review before backfill.

## 5. Existing role assignments

There are 12 role-assignment rows:

| Role | Total | Active | Inactive | Null org scope |
|---|---:|---:|---:|---:|
| admin | 5 | 5 | 0 | 5 |
| asm | 4 | 3 | 1 | 0 |
| mis | 1 | 1 | 0 | 1 |
| rsm | 1 | 1 | 0 | 0 |
| so | 1 | 1 | 0 | 0 |
| **Total** | **12** | **11** | **1** | **6** |

The current database constraint allows global/null scope only for selected roles such as admin, MIS, system_admin, national_admin and IT. Area/region roles require a concrete organization unit. One ASM assignment is inactive; it should remain historical and must not be reactivated or deleted as part of a tenant migration without approval.

The account-creation and account-preflight functions authorize their caller by checking for an active primary `admin` assignment. This is a legacy Head Office Admin gate, not a Company/Concern Admin authorization model. It must be replaced or tenant-bound before customer onboarding is considered complete.

## 6. Source review — account provisioning

Reviewed repository source:
- `supabase/functions/team-create-account/index.ts`
- `supabase/functions/team-account-preflight/index.ts`
- `supabase/functions/team-auth-admin/index.ts`
- `supabase/functions/employee-login/index.ts`

### Current provisioning behavior

1. Requires a valid bearer token and an active primary `admin` role.
2. Looks up an active employee in Team Directory by Employee ID.
3. Maps designation to a role.
4. Resolves the required Zone → Division → Region → Area → DB Point hierarchy.
5. For SO, finds or creates an SO org unit beneath the resolved DB Point.
6. Reuses an existing profile/Auth identity when safely matched, otherwise creates an Auth user with a random initial password and inserts a profile.
7. Deactivates previous active role assignments, then inserts one new primary assignment.
8. Writes an audit event.

### Provisioning risks and blockers

- **No Company/Concern membership creation:** the current account-creation flow creates a profile and operational role assignment but does not create a `user_concern_memberships` row. Concern-specific login/password resolution therefore remains incomplete for newly provisioned identities.
- **Non-atomic multi-step operation:** Auth creation, profile update/insert, role deactivation, new assignment and audit are separate requests. A later failure can leave a partially provisioned account. Move this sequence into a trusted transactional server-side operation before mass provisioning.
- **Global role gate:** active primary `admin` is checked without Company/Concern membership. This is unsuitable as the final tenant-aware authorization boundary.
- **Hierarchy dependency:** missing or ambiguous Zone/Division/Region/Area/DB Point values stop account creation. Current DB Point coverage is insufficient for bulk SO provisioning.
- **Designation mapping gaps:** Head of Business and PSM are not mapped; blank designations are rejected. These require a business-approved mapping.
- **SO unit creation side effect:** provisioning can create an SO org unit. This is currently performed before all later profile/assignment steps succeed; transactionality and audit coverage must be improved.
- **Role replacement behavior:** all active assignments are disabled before the new assignment is inserted. If insertion fails, the employee can be left without an active role. This must become atomic and preserve intended multiple/secondary assignments if the business model requires them.
- **No all-501 provisioning assumption:** the code supports account creation on an employee-by-employee basis; it does not establish which directory categories should receive logins.

## 7. Source review — account preflight

The preflight function is read-only and checks directory rows against Profiles/Auth users and active primary role assignments. It returns per-employee details to an authorized Admin, so its output must remain restricted to the appropriate admin scope.

A normalization defect was identified in the designation cleanup expression: the source uses a regex that matches a literal backslash-s sequence rather than general whitespace. Multiple spaces/tabs in a designation may therefore not normalize as intended. This should be corrected with a regression test.

The preflight currently derives an active assignment map by user ID. If multiple active primary assignments exist for a user, a Map silently retains only one; add explicit duplicate-primary detection and report it as a validation error rather than hiding it.

The preflight is not a complete authorization or tenant-readiness report: it does not prove Company/Concern membership, tenant ownership, or correctness of the full organization chain.

## 8. Source review — login and retired endpoint

- `employee-login` verifies the submitted Employee ID and password, loads the Profile/Auth user, then checks active Concern memberships and Concern-specific password records.
- Live Company/Concern and membership tables were previously verified as empty. Therefore no existing employee currently has a membership through the new Concern membership model.
- The login flow must not be considered validated for multi-tenant use until an approved mapping assigns each intended user to a Concern and tests prove that only that Concern's credential can authenticate the user.
- The old `team-auth-admin` source returns HTTP 410 and explains that the Global Common Password is retired. The deployed Edge Function inventory reports the function active; an active deployment with a 410 response is expected and is not itself evidence of a live credential endpoint.

## 9. Required business decision before provisioning

**Decision required:** Should every one of the 501 active Team Directory records receive a login account, or should login be limited to selected designations/operational roles (for example SO, ASM, RSM and specifically approved office roles)?

Why this matters:
- Creating 501 Auth accounts unnecessarily increases security and administration overhead.
- Restricting login without an approved role list may exclude people who need reports or approval access.
- The correct answer affects account provisioning, Concern membership, role mapping, password policy, onboarding and audit design.

No accounts should be provisioned and no directory/profile/role rows should be backfilled until this decision and the required Concern ownership mapping are approved.

## 10. Recommended engineering sequence

1. Obtain the login eligibility rule and approved mappings for Head of Business, PSM and any blank/unknown designation.
2. Reconcile all existing Team Directory rows to canonical Zone/Division/Region/Area/DB Point org unit IDs; report exceptions without modifying production.
3. Reconcile the 11 existing Profile/Auth identities to their correct directory records and intended Company/Concern; resolve the one unmatched profile through owner confirmation.
4. Design a tenant-aware identity model: global Auth identity, Company/Concern membership, Concern-scoped role assignment and operational org scope.
5. Make account provisioning transactional and idempotent; detect duplicate primary assignments and preserve history.
6. Add read-only preflight checks for tenant membership, org hierarchy, designation mapping, Auth/Profile linkage and duplicate scopes.
7. Test in an isolated database with representative SO, ASM, RSM, MIS, Admin, Head of Business and PSM cases.
8. Only after approval, plan a controlled production backfill with backup, rollback and post-migration verification.

## 11. Explicitly not done

- No production data was edited or deleted.
- No employee/Auth account was created, disabled or password-reset.
- No role or org assignment was changed.
- No Company/Concern ownership was guessed.
- No bulk login provisioning was run.
- No Market Return work or Super Admin UI work was started.

**Conclusion:** Phase 25B confirms that identity reconciliation must precede tenant migration. The immediate blocker is not merely missing Auth accounts; it is incomplete organization mapping, absent Concern memberships, and the need to decide who is actually eligible to log in.
