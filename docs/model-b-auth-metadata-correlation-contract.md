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

The recovery adapter currently receives an explicit `emailDomain` configuration and compares the candidate email to `reservedLoginId + "@" + emailDomain`, after trimming and lowercasing the email comparison.

- The email domain must come from an approved application configuration; it must not be guessed or embedded as an unverified product assumption.
- The exact reserved-login syntax and approved email domain are not established by this contract.
- Email comparison is case-insensitive after trimming. Metadata comparison remains exact.
- A matching email alone is never sufficient to bind an Auth identity.

Before wiring the create path, the owner must approve the email domain, login-ID format, and whether the email normalization rule matches the existing account/login policy.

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

- Approve the canonical Auth email domain.
- Confirm the reserved login ID format and case policy.
- Confirm the uniqueness/locking mechanism for reserving login IDs in the durable coordinator.
- Confirm whether any existing Auth accounts use the same email convention and how collisions are handled.
- Define the create adapter's exact metadata payload and verify it is attached atomically with Auth identity creation.

No live Supabase Auth identities, project settings, secrets, database objects, or deployments are changed by this document.
