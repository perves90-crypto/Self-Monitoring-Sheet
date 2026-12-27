# Model B Stage B1 — Organization Tenant Columns Review Note

Date: 2026-12-27
Status: Draft SQL only; not executed

Draft: `supabase/drafts/primary-model-b-stage-b1-org-tenant-columns.sql`

## What the draft does

- Adds nullable `company_id` and `concern_id` to `public.org_units`.
- Adds a composite unique index on `(id, company_id, concern_id)`.
- Adds an index for tenant/parent traversal.
- Adds a NOT VALID composite FK from `(concern_id, company_id)` to `concerns(id, company_id)`.
- Adds a NOT VALID self-referencing composite FK from `(parent_id, company_id, concern_id)` to the same-tenant parent row.
- Uses `ON UPDATE/DELETE RESTRICT`.
- Contains no backfill, default tenant, NOT NULL constraint, RLS change, grant, function, or Primary Order enablement.
- Ends with ROLLBACK so the file is a review artifact, not a persistent schema change.

## Why nullable and NOT VALID

Legacy `org_units` rows do not yet have approved Company/Concern ownership. A default tenant or inferred mapping would risk cross-tenant exposure. PostgreSQL composite foreign keys also allow legacy rows with null tenant columns to remain during the mapping phase; newly mapped rows with both values populated are checked against the referenced keys.

A later stage must validate that both ownership columns are populated and validate all constraints after every legacy tree has an approved mapping. This draft intentionally does not do that.

## Review points before disposable execution

1. Confirm exact deployed definitions of `companies`, `concerns`, and `org_units` in the disposable schema. Repository migration files alone do not prove the target's current catalog.
2. Confirm `concerns(id, company_id)` has its expected unique constraint.
3. Confirm no constraint-name collision with an unrelated object.
4. Run the script in a disposable clone and inspect `pg_constraint.convalidated` for both added FKs before rollback.
5. Exercise valid same-tenant parent insert and invalid cross-tenant parent insert while tenant values are non-null.
6. Confirm legacy rows are unchanged and the transaction rollback removes the new columns, indexes and constraints.
7. Inspect query plans and index size on representative synthetic volume before considering rollout.

## Important PostgreSQL behavior / limitation

The self-parent composite FK enforces same-tenant parent identity only when the referencing key is fully non-null. It does not enforce allowed parent unit types, acyclicity, or effective-date/active-state rules. Those require separate database validation and transactional write paths.

The draft's Zone-root / non-root parent check is intentionally omitted because existing unit-type values and legacy exceptions must be inventoried before adding it as a permanent constraint.

## Acceptance and release gates

- No live execution has occurred.
- No legacy rows have been mapped.
- No constraints have been validated against a live database.
- Do not promote this draft to `supabase/migrations` until a disposable migration test passes and the exact migration is separately approved.
- Staging and Production remain unchanged.
