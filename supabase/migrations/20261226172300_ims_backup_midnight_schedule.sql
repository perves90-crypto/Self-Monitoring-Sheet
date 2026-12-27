-- Schedule the approved Dhaka-midnight backup only after Vault URL/secret are provisioned.
-- pg_cron runs in UTC on hosted Supabase; 18:00 UTC == 00:00 Asia/Dhaka (UTC+6).
create or replace function public.ims_ensure_backup_cron_schedule()
returns boolean
language plpgsql
security definer
set search_path=''
as $ims$
declare v_enabled boolean;
begin
  if to_regclass('cron.job') is null then return false; end if;
  select enabled into v_enabled from public.ims_backup_settings where id=true;
  if coalesce(v_enabled,false)=false then
    execute $unschedule_disabled$
      select cron.unschedule(jobid) from cron.job where jobname='ims-daily-backup-dhaka-midnight'
    $unschedule_disabled$;
    return true;
  end if;
  if to_regclass('vault.decrypted_secrets') is null then return false; end if;
  if (select count(distinct name) from vault.decrypted_secrets
      where name in ('ims_backup_function_url','ims_backup_cron_secret','ims_backup_publishable_key')) < 3 then
    return false;
  end if;

  execute $unschedule$
    select cron.unschedule(jobid)
    from cron.job
    where jobname='ims-daily-backup-dhaka-midnight'
  $unschedule$;

  execute $schedule$
    select cron.schedule(
      'ims-daily-backup-dhaka-midnight',
      '0 18 * * *',
      $job$
        select net.http_post(
          url := (select decrypted_secret from vault.decrypted_secrets where name='ims_backup_function_url')
                 || '/functions/v1/ims-backup-recovery',
          headers := jsonb_build_object(
            'Content-Type','application/json',
            'apikey',(select decrypted_secret from vault.decrypted_secrets where name='ims_backup_publishable_key'),
            'x-ims-backup-cron-secret',
            (select decrypted_secret from vault.decrypted_secrets where name='ims_backup_cron_secret')
          ),
          body := '{"operation":"run_backup","backupKind":"daily"}'::jsonb
        );
      $job$
    )
  $schedule$;
  return true;
end;
$ims$;
revoke all on function public.ims_ensure_backup_cron_schedule() from public,anon,authenticated;
grant execute on function public.ims_ensure_backup_cron_schedule() to service_role;

DO $ims$
BEGIN
  IF to_regclass('net.http_request_queue') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON TABLE net.http_request_queue FROM PUBLIC, anon, authenticated';
  END IF;
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM public.ims_ensure_backup_cron_schedule();
  ELSE
    RAISE NOTICE 'IMS backup cron will be scheduled after pg_cron is configured.';
  END IF;
END
$ims$;
