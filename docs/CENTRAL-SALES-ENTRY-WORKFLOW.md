# Central Supabase Sales Entry Workflow

## Scope

Migration `0008_central_sales_entry_workflow.sql` adds the shared server-side Sales/Order/IMS workflow without altering the legacy `daily_sales_entries` table or existing records. The React screens are not wired to these RPCs by this migration alone.

## Data model

- `sales_entry_reports`: one report batch per SO and reporting date; stores the original SO owner, actual entering user/time, delegation reason, status, hierarchy snapshot, approval, edit, delete and rollback metadata.
- `sales_entry_lines`: SKU-level Order and IMS quantities and values.
- `sales_entry_workflow_events`: append-only actor/employee/role/time history with before/after snapshots.
- `sales_work_calendar_rules`: recurring weekday status. Friday (PostgreSQL DOW 5) is initialized as weekly off, based on the confirmed weekly-off example.
- `sales_work_calendar`: date-specific working/off/holiday overrides. A date override takes precedence over the recurring weekday rule.
- `sales_entry_date_unlocks`: independent Admin switches for new-entry unlock and existing-entry edit unlock.

## Server-side rules

- One report per SO per reporting date; unique constraint prevents duplicate batches.
- Only the SO, the SO's assigned ASM, or the SO's assigned RSM can create a report for that SO. Delegated ASM/RSM entry requires a reason and records the authenticated actor separately from the SO owner.
- Normal submission opens at 1:00 PM Bangladesh time on the report date and closes at 9:00 AM on the next working day. The next working day is calculated using recurring weekday rules plus date-specific overrides. Friday is weekly off by default; Admin can change recurring rules.
- Admin can independently unlock new entries or editing existing entries for a selected date. Unlocking does not widen organizational scope or grant a role new capabilities.
- ASM or RSM in the assigned SO scope can edit/delete a pending report when the existing-entry edit unlock is enabled. Edit/delete require a reason and are audited. Delete is soft-delete.
- Either assigned ASM or RSM can approve. The row lock and status check make approval single-use; the other approver sees a closed item after approval.
- Admin rollback changes Approved to Pending Correction, clears the current approval fields, and preserves the old approval event and full audit history. The report is excluded from the approved-only report view until re-approved.
- `sales_entry_approved_report` exposes approved rows only and uses invoker security so underlying RLS still applies.
- Client writes are revoked on workflow tables. Mutations are through authenticated, permission-checked RPCs only.

## RPC contract

- `sales_entry_submit(p_so_unit_id, p_report_date, p_lines, p_entry_reason)`
- `sales_entry_edit(p_report_id, p_lines, p_reason)`
- `sales_entry_approve(p_report_id, p_note)`
- `sales_entry_delete(p_report_id, p_reason)`
- `sales_entry_admin_rollback(p_report_id, p_reason)`
- `sales_entry_admin_set_calendar_day(p_date, p_status, p_note)`
- `sales_entry_admin_set_weekday_rule(p_day, p_status, p_note)`
- `sales_entry_admin_set_date_unlock(p_date, p_new_entry, p_edit_existing, p_reason)`

Each `p_lines` item is an object with `sku_id`, `order_qty`, `order_value`, `ims_qty`, and `ims_value`.

## Deployment and integration notes

1. Review and apply migration 0008 in Supabase SQL Editor only after the PR is reviewed/merged.
2. Verify the Admin role is assigned through the existing `is_team_admin()` mechanism.
3. Confirm the Friday recurring off rule and configure date-specific holidays/exception working days in the Admin Work Calendar.
4. Wire Daily Sales Report, Approval Inbox, Admin Date Unlock, National Reports and Audit Trail to these RPCs and tables in a separate frontend integration change.
5. Do not use the old localStorage report cache as a source for shared or National reporting. National reporting must query `sales_entry_approved_report` only.
6. National read-only role mapping and Division/Zone/Region access alignment remain a separate authorization task; this migration does not grant global access to those roles.

## Important

This migration has been authored and statically reviewed in the feature branch, but it has not been executed against the live Supabase project. SQL runtime validation and end-to-end tests must be completed before production use.
