-- Persist reminder-service availability so the approved 100-point health score
-- can be recomputed from the latest telemetry on dashboards and reports.
alter table public.ims_device_telemetry
  add column if not exists reminder_service_available boolean;

drop function if exists public.ims_submit_device_telemetry(
  uuid,uuid,smallint,boolean,text,boolean,boolean,boolean,boolean,boolean,boolean,text,text,text,boolean
);

create or replace function public.ims_submit_device_telemetry(
  p_device_id uuid,
  p_owner_user_id uuid,
  p_battery_percent smallint,
  p_is_charging boolean,
  p_network_type text,
  p_network_connected boolean,
  p_internet_reachable boolean,
  p_notification_permission boolean,
  p_exact_alarm_allowed boolean,
  p_background_restricted boolean,
  p_tts_available boolean,
  p_reminder_service_available boolean,
  p_os_version text,
  p_app_version text,
  p_health_state text,
  p_sync_successful boolean
) returns table(device_id uuid, health_state text, observed_at timestamptz)
language plpgsql security definer set search_path=''
as $ims$
declare
  v_device public.ims_device_registry%rowtype;
  v_observed_at timestamptz:=now();
begin
  if p_battery_percent is not null and (p_battery_percent<0 or p_battery_percent>100) then
    raise exception 'Battery percentage must be between 0 and 100.';
  end if;
  if p_health_state not in ('healthy','warning','offline','permission_blocked','unknown') then
    raise exception 'Invalid telemetry health state.';
  end if;
  select * into v_device from public.ims_device_registry
  where id=p_device_id and owner_user_id=p_owner_user_id for update;
  if not found or v_device.status<>'approved_active' then
    raise exception 'Only the owner of an approved active device can submit telemetry.';
  end if;

  insert into public.ims_device_telemetry(
    device_id,observed_at,battery_percent,is_charging,network_type,
    network_connected,internet_reachable,notification_permission,
    exact_alarm_allowed,background_restricted,tts_available,reminder_service_available,
    os_version,app_version,health_state,diagnostic
  ) values (
    p_device_id,v_observed_at,p_battery_percent,p_is_charging,coalesce(p_network_type,'unknown'),
    p_network_connected,p_internet_reachable,p_notification_permission,
    p_exact_alarm_allowed,p_background_restricted,p_tts_available,p_reminder_service_available,
    coalesce(p_os_version,''),coalesce(p_app_version,''),p_health_state,'{}'::jsonb
  );

  update public.ims_device_registry
  set last_seen_at=v_observed_at,last_telemetry_at=v_observed_at,
      last_sync_at=case when p_sync_successful then v_observed_at else last_sync_at end,
      health_state=p_health_state,os_version=coalesce(nullif(p_os_version,''),os_version),
      app_version=coalesce(nullif(p_app_version,''),app_version),updated_at=v_observed_at
  where id=p_device_id;

  if v_device.health_state is distinct from p_health_state then
    insert into public.ims_device_audit_events(
      device_id,actor_user_id,actor_role,action,reason,before_data,after_data
    ) values (
      p_device_id,p_owner_user_id,v_device.role_snapshot,'device_health_state_changed',
      'Health state updated from device telemetry.',
      jsonb_build_object('health_state',v_device.health_state),
      jsonb_build_object('health_state',p_health_state,'observed_at',v_observed_at)
    );
  end if;
  return query select p_device_id,p_health_state,v_observed_at;
end;
$ims$;

revoke all on function public.ims_submit_device_telemetry(uuid,uuid,smallint,boolean,text,boolean,boolean,boolean,boolean,boolean,boolean,boolean,text,text,text,boolean)
  from public,anon,authenticated;
grant execute on function public.ims_submit_device_telemetry(uuid,uuid,smallint,boolean,text,boolean,boolean,boolean,boolean,boolean,boolean,boolean,text,text,text,boolean)
  to service_role;
