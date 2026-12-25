# Official Holiday Calendar — Architecture Proposal

## Status
Design only. This document does not add holiday dates, change the production database, deploy an Edge Function, or alter the existing Work Calendar.

## Goals
- Keep Government/Public Holidays and Bangladesh Bank Holidays as separate categories.
- Use only verified notices published by the Ministry of Public Administration (MOPA) and Bangladesh Bank.
- Support future years and revised/cancelled notices without silently overwriting history.
- Show source document, publication date, verification status, and last successful refresh.
- Preserve the last-known-good verified dataset if a source is temporarily unavailable.
- Allow authorized administrators to propose corrections while preserving provenance and audit history.

## Keep the calendars separate
The existing sales Work Calendar remains responsible for working-day, weekly-off, and sales-entry date controls. Official public/bank holidays must not be written into `sales_work_calendar` or `work_calendar_days`. An official holiday does not automatically become an SO Off Day or change reporting-cycle rules.

## Proposed data model (not yet migrated)

### `official_holiday_sources`
One row per allow-listed official publisher/document:
- `id`
- `publisher`: `mopa` or `bangladesh_bank`
- `source_url`, `document_title`, `publication_date`
- `document_sha256`, `retrieved_at`
- `verification_status`: `pending`, `verified`, `rejected`
- `verified_by`, `verified_at`

### `official_holidays`
One row per holiday date:
- `id`, `holiday_date`
- `holiday_type`: `government` or `bank`
- `holiday_name`, `year`, `source_id`, `source_page_or_section`
- `record_status`: `active`, `superseded`, `cancelled`
- `is_admin_override`, `created_at`, `updated_at`

A multi-day holiday is represented by one row per date for precise calendar lookup.

### `holiday_refresh_runs`
One row per refresh attempt:
- `id`, `publisher`, `started_at`, `finished_at`
- `result`: `success`, `partial`, `failed`
- `records_seen`, `records_verified`, `source_document_hash`
- `error_summary`, `used_last_known_good`

## Source verification and refresh
1. Maintain an explicit allow-list for official MOPA and Bangladesh Bank domains.
2. Fetch only official notices/circulars; search snippets, news reports, social posts, and unofficial calendars are not authoritative.
3. Preserve source documents and checksums for provenance.
4. Parse candidate dates/names into staging. Do not publish automatically if extraction is ambiguous or the source changes materially.
5. Verify the notice and extracted date list before publication. Revisions create a new source version and supersede affected rows; they do not erase history.
6. If retrieval or parsing fails, keep serving the last-known-good verified records and show the last successful refresh time.
7. Never manufacture dates for a year with no verified notice.

Exact notice URLs and the first year of official records remain pending direct verification against publisher documents. No dates are seeded in this proposal.

## Permissions and audit
- Read access: authenticated users who can view a dashboard.
- Refresh/verification and manual correction: narrowly scoped administrator permission, enforced by database/RPC policies, not just hidden UI.
- Every add, edit, cancel, supersede, verification, and refresh action records actor, timestamp, reason, old value, new value, and source reference.
- Admin-entered corrections remain visibly marked as overrides and never masquerade as publisher-confirmed source data.

## Dashboard presentation
- Show two separate labels: Government Holiday and Bangladesh Bank Holiday.
- Show holiday name and category; expose source/document reference in details.
- Show Last verified / Last successful refresh in Bangladesh local time.
- Do not infer SO Off Day, weekly off, or sales-entry lock from an official holiday.
- Clock and dashboard surfaces consume the same read-only verified holiday feed.

## Delivery gates
1. Verify current official MOPA and Bangladesh Bank notice URLs and documents.
2. Review and approve schema and RLS/RPC policy design.
3. Implement migration and server-side refresh/staging workflow in a feature branch.
4. Test source allow-listing, duplicate dates, revisions, cancellation, RLS, audit, and last-known-good behavior.
5. Obtain explicit approval before applying the production migration or deploying the refresh function.
6. Obtain explicit approval before merging/deploying UI integration.

## Current limitation
The current development connector can inspect GitHub but cannot retrieve arbitrary external government websites. This proposal therefore contains no guessed official URLs or holiday dates. Direct official document links/PDFs are required to complete source verification.
