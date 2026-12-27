# Model B Auth Metadata Correlation Contract

Status: implementation contract draft for review. This document does not authorize a live Auth write, migration, deployment, or Production change.

## Purpose

An Auth identity may be reconciled to a durable Model B provisioning request only when the identity carries both exact correlation values and its email matches the request's configured email policy. A timeout or missing response from Auth creation is an ambiguous outcome; reconciliation must happen before any further create attempt.

## Required Auth user metadata

The Auth identity created for a provisioning request must carry these exact `user_metadata` keys:

- `provisioning_request_id`: the durable coordinator request ID.
- `reserved_login_id`: the login ID reserved for that same request.

Both values must be non-empty strings. Matching is exact and case-sensitive for both metadata values. Missing, differently typed, or different values do not correlate.

The Auth creation path must attach both values as part of the original create request. A later metadata patch must not be used to make an unrelated/pre-existing identity appear correlated.

## Email correlation

The existing repository Distributor flow establishes this convention in `docs/AUTHENTICATION-SETUP.md`, `supabase/functions/distribution-setup/index.ts`, and migrations `0030` / `0031`:

- Email alias: `<numeric-login-id>@distributor.self-monitoring-system.app`.
- Login ID / DB Code: same numeric value, 6–30 digits.
- Existing Auth metadata includes `display_name`, `employee_code`, and `account_type: "distributor"`.
- The Model B adapter must receive the domain from explicit configuration, not hardcode it.
- Email comparison is case-insensitive after trimming. Correlation metadata comparison remains exact.
- A matching email alone is never sufficient to bind an Auth identity.

This is a verified existing-system convention, not a new product-policy approval. Preserve it for compatibility unless the owner explicitly approves a migration. See `docs/model-b-existing-distributor-provisioning-gap-analysis.md` for inspected source paths and legacy flow risks.

## Identity matching and outcomes

1. Scan Auth users using bounded pagination.
2. Do not report absence unless a short page proves the scan is complete.
3. If the scan ceiling is reached, or the provider returns an error/incomplete result, keep the outcome unresolved. Never interpret a partial scan as no identity.
4. Accept a candidate only when email and both metadata fields match the same request.
5. Zero exact matches means `outcome_unknown`, not permission to blindly retry Auth creation.
6. More than one exact match means `manual_review`; do not choose one arbitrarily.
7. Exactly one candidate must be fetched again by its immutable Auth user ID. The read-back ID and both metadata values must still match before binding.
8. Read-back errors remain unresolved; missing or mismatched read-back data requires manual review.

## Metadata lifecycle and duplicate prevention

- The coordinator's request ID and reserved login ID are the authoritative correlation pair.
- Those two Auth metadata values must be treated as immutable after identity creation.
- The create workflow must enforce one reserved login ID per durable request and must reject a second active request attempting to reserve the same login ID.
- The coordinator must persist the Auth user ID only after exact correlation and immutable-ID read-back succeed.
- Duplicate exact matches, conflicting reservations, or metadata mutation are quarantine/manual-review conditions. Do not automatically delete, disable, or adopt any identity to resolve them.

## Safety boundary

This is a read/reconciliation contract. The recovery adapter remains read-only and must expose no create, delete, disable, or update method. The legacy `distribution-setup` flow is not an integration-test target for this contract because it creates Auth before durable reconciliation and attempts compensating deletion on failure.

## Open decisions before implementation

- Confirm that Model B should preserve the existing Distributor email alias and numeric Login ID / DB Code convention.
- Confirm how the durable coordinator will reserve a unique login ID transactionally. The existing `admin_allocate_distributor_code()` only reads the next value; it does not reserve it.
- Confirm how existing Auth email collisions are handled.
- Define the create adapter's exact metadata payload, preserving existing metadata while adding both correlation keys atomically with Auth identity creation.

No live Supabase Auth identities, project settings, secrets, database objects, or deployments are changed by this document.
