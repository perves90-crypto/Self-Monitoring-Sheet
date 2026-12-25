# Phase 25C — Identity, Login Eligibility & Display Identity Decisions

**Date:** 2026-12-23  
**Environment:** Repository design record; read-only verification against live Supabase  
**Production changes:** None. No Auth users, profiles, roles, directory rows, memberships, passwords, or tenant records were changed.

## 1. Confirmed canonical identity for the platform owner

The user explicitly confirmed that Employee ID **3308329** is their own identity and that this is the ID to use consistently.

A read-only live database query confirmed:
- Employee ID `3308329` is linked to Auth user `97dce10f-3eea-4300-8d13-e849a5d9e3e0`.
- That Auth identity uses `perves0608@gmail.com`, has an active profile and active legacy `admin` assignment, and has a recorded sign-in.
- A separate profile exists for Employee ID `03308329`, linked to a different Auth user and synthetic email `03308329@employee.self-monitoring-sheet.app`.
- The user identified **3308329**, not **03308329**, as their own account.

**Handling rule:** Treat `3308329` as the user's canonical Employee ID. Do not merge, rename, disable, delete, or reassign the separate `03308329` account based only on similar name or leading-zero normalization. Resolve that account's ownership separately before any change.

## 2. Login eligibility

The user previously approved login accounts for all **501 active Team Directory employees**. This is an approved business direction, not authorization to provision immediately.

Provisioning remains blocked until:
- all 501 directory records are reconciled to the canonical Zone → Division → Region → Area → DB Point hierarchy;
- Head of Business, PSM, blank and other unmapped designations receive approved role mappings;
- existing Profile/Auth identities are matched to their correct employees and Concern membership;
- the provisioning flow is made transactional, idempotent and tenant-aware;
- isolated tests and a controlled production plan are completed.

No account should be created, disabled, or backfilled as part of this documentation change.

## 3. Display identity convention

The user's name and canonical Employee ID remain stable. A context label in parentheses changes according to the active administrative context:

| Active context | Display name example |
|---|---|
| Concern Admin for T.K Food | `Md. Perves Hossain (T.K Food)` |
| Company Group Admin for T.K Group | `Md. Perves Hossain (T.K Group Admin)` |
| Platform Super Admin | `Md. Perves Hossain (Super Admin)` |
| Admin for another company | `Person Name (That Company)` |

Rules:
- One person keeps one global Auth identity and one Employee ID across companies and concerns.
- The parenthetical text is a presentation/context label, not a second identity, login ID, or authorization grant.
- The label must be derived from the active Company/Concern membership and verified role; never from user-editable profile metadata.
- Switching active company/concern updates the label to the corresponding verified context.
- A Super Admin label is shown only when the server-side role assignment authorizes Platform Super Admin.
- When several roles exist, display the role for the selected active context; do not imply that a display label grants permissions.
- Audit records continue to store the stable Auth user ID, Employee ID, and the actual role/scope at action time.

## 4. Current verified state and next engineering work

- Company/Concern/Brand schema and setup UI are merged and deployed (PRs #227 and #228).
- Live Company, Concern, Brand and Concern membership tables remain empty; no tenant registration has been performed.
- The next implementation phase remains identity and organization reconciliation, followed by tenant-aware membership/role integration and display-name rendering.
- Do not create the live T.K Group / T.K Food tenant or assign Concern Admin until the user explicitly approves the actual registration action after identity and authorization checks.

## 5. Safety boundary

This phase records decisions and verified facts only. It does not alter production data or confer any new administrative permission.
