# IMS Unified Intelligent Management System

## Product identity and placement
- Official product name: **IMS Unified Intelligent Management System**.
- Main navigation label: **IMS Management**.
- Place it as a dedicated top-level Main Menu section, not inside Settings.
- Initial menu areas: Device Registration, Device Management, Device Health, IMS Reminder Policy, Voice Alert Monitoring, IMS Submission & Approval Monitoring, and Audit History.
- Keep the full product name in the module landing-page heading and documentation; use the concise navigation label in the sidebar.
- The module is part of the existing Self Monitoring System application and must preserve its existing visual language, role permissions, and responsive layout.

## Mandatory device enrollment policy
- Every SO, ASM, and RSM user account must have at least one registered, approved, active phone installation linked to that exact authenticated user ID.
- An account with no approved active device must not access operational application modules.
- First login without an approved device may access only a restricted Device Registration / Approval Status flow. It must not access sales, team, reports, or other operational data.
- Pending/rejected/revoked devices do not satisfy the minimum-device requirement.
- A second phone login alone does not authorize the installation for alerts or health monitoring. Each installation must be registered and approved under the account.
- Do not assume a maximum number of ASM/RSM devices until the user confirms a policy. Admin-controlled multi-device policy must be configurable.
- Device replacement, loss, revocation, approval, and primary-device changes must be audited.
- Do not store passwords, access tokens beyond secure platform storage, or Supabase service-role credentials in application-readable device storage.

## Role-scoped visibility and actions
- SO: own registered devices and own device health/status.
- ASM: own devices plus devices of SOs assigned to the ASM's Area.
- RSM: own devices plus devices of ASMs and SOs assigned to the RSM's Region.
- Head of Sales: read-only visibility of all SO device details; no approval or configuration permissions by implication.
- Head Office/Admin: organization-wide authorized visibility and management, including registration queues, approvals, revocations, policies, and audit records.
- Enforce all data access and writes in Supabase RLS / trusted backend functions. UI filtering is not a security boundary.
- Verify actual role and organizational hierarchy from active user scope assignments and org units before implementation; do not infer scope from display labels.

## Device registry and health telemetry
Store a secure central record per app installation, linked to the authenticated user ID. Capture only supported/necessary fields:
- User ID, employee ID/name snapshot, role and current organizational scope reference.
- Installation-scoped random device identifier; manufacturer/model and OS/app version where available.
- Registration request time, approval state, reviewer, decision reason, activation/revocation time, and primary/secondary designation.
- Last app heartbeat, last server sync, last online time, last alert attempt and delivery result.
- Battery percentage, charging state, network connectivity, internet reachability, and telemetry timestamp where the Android OS permits.
- Notification permission, exact-alarm capability (if applicable), background/battery restriction state, and voice/TTS availability where measurable.
- Health state must distinguish current, stale, offline, permission-blocked, and unknown. Never present stale telemetry as live.
- Do not collect GPS/location, contacts, call logs, personal files, or unrelated device data.

## Registration approval workflow
- SO device: SO requests registration; assigned ASM gives recommendation and forwards to RSM regardless of recommendation; RSM makes final decision. Preserve ASM recommendation/reason and RSM decision/reason in audit history. Admin may manage/override according to a separately defined permission policy.
- ASM and RSM own-device registration: require registration and an approval path that does not allow a user to approve their own device. Exact approver mapping must be confirmed from organization scopes before coding.
- A device is alert-eligible only after approved + active status and required permissions.
- Rejected, pending, or revoked devices cannot receive managed alerts.

## IMS reminders and voice alert rules
- Time zone: Asia/Dhaka.
- Use existing operational Sales Work Calendar table `public.sales_work_calendar`; do not substitute `work_calendar_days`.
- Missing/unknown calendar status fails safely: do not schedule a reminder and flag the condition for authorized administration.
- No Friday-specific hardcoding.
- SO reminder window: 8:00 PM through 8:00 AM on working days, at the interval configured by the RSM for the Region.
- Stop SO reminders after the backend confirms successful central IMS submission or at 8:00 AM.
- ASM pending-SO IMS voice alerts begin at 7:00 AM; announce each pending SO's name and Area/DB Point, limited to the ASM's assigned Area.
- RSM receives no voice alert listing pending SO IMS submissions. At 8:00 AM, alert the RSM only if approvals remain pending, grouped by responsible ASM and using a live count of actual pending IMS approval records within the RSM's Region.
- Preserve existing Sales Entry submission and approval workflow; do not invent a new sequential approval stage.
- Use the canonical backend reporting date / Asia-Dhaka business rules across midnight, not device-local date.
- Use free on-device Android Text-to-Speech and native notification/scheduling capabilities. No paid API, paid service, subscription, SMS, or WhatsApp.
- Do not promise operation after Force Stop, uninstall, revoked permissions, device power-off, or OEM battery restrictions.

## Technical architecture principles
- Existing application is Vite + React + Supabase. Existing browser-only execution cannot guarantee locked-screen/background voice after logout or browser closure.
- Add a native Android layer (evaluate Capacitor with a small native Android plugin, or an equivalent free implementation) for secure device identity, local scheduling, notifications, TextToSpeech, permission diagnostics, and supported boot rescheduling.
- Keep the existing web app and Supabase authentication; avoid creating a separate user identity system.
- Backend is authoritative for device registration, approval, user/device association, reminder policy, scope checks, and alert eligibility.
- Use idempotent scheduling/delivery records to prevent duplicate alerts across app restarts, multiple devices, retries, and timezone/date boundaries.
- Store telemetry with observed_at timestamps and stale thresholds; device-reported telemetry is diagnostic, not proof of trusted device integrity.
- Keep an auditable event trail for registration, approval/rejection, primary changes, revocation, policy edits, reminder generation, delivery attempts, permission changes, and health transitions.

## Existing verified integration points
- Central Sales Entry is `src/CentralDailySalesReport.tsx`; authoritative records include `sales_entry_reports` and existing submit/approve functions.
- Existing statuses include `pending_approval`, `approved`, `pending_correction`, and `deleted`.
- Existing approval function permits assigned ASM, RSM, or Division Manager to approve the same pending report; do not redesign it as sequential approvals.
- Existing Sales Entry reporting date rolls at 9:00 AM Asia/Dhaka (`src/domain/reportingDate.ts`).
- Work Calendar UI uses `public.sales_work_calendar`.
- Existing Notification Center uses `ai_notifications` and `ai_notification_recipients`; browser sound is not a native background voice engine.
- Supabase pg_cron exists; current scheduled notification job runs every 15 minutes. No IMS reminder/device-management Edge Function or FCM setup has been verified.
- No Capacitor/Android native project currently exists in the repository.

## Delivery phases and quality gates
1. Repository and role-scope audit; confirm exact approver mapping for ASM/RSM device requests.
2. Database design, RLS policies, audit events, and migration tests.
3. Device registration and mandatory-access gate, including restricted first-login enrollment flow.
4. Role-scoped Device Management dashboards and device-health telemetry.
5. Native Android shell and free local background scheduling/voice capability.
6. IMS reminder policy, idempotent backend scheduling, ASM voice alerts, and RSM pending-approval summary.
7. Integration, security, role-scope, calendar, cross-midnight, offline, permission, duplicate-delivery, and device-replacement tests.
8. Staged release and operational verification.

## Non-negotiable release controls
- Work only on the isolated feature branch until explicitly approved.
- Do not merge to `main`, run production migrations, deploy Edge Functions, or deploy the production app without the user's explicit approval for that production action.
- Preserve all existing Self Monitoring System features and data.
- Do not claim a feature is implemented or deployed until verified by tests and live checks.
- The user cannot pay for services or infrastructure; all implementation choices must remain free.

## Initial live repository / database audit (2026-12-26)
- Existing public tables `org_units`, `user_profiles`, `user_scope_assignments`, `sales_work_calendar`, and `sales_entry_reports` are present; the inspected tables have RLS enabled.
- `user_profiles.user_id` links to `auth.users.id`; `user_scope_assignments` links users to role and organizational unit; `org_units` is a parent-child hierarchy.
- Active scope assignments observed during audit: 418 SO users assigned to SO units; 59 ASM users assigned to asm_area units; 15 RSM users assigned to region units. Other active administrative roles also exist. These are aggregate counts only, not a permanent staffing assumption.
- `sales_work_calendar` currently exposes `work_date`, `day_status`, `note`, `updated_by`, and `updated_at`; `sales_entry_reports` exposes SO, report date, status, submitter, approver, and organizational scope columns needed for later read-only integration.
- Active Edge Functions currently include employee-login and team/account administration functions, but no IMS device registry, device health, or IMS reminder functions.
- The existing React navigation is centralized in `src/App.tsx` via `PageName`, `routablePages`, and `menuSections`. The module should be integrated there after its route and role gates are designed; Settings is not the intended location.
- A read-only live hierarchy/approver audit has now been completed. The exact parent chain is SO → DB Point → ASM Area → Region → Division → Zone; ASM Area → Region → Division → Zone; Region → Division → Zone. Current approver gaps are documented in the Master Implementation Spec and route to the Admin Exception queue rather than selecting unrelated approvers.
- No database schema, production data, Edge Function, or production app was modified during this audit.

## Latest live audit update (2026-12-26)

- Active primary assignments: 418 SO, 59 ASM, 15 RSM.
- Unique approver coverage: 329/418 SO have one active ASM; 50/59 ASM have one active RSM; 0/15 RSM have an active Division Manager in their parent Division.
- Missing approver cases: 89 SO, 9 ASM, and all 15 RSM. No multiple-approver ambiguity was found.
- No active primary `head_of_sales` assignment was found. The role is supported as read-only for the IMS Dashboard only, but must be assigned by an Admin to the correct person.
- Native device proof now uses a per-installation HMAC secret encrypted by Android Keystore, stored only in a private backend table, and verified by RLS and trusted Edge Functions. Background alert polls require the same proof.
- Dashboard Device Details is a separate full-page view with PDF/Print and Excel export; the device list has its own Excel download and PDF/Print output.
- These are isolated feature-branch changes only. No production migration, deployment, or organizational data change has been made.
