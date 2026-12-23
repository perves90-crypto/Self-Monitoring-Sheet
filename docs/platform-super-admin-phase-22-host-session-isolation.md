# Phase 22 — Host Resolution and Session Tenant-Binding Regression Harness

**Status:** Synthetic isolated PostgreSQL test harness; no Production change is authorized.
**Purpose:** Turn the approved Host-per-Company architecture into executable regression contracts before any production implementation.

## Implemented synthetic contracts

- Resolve Company only from a canonical Host supplied by a trusted ingress/edge boundary.
- Normalize case and a terminal DNS dot; reject blank, unknown, and inactive Company Hosts.
- Restrict Host resolution to a synthetic edge-runtime role; anon and authenticated roles cannot invoke it.
- Bind an authenticated session to one Company and require active membership for that same Company.
- Prevent cross-Company session/token replay from exposing another tenant's rows.
- Permit the same employee code in different Companies while enforcing uniqueness within each Company.
- Verify SECURITY DEFINER helpers use a fixed schema-qualified search path.
- Verify Company-owned records are protected by RLS in the synthetic fixture.

## Test execution

GitHub Actions runs the fixture against a free PostgreSQL 17 service container. The SQL contains synthetic IDs and records only. It does not connect to Supabase, inspect live business rows, or use paid infrastructure.

## Explicit limitations

This SQL harness does **not** validate the actual HTTP ingress, trusted reverse-proxy configuration, forwarded-header spoofing, DNS/TLS, JWT signing/issuance, browser storage, or production Edge Functions. Those require separate application/edge integration tests before production rollout. A passing synthetic harness is necessary but not sufficient.

## Safety boundary

No Supabase migration, DDL/DML, Auth change, RLS change, grant, RPC, Edge Function deployment, or application deployment is performed by this phase. Existing T.K. Food records remain unmapped until owner-approved reconciliation. D13-02 is approved: each Concern must have a 100% unique Common Password, with no sharing between any two Concerns, including within the same Company. D13-03 through D13-05 remain pending until explicitly decided or verified. Market Return remains paused.
