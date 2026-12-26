# IMS Reminder Intelligence — Release Readiness

Updated: 2026-12-26

## Implemented on `feature/ims-reminder-voice-alert`

- Device registration, approval stages, scoped device management, and Admin exception handling for additional SO devices.
- Device security incident reporting/review and reactivation request/approval/rejection, with atomic audit writes.
- Device telemetry and 100-point Health Score, incomplete/unknown handling, configurable Admin health-check interval, 30-minute default offline threshold, and 20% low-battery warning.
- Global reminder policy, RSM regional overrides, Admin global override precedence, versioned policy history, and append-only audit snapshots.
- Asia/Dhaka SO reminder window (20:00–09:00), Work Calendar working-day enforcement, and submission-aware reminder stopping.
- Offline SO submission queue with Android Keystore-encrypted payload storage, local reminder suppression after verified local persistence, duplicate protection, and automatic retry on reconnect/app resume.
- Cached local SO reminders while offline, plus local notification/voice alerts for internet loss and recovery.
- Device-specific Bangla/English/Bangla+English preferences, requested male/female/system voice preference, TTS fallback behavior, and an on-device voice test.
- Separate notification and TTS delivery receipts, retry handling, duplicate-notification suppression, alert escalation, verified recovery resolution, assignment timestamps, and atomic audit events.
- Atomic per-user/per-device API rate limits with daily cleanup.
- Device setup readiness checklist and scoped Alert Center assignment display.

## Automated verification recorded

- Web production build: passed.
- Supabase Edge Function type checks and IMS schedule/Health Score tests: passed.
- SQL migration application in isolated CI database and IMS RLS/rate-limit/alert-action tests: passed.
- Android Java/resources compilation: passed before the signing stage.

These checks validate branch code and isolated CI database behavior only. No production migration, Edge Function deployment, merge, or production data change has been performed.

## Remaining items — not marked complete

1. **Backup & Recovery decisions:** backup file format, private storage location, schedule/frequency, checksum method, retention/version policy, and detailed Admin restore approval steps still need final approval. Supabase Free Plan does not guarantee automated backups or Point-in-Time Recovery; secure export/recovery is therefore required.
2. **Reminder stages:** Normal / Urgent / Final Warning are identified, but exact wording and timing remain unapproved. Current schedule continues to use the configured reminder interval.
3. **On-device validation:** runtime testing on Samsung Galaxy A05s (Android 15) and the wider OEM matrix remains pending. Android compilation is not proof of real-device background, Doze, reboot, permission, or TTS behavior.
4. **Production release:** merge, production migrations, Edge Function deployment, and production configuration changes require the user's explicit approval.
5. **APK Signing:** explicitly excluded from this workstream and remains postponed.

## Release gate

Do not label the entire non-signing scope successful until the remaining decisions are finalized, the approved backup/recovery behavior is implemented and tested, and the permitted real-device validation is completed. Keep APK Signing separate.
