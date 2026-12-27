# IMS Unified Intelligent Management System — Master Implementation Specification

**Status:** Consolidated design baseline for implementation on `feature/ims-reminder-voice-alert`  
**Production status:** No production schema, data, Edge Function, or application change is authorized by this document.  
**Product navigation:** Main Menu → **IMS Management**  
**Official product name:** IMS Unified Intelligent Management System

## 1. Delivery approach

- Finalize the whole module as one coordinated system, not as separate user-facing stop/start releases.
- Implement on the isolated feature branch; preserve all existing Self Monitoring System modules and workflows.
- Use the existing Supabase Auth identity and organizational hierarchy. Do not create a second employee identity system.
- No paid service, paid API, subscription, SMS, WhatsApp, or credit-based voice engine.
- Production migration, Edge Function deployment, merge to `main`, and production app deployment require separate explicit user approval.
- The feature is not complete until code, Android build, tests, role-security tests, and integration verification are complete.

## 2. Navigation and submenus

Add **IMS Management** as a dedicated top-level Main Menu section, not under Settings. Its submenus are:

1. Dashboard
2. Device Registration
3. Device Management
4. Device Monitor
5. IMS Reminder
6. Voice Alert
7. Approval Monitor
8. Audit History

The Dashboard is the landing page. Use the existing app design system and responsive layout.

## 3. Dashboard and exports

### Device Database list
- KPI cards: Registered, Active, Offline, Pending Registration, Rejected, Revoked, and Health/Permission Blocked.
- KPI cards are clickable and open the corresponding filtered device list.
- Search by employee name/code and installation/device ID.
- Filters: role, zone, division, region, area, DB Point, device status, health state, and last-seen range, limited by the signed-in user's authorized scope.
- List columns: Employee Code, Employee Name, Role, Region, Area, DB Point, Device/Model, Battery, Network, Status, Last Sync, and Primary/Secondary designation.
- Selecting an employee name or device opens a dedicated full-page Device Details route (not a popup or side panel).
- Returning to the list preserves search, filters, sort, and page position.

### List export
- Provide Excel Download, PDF Download, and Print.
- Export either all records visible to the current role or only the currently filtered records; show the selected export scope before generating.
- Exports preserve active search/filter/sort and never exceed the caller's backend-authorized scope.
- Excel uses clear columns, date/time values, and a report metadata sheet or header.
- PDF uses A4 print-friendly pages, repeated table headers, page numbers, generation timestamp, and organization/report title.

### Full-page Device Details
- Sections: Employee Information; Device/Installation Information; Registration and Approval; Current/Last-known Health; IMS Reminder/Voice Alert Delivery History; Audit History.
- Clearly label stale/offline values with their observation timestamp; never display stale telemetry as live.
- Buttons: Back to Dashboard, Refresh Health, View Audit History, Download PDF, Download Excel, Print. Buttons are permission-aware.
- Device Details exports include employee/device identity, approval history, health snapshot and observation time, alert history, audit history, report generation time, and page numbering.
- PDF and print must hide navigation, controls, and unrelated UI. Excel must use separate, readable columns.
- Use the existing `xlsx` package for Excel. Use a free client-side PDF library or browser print-to-PDF with a real PDF download path; no paid converter.

## 4. Device registration policy and workflow

- Every SO, ASM, and RSM account requires at least one registered, approved, active installation before operational modules are accessible.
- An account without an approved active device can access only a restricted Device Registration and Approval Status experience; no sales, team, report, or operational data.
- Pending, rejected, revoked, and inactive devices do not satisfy the minimum-device requirement.
- Every app installation is separately registered. A successful account login on another phone does not authorize that phone for alerts.
- Device limit is configurable by authorized Admin policy. Do not hard-code a maximum for ASM/RSM. Until an Admin sets a limit, allow additional devices subject to registration and approval.
- Generate a random installation-scoped identifier. Never use IMEI, phone number, GPS, contacts, call logs, personal files, or unrelated device identifiers.
- Capture only necessary metadata: authenticated user ID, employee code/name snapshot, role/scope snapshot, installation ID, manufacturer/model, OS/app version, registration timestamp, status, reviewer/reason, activation/revocation, and primary/secondary label.
- No password, service-role key, or long-lived general-purpose secret may be stored in application-readable storage.

### Approval routing
- SO registration: assigned ASM reviews and records Approve/Reject recommendation plus reason; request is forwarded to assigned RSM regardless of ASM recommendation; RSM makes final decision.
- ASM registration: assigned RSM is the final approver.
- RSM registration: assigned Division Manager is the final approver.
- Admin/system-admin device requests must be approved by a different authorized administrator; never self-approve.
- If the expected approver is missing, inactive, ambiguous, or outside the valid parent hierarchy, do not bypass approval. Hold the request in an Admin exception queue and flag the missing assignment.
- Admin override is a separately granted capability and must record mandatory reason, before/after state, actor, and timestamp.
- Primary/Secondary is a management designation, not an authorization shortcut. Changing it is audited.
- A user may report a lost device; revocation must be available to authorized administrators and must immediately remove alert eligibility.

## 5. Device Management

- Show registered devices by authorized organization scope.
- Support approve/reject/forward decisions only for the correct approver and stage.
- Support activate/deactivate, revoke lost/replaced device, mark Primary/Secondary, and view history according to explicit capability.
- Enforce at least one approved active device for SO/ASM/RSM operational access; if the last active device is revoked, the user returns to restricted registration-only access.
- All state changes are server-side RPC/Edge Function actions with concurrency protection and append-only audit events.

## 6. Device Monitor and telemetry

Per installation, record timestamped observations where Android supports them:
- last heartbeat, last successful sync, last online;
- battery percentage and charging state;
- network type/connectivity and internet reachability;
- notification permission, exact-alarm capability, background/battery restriction;
- TTS/voice capability and last alert attempt/result;
- app version, OS version, manufacturer/model.

Health states: **Healthy, Warning, Offline, Stale, Permission Blocked, Unknown**. Define stale thresholds centrally and show the last observed timestamp. Device-reported values are diagnostics, not proof of device integrity. Never collect GPS or personal content.

## 7. IMS Reminder policy and delivery

- Time zone: Asia/Dhaka.
- SO reminder window: 8:00 PM through 8:00 AM, on operational working days only.
- RSM configures the reminder interval for each assigned Region. Default interval: 10 minutes; authorized policy can change it. Store and validate interval centrally.
- Stop reminders only after the backend confirms a successful central IMS submission for the canonical reporting date, or at 8:00 AM.
- Use `public.sales_work_calendar` as the only operational calendar source. The existing calendar treats unlisted dates as Working Day; explicit Weekly Off/Holiday dates are skipped. If calendar fetch fails or a status value is unknown, fail safe (do not schedule) and flag Admin.
- Use the canonical 9:00 AM Asia/Dhaka reporting-date rule from `src/domain/reportingDate.ts`; the 8 PM–8 AM cycle belongs to one reporting date across midnight.
- No Friday-specific logic.
- Backend creates idempotent reminder tasks; native Android schedules local notifications/voice. Deduplicate across retries, app restarts, devices, and date boundaries.
- Keep a delivery attempt/result log. Never infer successful delivery from merely creating a notification.

## 8. Voice Alert rules

- SO: voice reminder for own IMS submission only.
- ASM: from 7:00 AM, announce each SO who has not submitted IMS for the current canonical reporting date, including SO name and assigned Area/DB Point. Scope strictly to the ASM's Area.
- RSM: no list of SO names. At 8:00 AM, only if pending IMS approval records exist, announce responsible ASM name/Area and the live count of pending approval records attributed to that ASM within the RSM Region.
- The current Sales Entry workflow is a shared single approval: assigned ASM, RSM, or Division Manager may approve the same pending report. Do not invent a sequential ASM-then-RSM sales approval stage. RSM counts are read-only aggregation of actual `pending_approval` records by responsible ASM scope.
- Use free Android on-device Text-to-Speech, preferably Bengali voice if installed; provide a clear fallback if Bengali TTS is unavailable.
- Only approved, active, alert-eligible devices receive managed alerts.
- Head of Sales is read-only and does not receive approval/configuration privileges by implication.

## 9. Android architecture and limitations

- Existing app is Vite + React and has no Android/Capacitor project. A browser tab cannot guarantee background/locked-screen voice after browser closure or logout.
- Add a free native Android wrapper (Capacitor + Kotlin plugin or equivalent) for installation identity, secure device credential storage, local alarm/WorkManager scheduling, notifications, TextToSpeech, permission diagnostics, and supported boot rescheduling.
- Use Android Keystore-backed device-scoped credentials; do not store passwords or Supabase service-role keys.
- To support reminders while the user is logged out, use a narrowly scoped, revocable, installation-bound alert credential that can fetch only that device's authorized alert schedule/content. It must not grant general application data access. Revocation disables it immediately on next server contact.
- Cache only the minimum signed schedule/content needed for offline local alerts; refresh when network is available. Do not cache broad employee or sales datasets.
- Use exact alarms only when permitted by Android; otherwise show the actual scheduling limitation and fallback. Respect notification, alarm, battery optimization, and OEM settings.
- Do not promise operation after Force Stop, uninstall, permission revocation, device power-off, or OEM restrictions.
- Build APK using free GitHub Actions runners and distribute as a verified workflow artifact/release only after build/signing approach is confirmed. Do not introduce paid build services.

## 10. Approval Monitor and Audit History

- Approval Monitor shows device registration approval queues and statuses, plus read-only IMS submission/approval status relevant to reminders.
- Do not alter the existing Sales Entry approval workflow.
- Audit History is append-only and records registration, approval/rejection/forwarding, admin override, primary/secondary changes, activation/revocation, policy changes, telemetry health transitions, reminder generation, alert delivery attempts/results, and permission diagnostics.
- Include actor, role, scope, timestamp, action, reason, entity ID, and safe before/after metadata. Do not store secrets or personal device content.

## 11. Roles, scope, and exception handling

- SO: own devices only.
- ASM: own devices plus SO devices in assigned Area.
- RSM: own devices plus ASM/SO devices in assigned Region.
- Head of Sales: read-only SO device visibility only, via an explicit capability assignment; no such active role was found in the current role-assignment audit, so do not infer a person or role.
- Head Office/Admin: all authorized device records and management actions according to explicit capabilities.
- Division Manager: assigned hierarchy and RSM device approval responsibility only unless additional capability is granted.
- Existing global roles include admin, system_admin, national_admin, MIS, and IT. Device-management capabilities must be explicit; do not grant all write actions merely because a user has broad read access.
- Every read/write must be enforced by Supabase RLS and trusted server-side functions; UI filters are not security.
- If Area/Region has no assigned ASM/RSM, place affected requests/alerts in an Admin exception state; do not silently widen scope or skip required approval.

## 12. Proposed backend objects and security contract

Proposed new tables (names may be refined during migration design):
- `ims_device_registry`: one row per installation; owner, installation ID, metadata, status, designation, timestamps.
- `ims_device_approval_events`: append-only recommendation, forwarding, decision, reason, actor, and stage.
- `ims_device_telemetry`: timestamped health observations.
- `ims_device_role_permissions`: explicit scoped capability grants (including Head of Sales read-only capability).
- `ims_reminder_policies`: Region interval, enabled state, schedule policy, editor and audit metadata.
- `ims_reminder_jobs`: idempotent server-generated reminder/voice tasks keyed by device, user, reporting date, alert type, and scheduled slot.
- `ims_alert_delivery_events`: delivery attempts/results and diagnostic reason.
- `ims_device_audit_events`: append-only device/security/policy audit.
- `ims_device_alert_credentials`: hashed/revocable installation-bound alert credential metadata; raw credential only delivered once and stored securely on Android.

Security contract:
- RLS for scoped reads; direct client writes to privileged state are denied.
- Registration, approval, revocation, policy mutation, and alert credential issuance happen through authenticated, authorization-checked RPC/Edge Functions.
- Every privileged function validates `auth.uid()`, active role/scope, hierarchy, approver stage, and target device ownership.
- Avoid SECURITY DEFINER without fixed search_path, explicit EXECUTE grants, and tests.
- Add indexes for owner, installation ID, status, org scope, observed_at, reporting date, idempotency key, and audit chronology.
- Add retention limits for high-volume telemetry/delivery events; keep security audit retention separate and longer.

## 13. Verified live audit findings (2026-12-26)

- Repository default branch is `main`; working branch `feature/ims-reminder-voice-alert` exists at commit `fdbc5f985bac4ed553b95d9befa0941e3e15050c`.
- `package.json` confirms Vite + React + Supabase JS + XLSX; no Capacitor/Android dependency is present.
- `src/App.tsx` centralizes navigation in `PageName`, `routablePages`, and `menuSections`.
- `src/WorkCalendar.tsx` reads `sales_work_calendar`; unlisted dates are treated as Working Day in the existing UI.
- Current active assignments observed: 418 SO, 59 ASM, 15 RSM; active global/admin roles include admin, system_admin, national_admin, MIS, IT, plus zone_manager and division_manager.
- Organizational parent chain observed: SO → DB Point → ASM Area → Region → Division. ASM is assigned to ASM Area; RSM is assigned to Region.
- The current data has SO-containing Areas without an assigned ASM and SO-containing Regions without an assigned RSM. These are exception cases; never auto-approve or broaden scope.
- No active Head of Sales role assignment was found.
- Current `sales_entry_approve` permits assigned ASM, RSM, or Division Manager to approve the same `pending_approval`/ `pending_correction` report; this is one shared approval action, not a sequential two-stage process.
- Existing central Sales Entry is `src/CentralDailySalesReport.tsx`; reporting date rolls at 9:00 AM Asia/Dhaka.
- Existing Edge Functions include employee-login, team/account administration, company-concern setup, and AI insights; no IMS device/reminder function exists.
- Existing database migrations include AI Notification Center and other current features; no IMS device registry schema exists.
- No production changes have been made by this audit.

## 14. Required test gates

- Unit tests for reporting-date rollover, calendar semantics, interval validation, health freshness, status transitions, idempotency, and export filtering.
- RLS tests for SO/ASM/RSM/Admin/Division Manager/Head of Sales capability and cross-area/cross-region denial.
- Approval tests: SO ASM recommendation always forwards; RSM final decision; ASM→RSM and RSM→Division Manager own-device approval; no self-approval; missing approver exception queue.
- Device tests: first-login restricted gate, multiple installation registration, revoke last active device, replacement, duplicate ID, offline telemetry, stale data, permission blocked.
- Reminder tests: 8 PM–8 AM, 7 AM ASM alert, 8 AM RSM summary, work/off days, missing calendar fetch, cross-midnight canonical date, successful submission stop, duplicate retries, logged-out device-scoped alert credential.
- Android tests: locked screen, app background, boot reschedule, exact-alarm permission denied, notification denied, TTS unavailable, battery optimization, no network, force-stop limitation.
- Export tests: filtered list Excel/PDF/Print; individual Device Details PDF/Excel/Print; multi-page page numbers; role-scope leakage denial.
- Build gate: web `npm test`, `npm run build`; Android debug/release APK build and installation smoke test.

## 2026-12-26 live organization and approver-resolution audit

Read-only audit of the live organization hierarchy confirms the expected parent chain:
- SO assignment unit: `so`; parent: `db_point`; ancestor chain includes `asm_area → region → division → zone`.
- ASM assignment unit: `asm_area`; parent: `region`; ancestors include `division → zone`.
- RSM assignment unit: `region`; parent: `division`; ancestor includes `zone`.

Active primary assignment snapshot at audit time:
- SO: 418 users.
- ASM: 59 users.
- RSM: 15 users.
- No active primary Head of Sales role assignment was found. The read-only Head of Sales dashboard permission is implemented as an explicit `head_of_sales` role; an Admin must assign that role to the correct person before it becomes visible.

Approver resolution audit (same active primary assignment snapshot):
- SO → assigned Area ASM: 329 have exactly one active primary ASM; 89 have no assigned active primary ASM; none have multiple.
- ASM → assigned Region RSM: 50 have exactly one active primary RSM; 9 have none; none have multiple.
- RSM → assigned Division Manager: 0 have exactly one; all 15 have no active primary Division Manager in their parent Division; none have multiple.
- The only active primary Division Manager assignment found in this snapshot is under the MYMENSINGH Division, which does not resolve an approver for the audited RSM regions.

Safety decision:
- Never auto-select an unrelated approver and never self-approve.
- If no unique approver resolves, route the registration to `pending_admin_exception` with the missing-scope reason and keep the device non-operational until an authorized Admin resolves it.
- Do not modify live organizational assignments as part of IMS device work. Admin exception handling is the safe fallback until the organization owner corrects or confirms the approver mapping.

## Native installation proof and access enforcement

- Every SO/ASM/RSM operational PostgREST request must include a fresh HMAC proof generated by a per-installation secret encrypted by Android Keystore.
- The backend stores the proof secret only in the non-API-exposed `private.ims_device_secrets` table; direct client privileges are revoked.
- The CORS-approved `x-client-info` header carries the installation UUID, timestamp, and HMAC signature. RLS verifies the signature, active device status, active profile, and current primary role/scope.
- The same proof is required for logged-out background alert polls and delivery receipts. A copied alert credential alone must not authorize another phone.
- A device proof key cannot be replaced by a second installation. Revoking/rejecting/inactivating a device revokes its proof key and background alert credential.
- This is app-level cryptographic device binding; rooted or modified Android devices are outside the guarantee. No paid attestation service is required.

## Dashboard detail and exports

- Device name/employee-name click opens a separate full-page Device Details view, not a modal.
- Device Details includes a back-to-Dashboard action and PDF/Print plus Excel export.
- The Dashboard device list has its own Excel download and PDF/Print output.
- The individual detail export and list export must respect the same RLS-scoped device set and active filters.


## 14. Owner-approved decision register — 2026-12-26

The following decisions were explicitly approved by the owner and supersede conflicting earlier draft defaults in this document.

### 14.1 SO reminder stop and daily window
- SO reminder window is **8:00 PM through 9:00 AM Asia/Dhaka** on working days. This corrects the earlier 8:00 AM draft cutoff.
- Stop the SO reminder immediately after a successful IMS Submit, even if the submitted report remains pending approval.
- If submission fails, reminders remain eligible.
- If offline submission is accepted and safely persisted in the device's local queue, stop local reminders for that reporting date and mark the submission as awaiting sync; show central confirmation only after successful server synchronization.
- If local persistence fails, do not stop reminders.
- All submissions and sync retries must use a stable idempotency key to prevent duplicate reports.

### 14.2 Schedule precedence
- Admin owns the Global Schedule. RSM can maintain a Regional Override only for their assigned Region.
- When Admin enables Global Override, it temporarily supersedes all Regional Overrides.
- When Global Override is disabled, the latest saved Regional Override resumes.
- Every policy change stores a version and append-only audit snapshot.
- The existing default interval remains 10 minutes; Admin/RSM can configure the permitted interval.
- No SO or ASM schedule-edit permission is implied.

### 14.3 Device reactivation
- Admin may reactivate devices globally; RSM only inside their Region; ASM only inside their Area.
- SO may request reactivation but cannot perform it.
- Any open security incident must be reviewed before reactivation. The action, reason, actor, scope, and before/after state are audited.

### 14.4 Device Health Score
- Score is 100 points: Reminder Service 30; Internet 20; Notification Permission 15; Voice/TTS 15; Battery & Background 20.
- Classification: Excellent 90–100; Good 75–89; Warning 50–74; Critical 0–49.
- Recalculate on status changes and periodic background health checks.
- Device Health Score is operational device health and must not directly reduce employee performance score.
- Admin controls the periodic health-check interval and offline-alert threshold. Low-battery alert default is 20%; offline alert default is 30 minutes, both configurable by Admin.

### 14.5 Alert escalation
- Initial alert is sent immediately to SO and the responsible ASM.
- If unresolved after 30 minutes, escalate to the responsible RSM.
- If unresolved after 60 minutes, escalate to Admin.
- Continued escalation uses the Admin-configured interval.
- Keep immutable alert history; record acknowledgement, assignment, resolution, actor, and timestamps. Do not mark an alert resolved without verified recovery.

### 14.6 Approved platform and security policies
- Timezone: Asia/Dhaka (UTC+6).
- Device credentials are installation-scoped, protected by Android Keystore, and validated server-side.
- Detect material device clock anomalies and reject stale/replayed request proofs.
- Use a retry/recovery queue for transient backend failures.
- Each active device has its own identity and schedule state; notification IDs are unique and duplicate notifications are prevented.
- Revalidate organizational scope after employee transfer.
- APK in-place update compatibility requires the same package ID and signing certificate; signing verification is deferred until the owner has a computer.
- Adopt a daily backup policy only to the extent supported by the current Supabase plan, with export-based recovery as a supplement. Restore is Admin-only and audited.
- Registration and approval audit records and security incidents are retained permanently (archived, not deleted); reminder event retention follows the configured retention policy; configuration versions are retained.

### 14.7 Implementation status and release boundary
- This approval finalizes requirements only. Development may proceed on `feature/ims-reminder-voice-alert`.
- No production migration, production data mutation, Edge Function deployment, merge to `main`, production web deployment, or APK release is authorized by this decision register.
- Any production-impacting action requires separate explicit owner approval.
