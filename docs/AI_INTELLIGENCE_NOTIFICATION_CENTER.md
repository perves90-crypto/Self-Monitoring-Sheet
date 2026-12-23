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
- ASM: Area > DB Point > notification (SO identity and DB point are shown in the folder details).
- RSM: ASM > Area > DB Point > notification.
- Zone/Division/Region/other line managers: their authorized Zone > Division > Region > Area > DB Point > notification.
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

- In-app sound/vibration while app is active.
- Web Push/PWA notifications for background delivery where permission is granted.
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
2. Server-side recipient fan-out and hierarchical folder snapshots; per-user read/comment workflow.
3. Notification Center UI, search, filters, counters, folder tree and Excel export.
4. Realtime updates, push/sound preferences, reminders and escalation scheduler.
5. Connect AI analysts and demand-entry triggers; validate calculations against source reports.
6. End-to-end tests for tenant isolation, role scope, duplicate suppression, reminders, audit immutability and exports.

## Current implementation boundary

This change introduces only the schema foundation and this architecture document. It does not yet activate notifications, send push messages, schedule jobs, or modify any sales/demand/stock data.
