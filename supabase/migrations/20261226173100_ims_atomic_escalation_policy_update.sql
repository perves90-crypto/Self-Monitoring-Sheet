-- Update escalation policy and reschedule all open alerts atomically.
create or replace function public.ims_update_device_alert_escalation_policy(
  p_actor_user_id uuid,
  p_rsm_after_minutes smallint,
  p_admin_after_minutes smallint,
  p_repeat_admin_every_minutes smallint,
  p_offline_after_minutes smallint,
  p_health_check_interval_minutes smallint
) returns jsonb
language plpgsql
security definer
set search_path=''
as $policy$
declare
  v_settings public.ims_device_alert_escalation_settings%rowtype;
  v_rescheduled integer := 0;
begin
  if p_actor_user_id is null
    or p_rsm_after_minutes is null
    or p_admin_after_minutes is null
    or p_repeat_admin_every_minutes is null
    or p_offline_after_minutes is null
    or p_health_check_interval_minutes is null
    or p_rsm_after_minutes not between 1 and 1440
    or p_admin_after_minutes <= p_rsm_after_minutes
    or p_admin_after_minutes > 2880
    or p_repeat_admin_every_minutes not between 5 and 1440
    or p_offline_after_minutes not between 5 and 1440
    or p_health_check_interval_minutes not between 1 and 1440 then
    raise exception 'Invalid IMS escalation policy values.';
  end if;

  update public.ims_device_alert_escalation_settings
  set rsm_after_minutes=p_rsm_after_minutes,
      admin_after_minutes=p_admin_after_minutes,
      repeat_admin_every_minutes=p_repeat_admin_every_minutes,
      offline_after_minutes=p_offline_after_minutes,
      health_check_interval_minutes=p_health_check_interval_minutes,
      updated_by=p_actor_user_id,
      updated_at=now()
  where id=true
  returning * into v_settings;

  if not found then
    raise exception 'IMS escalation policy settings are not initialized.';
  end if;

  update public.ims_device_alerts
  set next_escalation_at=case
    when last_escalated_level=0
      then opened_at+make_interval(mins=>v_settings.rsm_after_minutes)
    when last_escalated_level=1
      then opened_at+make_interval(mins=>v_settings.admin_after_minutes)
    when v_settings.repeat_admin_every_minutes is not null
      then now()+make_interval(mins=>v_settings.repeat_admin_every_minutes)
    else null
  end,
  updated_at=now()
  where status<>'resolved';

  get diagnostics v_rescheduled=row_count;

  return jsonb_build_object(
    'policyVersion',v_settings.policy_version,
    'rescheduledAlerts',v_rescheduled,
    'rsmAfterMinutes',v_settings.rsm_after_minutes,
    'adminAfterMinutes',v_settings.admin_after_minutes,
    'repeatAdminEveryMinutes',v_settings.repeat_admin_every_minutes,
    'offlineAfterMinutes',v_settings.offline_after_minutes,
    'healthCheckIntervalMinutes',v_settings.health_check_interval_minutes
  );
end;
$policy$;

revoke all on function public.ims_update_device_alert_escalation_policy(uuid,smallint,smallint,smallint,smallint,smallint)
  from public,anon,authenticated;
grant execute on function public.ims_update_device_alert_escalation_policy(uuid,smallint,smallint,smallint,smallint,smallint)
  to service_role;
