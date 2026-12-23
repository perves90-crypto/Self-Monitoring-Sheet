# AI Intelligence & Smart Notification Center

## Product scope

A single intelligence and notification subsystem inside Self Monitoring System > AI Business Intelligence. It consolidates observations from:
- AI Sales Analyst and SO-wise Field Force & Coaching Analyst.
- DB Point-wise 5/7/10-day lifting, sales, stock and delivery analysis.
- SKU movement / zero-sales detection (6, 15, 30, 45 and 60-day windows).
- Demand, zero-stock, pending/partial delivery, no-follow-up and repeated-stockout analysis.
- Tomorrow's RSM/ASM field-work recommendations and management summaries.

## Canonical notification and independent recipients

- One canonical `ai_notifications` row per concern/source key.
- One `ai_notification_recipients` row for every relevant ASM, RSM and authorized line manager.
- Read state, comment state, reminders and action status are per recipient. One manager reading does not mark another manager's copy as read.
- Recipient fan-out is calculated server-side from active concern membership and approved organizational scope. No client-supplied recipient list is trusted.
- RLS only exposes a notification to users who have an explicit recipient row. Tenant/concern isolation is mandatory.

## Folder tree snapshots

Each recipient receives a folder path snapshot appropriate to their role:
- ASM: one Area folder named "<Area> All DB Points", then one subfolder per DB Point, then notifications.
- RSM: one top-level folder per assigned ASM, then "<Area> All DB Points", then DB Point subfolders and notifications. Never create one top-level folder per SO.
- Division/Zone/National management: Zone > Division > Region > ASM > "<Area> All DB Points" > DB Point > notification.
- SO: a personal DB Point view; management folder paths are snapshots derived server-side from canonical org-unit IDs.
- Folder labels are snapshots for historical stability; the notification retains canonical org-unit IDs for current filtering.
- A recipient's folder tree and status are private to that recipient; other recipients have independent read/unread state.

## Lifecycle

`new/unread -> read_comment_pending -> acknowledged -> action_in_progress -> resolved -> verified_closed`
Additional states: `overdue`, `escalated`.
- Critical/Important: immediate push/in-app alert and 10-minute reminder cadence while unread or comment-pending, subject to device/OS delivery limits.
- Normal information: 30-minute reminder cadence or read-only acknowledgement, configurable by concern.
- Daily management intelligence is scheduled for 09:01 Asia/Dhaka.
- Demand-entry event triggers an immediate scoped re-analysis and notification update for that DB Point.
- Reminder jobs run server-side and queue deliveries; the browser is not the scheduler.
- Notification read and comments are distinct events. Required comments must be present before acknowledgement/action completion.
- Escalation is policy-driven and must follow the actual reporting line, not hard-coded titles.

## Sound and mobile delivery

- Initial DB Point performance dispatch: the responsible ASM recipient is sound-enabled; RSM and higher-level watcher copies remain silent.
- A manager's explicit Follow-up fans out to all relevant lower-level recipients in the manager's authorized hierarchy, resets their notification to unread, sets a feedback-required flag, writes audit events, and enables a fresh audible alert for those recipients.
- Follow-up recipients must submit a comment/feedback before the follow-up flag is cleared. Feedback is append-only.
- Realtime recipient updates drive in-app sound while the Notification Center is open and the user has enabled sound from a user gesture.
- Web Push/PWA background notifications are a separate delivery phase and are not yet guaranteed by this implementation.
- Android/browser battery, Do Not Disturb, offline and OS restrictions can delay or suppress sound; no design may promise guaranteed audible delivery.
- Provide test sound, per-severity sound, quiet hours policy, and a persistent unread badge.
- Do not repeatedly play sound after a notification is read/acknowledged by that specific recipient.

## Audit and export

- Append-only event stream records created, delivered, opened, reminder sent, comment added, action changed, escalated, resolved, verified and closed.
- Comments are append-only; edits are new versions/comments, never destructive overwrites.
- Excel is an export of database records, never the system of record.
- Exports include notification master, recipient states, comments, action history, overdue/escalation and audit trail, filtered to the user's authorized scope.
- Contact/mobile details are shown only to authorized recipients and are sourced from approved profile/directory data.

## Data-quality rules

- No zero-sales claim from missing reports alone.
- Zero stock, demand not submitted, pending demand, partial delivery, confirmed delivery and alternate lifting are separate evidence states.
- "No alternative lifting arrangement" may only be asserted when a documented action/plan check supports it; otherwise label "no action record found".
- AI observations cite source records and timestamps; uncertain or incomplete data is explicitly labelled.
- 5/7/10-day lifting suggestions use sales velocity, current stock, confirmed inbound quantity, safety stock and stock cover. Never double-count stock or delivery.
- Forecasts use the central work calendar and selected concern/date scope.
- AI only recommends actions; it does not alter sales, demand, stock, approvals or delivery records.

## Delivery phases

1. Secure database foundation: canonical notifications, recipients, comments and audit events with RLS.
2. Server-side recipient fan-out, hierarchical folder snapshots, scoped contact access and per-user read/comment workflow.
3. Notification Center UI, search, filters, counters, folder tree and Excel export.
4. Realtime in-app sound routing and manager-initiated follow-up with required feedback and audit history.
5. Background push, reminder/escalation scheduler and user-configurable sound preferences.
6. Connect AI analysts and demand-entry triggers; validate calculations against source reports.
7. End-to-end tests for tenant isolation, role scope, duplicate suppression, reminders, audit immutability and exports.

## Current implementation boundary

The current PR adds hierarchical folder snapshots, ASM-only initial audible routing for DB Point observations, realtime in-app alert handling, and manager-initiated follow-up delivery with required feedback. These remain inactive in production until the database migrations are reviewed and explicitly applied. Background Web Push, reminder/escalation scheduling, and AI data producers remain separate work.
