# Primary Order / Invoice V3 — PostgreSQL Compatibility & Migration Preflight Review

## Status

Static source review completed against the committed V3 draft and repository preflight query. This is NOT a PostgreSQL parser result, disposable-database migration test, or live Supabase inspection. No migration was executed.

## Source-level checks performed

- Confirmed all six PL/pgSQL trigger functions have paired dollar-quote delimiters after correcting two malformed delimiters in the V3 draft.
- Confirmed the invoice header candidate key includes invoice ID, source order ID, Distributor Location, Company, Concern and Distributor.
- Confirmed invoice-line FK binds invoice + source order + Location + tenant + Distributor.
- Confirmed invoice-line source FK binds exact source order line + order + Location + tenant + Distributor + SKU.
- Confirmed the order-line candidate key covers the source FK column set.
- Confirmed both applicable-VAT CHECK branches explicitly reject a NULL VAT rate.
- Confirmed idempotency result FK binds actor to the order submitter and the fingerprint check rejects non-lowercase-hex characters.
- Confirmed invoice approval status/approver metadata is frozen while the approval workflow remains unapproved.
- Confirmed the draft enables RLS and revokes direct table privileges from PUBLIC, anon and authenticated.
- Confirmed the file remains under supabase/drafts and contains explicit NOT EXECUTED / non-deployable statements.

## PostgreSQL compatibility notes

The draft uses standard PostgreSQL features: composite UNIQUE constraints and foreign keys, numeric precision, CHECK constraints, PL/pgSQL row triggers, IS DISTINCT FROM, regular-expression match, and RLS enablement. These features are supported by PostgreSQL versions used by Supabase, but the target project's actual PostgreSQL version and extensions were not inspected.

The dollar-quote correction is a source-level correction only. It does not prove the complete SQL parses or applies successfully. Candidate key order, relation names, referenced column types, trigger semantics and privileges must still be tested against a disposable database matching the target version.

## Migration preflight review

The existing read-only preflight script performs catalog SELECTs for:
1. Migration-history relation presence.
2. Shared and Primary relation existence.
3. Exact columns, types, nullability and defaults.
4. Primary constraints and validation state.
5. Index definitions.
6. Table owners and RLS enabled/forced state.
7. RLS policies.
8. Triggers on Primary and shared Depot tables.
9. Function signatures, owners, SECURITY DEFINER flags, settings and EXECUTE privileges.
10. Primary table grants.

It is catalog-only and does not inspect or certify row-level business-data correctness. It must be run only against a confirmed target project. The migration-history query must be adapted only after its actual relation and columns are verified.

## Remaining blockers

- No target project ref/environment was queried.
- No live migration history or actual deployed table schema was verified.
- No PostgreSQL parser or disposable database test was run.
- No Distributor/Location/Company/Concern/DB Point/Depot data reconciliation was run.
- No role/scope/membership values were verified.
- No RLS owner, service-role, BYPASSRLS or function privilege behavior was tested.
- No financial ledger or Depot stock writer concurrency protocol was verified.
- Trusted submit/invoice RPCs, amount/VAT calculator, read policies and workflow permissions remain absent or unapproved.

## Decision

V3 may proceed to a controlled disposable-PostgreSQL test after the target PostgreSQL version and shared schema assumptions are confirmed. It must NOT be copied to supabase/migrations, applied to Supabase, or deployed to Production without separate explicit approval.
