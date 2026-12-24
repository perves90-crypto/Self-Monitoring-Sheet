# Phase 26 — Authorization helper dependency inventory

Date: 2026-12-24
Environment: production Supabase, read-only catalog queries
Project: `ezfgtfkdjcfhkblnmsxl`
Base commit: `736dcbd18d330d6965fadac53ced479b37b42bf7`

## Scope and safety

This follow-up scanned public PostgreSQL function definitions for textual references to the existing authorization helpers, checked public views for the same helper names, and inspected trigger registrations. It made no production DDL/DML changes, read no employee or stock rows, and did not change policies or function definitions.

This is a source-text inventory, not proof of complete dependency coverage. Dynamic SQL, external callers, client-side query composition, generated API usage, and indirect calls not present as searchable function text require separate review.

## Confirmed company boundary

The user confirmed that WEST, EAST, and HEAD OFFICE are organizational roots within the same company/concern. They must map to one company/Tenant, not three tenants.

This decision does not classify the six active primary assignments with a null `org_unit_id`. Their current roles are five `admin` and one `mis`. They must not be automatically converted to platform admins or assigned fabricated org units. Explicit classification as company/tenant admin, company MIS, platform-level role, or another approved scope is still required.

## Public function helper references found

The live scan found these public functions containing direct textual references to one or more of the audited helpers:

| Function | Helper reference(s) |
|---|---|
| `admin_import_team_directory_v5` | `is_team_admin` |
| `admin_upsert_team_directory` | `is_team_admin` |
| `can_access_org_unit` | self-reference |
| `can_read_team_directory_row` | `is_team_admin`, `is_global_admin` |
| `has_role_panel_access` | `is_team_admin` |
| `has_role_permission` | `is_team_admin` |
| `is_global_admin` | self-reference |
| `is_team_admin` | self-reference |
| `sales_entry_is_admin` | `is_team_admin` |
| `sku_stock_can_access_db_code` | `can_access_org_unit`, `is_team_admin`, `is_global_admin` |
| `sku_stock_can_edit` | `is_team_admin` |
| `supply_chain_can_view_demand` | self-reference |
| `supply_chain_can_view_depot_inventory` | self-reference, `is_team_admin`, `is_global_admin` |
| `target_achievement_area_options` | `can_access_org_unit`, `is_team_admin` |
| `target_achievement_create_db_point` | `can_access_org_unit`, `is_team_admin` |
| `target_achievement_delete` | `can_access_org_unit`, `is_team_admin` |
| `target_achievement_owner_options` | `can_access_org_unit`, `is_team_admin` |
| `target_achievement_report` | `can_access_org_unit`, `is_team_admin` |
| `target_achievement_save` | `can_access_org_unit`, `is_team_admin` |

The scan returned no public view definitions with direct textual references to these helper names. This does not prove there are no indirect dependencies through underlying functions or application queries.

## RLS policy dependencies to preserve

The previously recorded policy inventory identified seven current RLS policies directly calling `can_access_org_unit(...)`:

1. `work_calendar_days` — scoped calendar read.
2. `daily_sales_entries` — scoped sales read.
3. `approval_events` — scoped approval event read via the related sales entry.
4. `org_units` — organization unit read.
5. `user_profiles` — own profile or authorized team profiles.
6. `user_scope_assignments` — own or authorized team assignments, with a separate global-admin branch.
7. `monthly_targets` — target achievement scoped read, also using `has_role_panel_access` and `is_team_admin`.

These policies are cross-module dependencies. Replacing `can_access_org_unit` with tenant-aware logic without preserving existing sales, calendar, approval, team, and target visibility could break current operations or expose unrelated data.

## Trigger findings

The live trigger inventory confirmed the Depot inventory ledger's BEFORE UPDATE and BEFORE DELETE immutable trigger. Preserve this append-only guarantee in all future schema changes.

The existing demand and demand-line AI notification triggers were identified in the earlier live audit. Keep them intact and add regression tests for notification continuity when tenant-aware policies and workflow helpers are introduced.

## Migration design implications

- Do not alter `can_access_org_unit`, `is_team_admin`, or `is_global_admin` until every dependent policy and function has a reviewed replacement and regression coverage.
- Separate company/tenant membership from the global `user_profiles` identity directory.
- Keep the three confirmed organizational roots in one company boundary; map their descendants to that same tenant through reviewed data mapping, not name-derived logic.
- Explicitly classify the five org-unit-less `admin` assignments and one org-unit-less `mis` assignment before backfill.
- Preserve existing SO/ASM/RSM sales scope, calendar, approvals, team directory, SKU & Stock, Target & Achievement, Supply Chain demand workflow, AI notifications, and immutable stock ledger.
- Treat the seven RLS policies above and the nineteen function definitions listed in this document as a minimum dependency test set, not an exhaustive application inventory.
- No production migration, employee reassignment, or stock change is authorized by this documentation.

## Next safe steps

1. Complete the explicit classification of the six org-unit-less assignments.
2. Inspect the full source of all listed functions and their grants, plus all policy expressions and app RPC/query call sites.
3. Design the tenant-aware authorization model and synthetic fixtures for one-company/multiple-org-root, multiple-tenant isolation, multi-tenant users, company admin/MIS, and platform admin.
4. Run existing sales, calendar, approvals, team, SKU & Stock, Target & Achievement, and Supply Chain contract suites.
5. Request explicit approval before any production migration or data backfill.

## Acceptance

- [x] Confirmed one-company mapping for WEST, EAST, and HEAD OFFICE.
- [x] Read-only public function dependency scan completed.
- [x] Seven direct RLS policy dependencies retained in the inventory.
- [x] Depot ledger immutability trigger retained as a migration invariant.
- [ ] Six org-unit-less assignments explicitly classified.
- [ ] Application RPC/query call-site inventory completed.
- [ ] Tenant-aware replacement and full regression suite designed.
- [ ] No production schema or data changes performed.
