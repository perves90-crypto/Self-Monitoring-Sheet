# Database Architecture — Self Monitoring Sheet

## 1. Design goals
- Dynamic organization tree: Zone → Region → ASM Area → DB Point → SO. No application-level fixed counts or fixed dropdown arrays.
- PostgreSQL UUID primary keys; parent-child relationships and indexes support large organization trees.
- Historical sales rows store an organization snapshot (zone, region, area, SO) at submission time so transfers do not rewrite history.
- Explicit work-calendar status. A zero-sales day remains a Working Day unless explicitly marked Off Day.
- Monthly business cycle: previous month's 25th through selected month's final calendar day. Example: 25 Nov–31 Dec.
- Role-based data access enforced by Supabase Row Level Security (RLS), not only by hiding UI controls.
- Reports and exports use the same authorized, filtered dataset as the on-screen report.

## 2. Organization hierarchy

```text
Zone (parent_id NULL)
  └── Region (parent_id = Zone)
       └── ASM Area (parent_id = Region)
            └── DB Point (parent_id = ASM Area; permanent Area mapping)
                 └── SO (parent_id = DB Point)
```

Use `org_units` with `unit_type` and `parent_id`, not separate hard-coded tables or enums with a fixed number of records. The allowed unit types are validated by a CHECK constraint. Counts are not constrained. A unit may be deactivated rather than deleted when it has historical records.

## 3. Roles
- **SO**: own daily sales, targets, calendar, and reports.
- **ASM**: assigned ASM Area and all SOs under it.
- **RSM / Region Manager**: assigned Region and descendants.
- **Zone Manager**: assigned Zone and descendants.
- **National Admin**: all organization data and user/organization administration.
- **System Admin**: technical configuration and access administration.

An account may have more than one explicit scope assignment if business policy permits. Scope assignments are stored as data, not inferred from a display name.

## 4. Main entities
- `org_units`: all Zone, Region, Area and SO nodes.
- `user_profiles`: Supabase Auth user profile and status.
- `user_scope_assignments`: user role and the organization node they can access.
- `db_points`: represented as `db_point` organization units; retain stable identity and Area mapping.
- `sku_items`: product master.
- `monthly_targets`: target quantity/value per SO, SKU and cycle.
- `work_calendar_days`: explicit Working Day / Off Day status per SO and date.
- `daily_sales_entries`: submitted sales/IMS data with hierarchy snapshot.
- `approval_events`: optional workflow audit events.
- `audit_log`: administrative and sensitive data change history.

## 5. Calendar and cycle rules
For a selected cycle month, cycle_start = 25th of the previous month; cycle_end = last day of selected month. The visible daily monitoring columns may still display selected calendar month's 1st through last day, while work-day calculations use the cycle dates where the workbook rules require it. Store each actual date as DATE and each explicit day status. Never infer Off Day from zero sales, missing entry, holiday name, or absence of a memo.

## 6. Security
- Enable RLS on all user-facing tables.
- SO writes only own SO records.
- ASM/Region/Zone roles read descendants only within assigned scope.
- National Admin has company-wide read/reporting scope across all Zones; administrative write privileges are granted only through separately tested policies.\n- Submitted sales entries cannot change their SO owner, preserving the historical hierarchy snapshot after SO transfers.
- Sensitive role changes, hierarchy transfers, and target changes are audited.
- Do not put Supabase service-role keys in the web or Android client.

## 7. Performance
- Index parent_id, unit_type, active status, SO/date, cycle/SKU and hierarchy snapshot columns.
- Paginate large tables; never load all 5,000+ SOs or all daily transactions into one mobile view.
- Use server-side filtered queries and aggregate/report views or RPCs for large rollups.
- Searchable cascading selectors query children of the selected parent.

## 8. Implementation gates
1. Apply migration to a disposable Supabase project.
2. Seed test hierarchy with >5,000 SOs and verify inserts, search, pagination and report scope.
3. Test RLS with SO, ASM, Region, Zone and National test users.
4. Test transfer history and calendar edge cases.
5. Reconcile calculation formulas against the supplied Excel workbook before enabling production totals.

## 9. DB Point continuity
DB Point is a distinct permanent organization node below ASM Area. Its Area parent must not be changed through ordinary SO/user editing. If an SO leaves or is replaced, deactivate/transfer the SO assignment and attach the replacement SO under the same DB Point; never rename or re-parent the DB Point merely because the SO changes. Sales entries retain both the DB Point and hierarchy snapshot so reports can search history by DB Point code/name, date, SKU and SO. Changes to DB Point-to-Area mapping require a separately audited administrative correction, not an SO edit.
