# Authentication Setup — Self Monitoring Sheet

## Login methods
The login screen accepts either:
- Registered Bangladesh mobile number (Supabase Auth phone/password).
- Employee ID (mapped to the deterministic Supabase Auth email alias `<employee-id>@employee.self-monitoring-sheet.app`).

Both identifiers authenticate the same Supabase Auth user and therefore use the same password. Employee IDs are normalized to lowercase before alias generation. Phone numbers are normalized to E.164 Bangladesh format.

## Required Supabase configuration
Set these web build/runtime variables:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Never place the Supabase service-role key in the web or Android client.

## Account provisioning requirements
Accounts must be created by a trusted administrator/provisioning process:
1. Create one Supabase Auth user with a confirmed phone number and password.
2. Set the Auth user's email alias to `<employee-id>@employee.self-monitoring-sheet.app` and confirm it. This lets Employee ID login and phone login resolve to the same Auth user.
3. Create the matching `user_profiles` row with `display_name`, `employee_code`, `phone`, and `is_active = true`.
4. Create exactly one active primary `user_scope_assignments` row with the correct role and organization scope.
5. Do not create a second Auth account for the same employee's second login identifier.

## Current implementation boundary
The client validates the authenticated session against an active profile and active primary role before showing the dashboard. The dashboard is hidden until authentication succeeds. Actual login requires the Supabase project URL/key and provisioned users; this repository does not contain production credentials or a service-role provisioning endpoint.

## Important security note
Do not expose a public RPC that returns an Employee ID-to-phone/email mapping. Provision and link identifiers in a trusted server/admin workflow. Apply the database migrations and test RLS independently before production use.
