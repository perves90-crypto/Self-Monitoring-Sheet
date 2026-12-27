# IMS Reminder & Voice Alert System

## Confirmed business requirements

### Schedule and calendar
- Time zone: `Asia/Dhaka`.
- Use the existing operational Sales Work Calendar. The current Work Calendar UI and Sales Entry database functions use `public.sales_work_calendar`; do not silently substitute the separate `public.work_calendar_days` table.
- Run only on dates marked as working days. Explicit `weekly_off`, `holiday`, or `off_day` dates are skipped. Calendar status must be read from the same source used by Sales Entry.
- SO reminder window: 8:00 PM through 8:00 AM.
- SO reminders follow the interval configured by the RSM for the Region.
- Stop SO reminders after a successful IMS submission is confirmed by the central backend, or at 8:00 AM.
- ASM pending-IMS voice alert begins at 7:00 AM.
- RSM has no voice alert for SO pending submissions.
- At 8:00 AM, RSM receives a voice alert only when one or more assigned ASM approvals remain pending.

### Voice content
- ASM: announce each SO with pending IMS, including the ASM's Area and the SO's name. Example: “আপনার যশোর সদর এলাকার আতিকুল ইসলাম এখন পর্যন্ত IMS দেননি।”
- RSM: announce the responsible ASM's name/area and the live number of SO IMS approvals still pending. Example: “আপনার যশোর এরিয়ার ASM মোঃ আশিকুর রহমান এখন পর্যন্ত ৪ জনের IMS Approve করেননি।”
- The RSM count is dynamic and must be computed from current pending records, not hard-coded.
- Bengali voice uses free, on-device Android Text-to-Speech. No paid voice API/service.

### Roles and scope
- SO receives only their own reminder.
- ASM receives names only for SOs inside their assigned Area.
- RSM receives counts only for ASMs/SOs inside their assigned Region.
- Admin can monitor/manage all authorized scopes.
- Head of Sales is read-only and does not receive approval/configuration powers by implication.
- All access must be enforced by backend authorization/RLS, not UI filtering alone.

### Android/device expectations
- Background/locked-screen reminders and voice require a native Android app layer; the existing browser app cannot guarantee execution after logout or browser closure.
- Use free Android capabilities (local scheduling, notifications, TextToSpeech, boot rescheduling where supported).
- Never claim reminders can survive Android Force Stop, uninstall, revoked permissions, device power-off, or OEM battery restrictions. Detect/report device health where possible.
- Existing authenticated app identity must be linked securely to a device installation; never store passwords or Supabase service-role credentials on-device.

## Verified implementation facts from current production audit

- Repository: `perves90-crypto/Self-Monitoring-Sheet`, default branch `main`.
- Frontend is Vite + React. `package.json` has no Capacitor/Android dependencies; repository search found no Android manifest/Gradle/Capacitor files.
- Central Sales Entry is `src/CentralDailySalesReport.tsx` and uses `sales_entry_reports`, `sales_entry_lines`, `sales_entry_submit`, and `sales_entry_approve`.
- Current report statuses include `pending_approval`, `approved`, `pending_correction`, and `deleted`.
- `sales_entry_submit` creates a central report; `sales_entry_approve` changes a pending report to `approved`.
- Current approval function permits the assigned ASM, RSM, or Division Manager to approve the same pending report. It is not a distinct sequential ASM-then-RSM approval stage. RSM's 8:00 AM count therefore needs to be defined against pending reports attributed to each ASM's Area/Region, without inventing an approval stage or changing existing permissions.
- Current Sales Entry reporting date rolls at 9:00 AM Asia/Dhaka (`src/domain/reportingDate.ts`). Reminder schedule crosses midnight and must use the backend's canonical reporting date rather than device-local date.
- Work Calendar UI (`src/WorkCalendar.tsx`) reads `sales_work_calendar`; the database also contains `work_calendar_days`, a separate table. Existing Sales Entry date/deadline functions use `sales_work_calendar`.
- Existing Notification Center uses `ai_notifications` and `ai_notification_recipients`, with role-scoped recipients and audit/event tables. It currently produces browser sound only after a user enables sound; it is not a native background voice engine.
- Supabase has `pg_cron` installed. One active job runs `ai_notification_run_scheduled()` every 15 minutes. No FCM/Android push setup was verified.
- Existing Supabase project has active Edge Functions for employee login/team management and AI insights; no IMS reminder/device-management Edge Function exists.

## Implementation guardrails / next technical work

1. Preserve current Sales Entry and approval workflow; query it as the source of truth.
2. Confirm the exact SO-to-ASM and ASM-to-RSM hierarchy from `org_units` and active `user_scope_assignments` before implementing voice aggregation.
3. Define idempotent backend reminder/escalation records and safe scheduling; do not add a second competing calendar.
4. Design RLS and audit history for device registration, ASM/RSM approval responsibility, reminder policy, device health and escalation delivery.
5. Add native Android shell and local scheduling/voice using free APIs; keep the existing web UI and Supabase authentication.
6. Add tests for cross-midnight reporting dates, off-days, missing calendar rows, duplicate delivery, submit/approve stopping conditions, role scope, and device offline/permission failures.
7. No production migration, function deployment, main-branch merge, or production deployment without explicit user approval.
