# IMS Reminder Intelligence — Release Readiness

Updated: 2026-12-26

## Implemented on `feature/ims-reminder-voice-alert`

- Device registration, approval stages, scoped device management, and Admin exception handling for additional SO devices.
- Device security incident reporting/review and reactivation request/approval/rejection, with atomic audit writes.
- Device telemetry and 100-point Health Score, incomplete/unknown handling, Admin-configurable health-check interval (approved 30-minute default), 30-minute default offline threshold, and 20% low-battery warning.
- Global reminder policy, RSM regional overrides, Admin global override precedence, versioned policy history, and append-only audit snapshots.
- Asia/Dhaka SO reminder window (20:00–09:00), Work Calendar working-day enforcement, and submission-aware reminder stopping.
- Approved reminder stages: Normal follows configured interval; Urgent after 30 minutes unsubmitted; Final Warning after 60 minutes unsubmitted. Admin background health checks now default to 30 minutes in the database and Settings UI; Admin may adjust the interval. Edge logic now changes stage at the exact 30/60-minute thresholds and keeps interval-based reminders within each stage; Deno boundary tests pass on commit `0ee9a30e`.
- Approved alert lifecycle: New → Acknowledged → In Progress → Resolved, with backend-enforced transition order and actor/timestamp audit. The In Progress transition has a dedicated service-role RPC with append-only actor/timestamp audit and an Alert Center action; the isolated PostgreSQL migration/RLS CI run on commit `38187b5946393930a87d828a8963a323ca78a99e` passed, including the strict alert lifecycle checks.
- Offline SO submission queue with Android Keystore-encrypted payload storage, local reminder suppression after verified local persistence, duplicate protection, and automatic retry on reconnect/app resume.
- Cached local SO reminders while offline, plus local notification/voice alerts for internet loss and recovery.
- Device-specific Bangla/English/Bangla+English preferences, requested male/female/system voice preference, TTS fallback behavior, and an on-device voice test.
- Separate notification and TTS delivery receipts, retry handling, duplicate-notification suppression, alert escalation, verified recovery resolution, assignment timestamps, and atomic audit events.
- Atomic per-user/per-device API rate limits with daily cleanup.
- Device setup readiness checklist and scoped Alert Center assignment display.

## Approved Backup & Recovery policy — foundation added; full workflow pending

- Backup format: encrypted JSON bundle.
- Primary storage: Supabase Private Storage.
- Secondary storage destinations: Google Drive and Cloudflare R2 (both selected; account authorization/credentials and connectivity tests remain pending).
- Schedule: daily at 00:00 (midnight), Asia/Dhaka (UTC+6).
- Integrity: SHA-256 checksum; encryption: AES-256.
- Retention: 30 daily, 12 monthly, and 3 yearly copies.
- Failure handling: automatic retry and Admin alert.
- Restore: Admin only; integrity verification → preview → explicit Admin confirmation → restore.
- Audit: record every backup, failure, download, and restore.
- Recovery safeguards: prevent duplicate IMS submissions; never transfer old-device authorization automatically to a replacement device.
- Implemented on branch: backup settings/run/audit metadata, private `ims-backups` bucket definition, append-only backup audit trigger, transaction-consistent database snapshot RPC, AES-256-GCM encrypted JSON bundle generation, SHA-256 checksum, retry-limited multi-destination uploads to Supabase Private Storage, Google Drive and Cloudflare R2, backup listing, integrity-checked restore preview, cross-destination retention pruning, Admin failure-alert records, and a transactional Admin restore RPC wired to the Admin console. Restore explicitly revokes old device proof secrets and alert-poll credentials, rotates installation IDs, and restores devices as inactive; existing IMS sales rows are not duplicated. Restore requires referenced Supabase Auth user accounts to remain present; passwords/Auth secrets are intentionally not exported. A Vault-gated pg_cron migration schedules the daily invocation at 18:00 UTC (00:00 Asia/Dhaka), only when all three Vault entries exist. The Admin console can enable/disable the schedule and reconcile it after Vault setup.
- Not yet implemented/verified: Vault/Edge secret configuration, live Google Drive and Cloudflare R2 connectivity, end-to-end provider upload/deletion, actual restore test against a staging database, and on-device validation. In-app Admin backup failure alerts and acknowledgement UI are implemented; external push/email delivery is not configured.
- Required Edge Function secrets (set securely in Supabase; never commit/share): `IMS_BACKUP_ENCRYPTION_KEY` (base64 32-byte key), either `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON` (service account with write access to a Shared Drive/folder) or the OAuth trio `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN` (for a connected Drive account), plus optional `GOOGLE_DRIVE_FOLDER_ID`, `CLOUDFLARE_R2_ACCOUNT_ID`, `CLOUDFLARE_R2_ACCESS_KEY_ID`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_R2_BUCKET`, and `IMS_BACKUP_CRON_SECRET`. Also add Vault entries `ims_backup_function_url`, `ims_backup_cron_secret`, and `ims_backup_publishable_key` for the scheduled request. The cron secret must match `IMS_BACKUP_CRON_SECRET` in Edge Function secrets. For service-account mode, grant write access to the target Shared Drive/folder; OAuth mode uses the connected user's Drive permissions.
- External backup must not be reported operational until Google Drive and Cloudflare R2 are connected and real restore-tested copies are verified.

## Automated verification recorded

- Web Build on commit `38187b5946393930a87d828a8963a323ca78a99e`: passed.
- IMS Edge Function Type Check, including backup providers, OAuth/Shared Drive access, verified restore fallback, reminder schedule and Health Score tests, on commit `f0d1bd07a24a6118f69755e92b3882cedc8a044e`: passed.
- SQL migrations through migration 728 plus isolated PostgreSQL RLS, backup settings/contract, transaction-consistent snapshot, transactional restore, device credential revocation, strict alert lifecycle and 30-minute health-check default tests on commit `38187b5946393930a87d828a8963a323ca78a99e`: passed.
- Android Java/resources compilation on commit `38187b5946393930a87d828a8963a323ca78a99e`: passed. Signing, APK assembly, signature verification and artifact upload were explicitly skipped as out of scope.

These checks validate branch code and isolated CI database behavior only. No production migration, Edge Function deployment, merge, or production data change has been performed.

## Latest feature-branch verification — 2026-12-26

Commit `82b7a559ea72cdf3d96de666763698410f096d3c`:
- Web Build: passed (run 51937902923).
- Android Debug APK build: passed (run 51937902877). This is a CI build result, not a signed release APK or a real-device runtime test.
- IMS Edge Function Type Check: passed (run 51937902860).
- Dependency Security Audit: passed (run 51937902834).

The isolated IMS Migration and RLS Check and Android Debug APK checks on parent commit `9bd8c8f8b6be6f0f8059097a37fd2b34d1743591` subsequently completed successfully (migration/RLS run 51937696631; Android run 51937696623). Commit `82b7a55` changes only backup failure handling in the Edge Function; it does not modify SQL migrations. No production deployment or merge was performed.

## Remaining items — not marked complete

1. **Backup & Recovery live validation:** configure the approved Edge Function secrets and Vault entries; enable the midnight scheduler; verify live Supabase/Google Drive/Cloudflare R2 upload, download, retention deletion and checksum fallback; then perform an actual staging restore. Branch implementation and isolated CI contract tests are complete, but external provider connectivity and staging restore are not yet verified.
2. **Admin-configured escalation repeat interval:** must be set by Admin; do not invent a default.
3. **On-device validation:** runtime testing on Samsung Galaxy A05s (Android 15) and the wider OEM matrix remains pending. Android compilation is not proof of real-device background, Doze, reboot, permission, or TTS behavior.
4. **Production release:** merge, production migrations, Edge Function deployment, and production configuration changes require the user's explicit approval.
5. **APK Signing:** explicitly excluded from this workstream and remains postponed.

## Release gate

Do not label the entire non-signing scope successful until live backup/recovery and external storage are verified, the Admin escalation repeat interval is configured, and permitted real-device validation is complete. Keep APK Signing separate.
