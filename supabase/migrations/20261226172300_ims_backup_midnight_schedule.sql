-- Schedule the approved Dhaka-midnight backup only after Vault URL/secret are provisioned.
-- pg_cron runs in UTC on hosted Supabase; 18:00 UTC == 00:00 Asia/Dhaka (UTC+6).
DO $ims$
BEGIN
  IF to_regclass('cron.job') IS NULL OR to_regclass('vault.decrypted_secrets') IS NULL THEN
    RAISE NOTICE 'IMS backup cron not scheduled: pg_cron/Vault is unavailable in this environment.';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
    WHERE name IN ('ims_backup_function_url','ims_backup_cron_secret')
    GROUP BY 1
    HAVING count(*)=1
  ) THEN
    RAISE NOTICE 'IMS backup cron not scheduled: add Vault secrets ims_backup_function_url and ims_backup_cron_secret first.';
    RETURN;
  END IF;

  EXECUTE $unschedule$
    SELECT cron.unschedule(jobid)
    FROM cron.job
    WHERE jobname='ims-daily-backup-dhaka-midnight'
  $unschedule$;

  EXECUTE $schedule$
    SELECT cron.schedule(
      'ims-daily-backup-dhaka-midnight',
      '0 18 * * *',
      $job$
        SELECT net.http_post(
          url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='ims_backup_function_url')
                 || '/functions/v1/ims-backup-recovery',
          headers := jsonb_build_object(
            'Content-Type','application/json',
            'x-ims-backup-cron-secret',
            (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='ims_backup_cron_secret')
          ),
          body := '{"operation":"run_backup","backupKind":"daily"}'::jsonb
        );
      $job$
    )
  $schedule$;
END
$ims$;
