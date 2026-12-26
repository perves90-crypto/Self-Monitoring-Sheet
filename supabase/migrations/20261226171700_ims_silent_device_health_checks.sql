-- Admin-configurable silent-device checks. Offline threshold defaults to the
-- approved 30 minutes; health-check interval remains unset until Admin chooses it.
alter table public.ims_device_alert_escalation_settings
  add column if not exists offline_after_minutes smallint not null default 30
    check (offline_after_minutes between 5 and 1440),
  add column if not exists health_check_interval_minutes smallint
    check (health_check_interval_minutes between 1 and 1440),
  add column if not exists last_health_check_at timestamptz;

create or replace function public.ims_detect_silent_devices()
returns integer
language plpgsql security definer set search_path=''
as $ims$
declare
  v_settings public.ims_device_alert_escalation_settings%rowtype;
  v_device public.ims_device_registry%rowtype;
  v_count integer:=0;
  v_last_seen timestamptz;
begin
  select * into v_settings from public.ims_device_alert_escalation_settings where id=true;
  if not found or v_settings.health_check_interval_minutes is null then return 0; end if;

  update public.ims_device_alert_escalation_settings
  set last_health_check_at=now(),updated_at=now()
  where id=true and (
    last_health_check_at is null or
    last_health_check_at<=now()-make_interval(mins=>v_settings.health_check_interval_minutes)
  );
  if not found then return 0; end if;

  for v_device in
    select * from public.ims_device_registry d
    where d.status='approved_active'
      and d.role_snapshot in ('so','asm','rsm')
      and coalesce(d.last_seen_at,d.activated_at,d.registration_requested_at)
        <=now()-make_interval(mins=>v_settings.offline_after_minutes)
      and not exists (
        select 1 from public.ims_device_alerts a
        where a.device_id=d.id and a.alert_type='device_offline' and a.status<>'resolved'
      )
    order by coalesce(d.last_seen_at,d.activated_at,d.registration_requested_at)
  loop
    v_last_seen:=coalesce(v_device.last_seen_at,v_device.activated_at,v_device.registration_requested_at);
    perform public.ims_create_device_alert(
      v_device.id,null,'device_offline','high','IMS device stopped reporting',
      'No signed device telemetry has been received for at least '
        ||v_settings.offline_after_minutes||' minutes. Last observed: '||coalesce(v_last_seen::text,'unknown')
    );
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$ims$;
revoke all on function public.ims_detect_silent_devices() from public,anon,authenticated;
grant execute on function public.ims_detect_silent_devices() to service_role;

-- Schedule a one-minute lightweight tick; the configured interval gates the actual scan.
do $schedule$
declare v_job_id bigint;
begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
   select jobid into v_job_id from cron.job where jobname='ims-device-silent-health-check-every-minute' limit 1;
   if v_job_id is not null then perform cron.unschedule(v_job_id); end if;
   perform cron.schedule('ims-device-silent-health-check-every-minute','* * * * *',
     'select public.ims_detect_silent_devices();');
 else
   raise notice 'pg_cron unavailable; configure the silent-device health-check schedule in production Supabase.';
 end if;
end;
$schedule$;
