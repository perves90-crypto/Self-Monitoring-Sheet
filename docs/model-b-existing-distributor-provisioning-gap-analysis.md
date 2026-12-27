# Model B Distributor Provisioning: Existing-System Gap Analysis

Status: repository-source inspection only. No database migration was applied and no Supabase project was accessed or changed.

## Verified existing conventions

Inspected on the `main` branch:

- `docs/AUTHENTICATION-SETUP.md`
- `src/DistributionSetup.tsx`
- `supabase/functions/distribution-setup/index.ts`
- `supabase/migrations/0030_admin_distribution_setup.sql`
- `supabase/migrations/0031_distributor_auto_code_common_password.sql`

The existing Distributor provisioning implementation uses:

- Auth email alias: `<numeric-login-id>@distributor.self-monitoring-system.app`.
- Numeric DB Code / Login ID: 6–30 digits; DB Code and Login ID must be identical.
- Existing distributor Auth metadata: `display_name`, `employee_code`, and `account_type: "distributor"`.
- Distributor profile employee_code is the same generated login ID.
- Database uniqueness constraints and case-insensitive unique indexes cover DB ID, DB Code, Login ID, and employee code.
- The DB Code config stores the next code and encrypted common-password ciphertext.

This confirms the domain and numeric login convention are already present in the repository's legacy Distributor flow. It does not by itself approve changing that flow or guarantee the convention is the final policy for Model B.

## Critical allocator behavior

In migration `0031_distributor_auto_code_common_password.sql`:

1. `admin_allocate_distributor_code()` reads and returns the current `next_code`; it does not reserve or increment it.
2. `admin_create_distributor_setup()` later locks the config row, verifies the submitted code still equals `next_code`, creates the distributor records, and increments the sequence.

Therefore, two requests can receive the same candidate code from the allocator. The later database transaction rejects a stale candidate after the first transaction advances the sequence. This is not a durable request-scoped reservation and cannot safely serve as Model B's idempotent reservation primitive.

## Critical Auth / database ordering gap

The current `distribution-setup` Edge Function:

1. Calls `admin_allocate_distributor_code()`.
2. Creates the Supabase Auth user with the legacy email alias and legacy metadata.
3. Calls `admin_create_distributor_setup()` to persist the distributor/profile/scope records and advance the sequence.
4. Attempts `deleteUser()` if the database operation fails, including in the catch path.

The Auth create call does not attach `provisioning_request_id` or `reserved_login_id`. The function has no durable request record that can reconcile an Auth timeout or lost response. Compensating Auth deletion is not a safe recovery strategy when the Auth create outcome or database commit outcome is ambiguous.

Do not use this legacy function as Model B's integration-test target or as the implementation base for ambiguous-outcome recovery.

## Model B requirements before implementation

1. Introduce a durable coordinator request with an idempotency key and immutable request payload fingerprint.
2. Reserve a unique login ID for that request transactionally. The reservation must be persisted before any Auth create attempt and remain bound to that request across retries.
3. Preserve the established Distributor email alias convention unless the owner explicitly approves a migration to a different convention.
4. Create Auth identity with both `provisioning_request_id` and `reserved_login_id` in the original Auth create payload, alongside the existing profile metadata required by the product.
5. On timeout or lost response, reconcile by exact email + both metadata values, then read back by immutable Auth user ID.
6. Persist the Auth user ID and proceed only after successful exact read-back.
7. Never automatically delete or disable an Auth identity to compensate for an uncertain outcome.
8. Complete distributor master/profile/scope records and coordinator state through an idempotent, transactionally guarded database operation.
9. Enforce uniqueness at the database level and define explicit conflict/manual-review behavior.
10. Test concurrency, process restart, duplicate requests, Auth timeout, DB failure, and replay using a disposable Supabase project only after a separate explicit test authorization.

## Current safety state

- Read-only repository inspection only.
- No Auth users created, deleted, disabled, or modified.
- No migrations, RPCs, Edge Functions, secrets, project settings, or Production data changed.
- No integration tests were run against Supabase.
