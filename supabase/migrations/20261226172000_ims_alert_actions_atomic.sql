alter table public.ims_device_alerts add column if not exists assigned_at timestamptz;

-- Make alert acknowledgement and verified resolution atomic with append-only audit.
create or replace function public.ims_acknowledge_device_alert(
  p_alert_id uuid,p_actor_user_id uuid,p_actor_role text,p_reason text
) returns table(alert_id uuid,status text)
language plpgsql security definer set search_path=''
as $ims$
declare v_alert public.ims_device_alerts%rowtype;
begin
  select * into v_alert from public.ims_device_alerts where id=p_alert_id for update;
  if not found or v_alert.status='resolved' then raise exception 'Alert is missing or already resolved.'; end if;
  update public.ims_device_alerts
  set status='acknowledged',acknowledged_by=p_actor_user_id,acknowledged_at=now(),
      assigned_to=p_actor_user_id,assigned_at=now(),updated_at=now()
  where id=p_alert_id;
  insert into public.ims_device_audit_events(
    device_id,actor_user_id,actor_role,action,reason,before_data,after_data
  ) values (
    v_alert.device_id,p_actor_user_id,p_actor_role,'device_alert_acknowledged',coalesce(p_reason,''),
    jsonb_build_object('alert_id',v_alert.id,'status',v_alert.status),
    jsonb_build_object('alert_id',v_alert.id,'status','acknowledged','assigned_to',p_actor_user_id)
  );
  return query select p_alert_id,'acknowledged'::text;
end;
$ims$;
revoke all on function public.ims_acknowledge_device_alert(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.ims_acknowledge_device_alert(uuid,uuid,text,text) to service_role;

create or replace function public.ims_resolve_device_alert(
  p_alert_id uuid,p_actor_user_id uuid,p_actor_role text,p_reason text,p_evidence jsonb
) returns table(alert_id uuid,status text,verified_at timestamptz)
language plpgsql security definer set search_path=''
as $ims$
declare
  v_alert public.ims_device_alerts%rowtype;
  v_telemetry public.ims_device_telemetry%rowtype;
begin
  select * into v_alert from public.ims_device_alerts where id=p_alert_id for update;
  if not found or v_alert.status='resolved' then raise exception 'Alert is missing or already resolved.'; end if;
  select * into v_telemetry from public.ims_device_telemetry
  where device_id=v_alert.device_id order by observed_at desc limit 1;
  if not found or v_telemetry.health_state<>'healthy' or v_telemetry.observed_at<now()-interval '10 minutes' then
    raise exception 'Latest device telemetry does not verify recovery. A recent healthy health check is required.';
  end if;
  update public.ims_device_alerts
  set status='resolved',resolved_by=p_actor_user_id,resolved_at=now(),
      resolution_evidence=coalesce(p_evidence,'{}'::jsonb)||jsonb_build_object(
        'verified_health_state',v_telemetry.health_state,'verified_at',v_telemetry.observed_at),
      updated_at=now()
  where id=p_alert_id;
  insert into public.ims_device_audit_events(
    device_id,actor_user_id,actor_role,action,reason,before_data,after_data
  ) values (
    v_alert.device_id,p_actor_user_id,p_actor_role,'device_alert_resolved',coalesce(p_reason,''),
    jsonb_build_object('alert_id',v_alert.id,'status',v_alert.status),
    jsonb_build_object('alert_id',v_alert.id,'status','resolved','verified_at',v_telemetry.observed_at)
  );
  return query select p_alert_id,'resolved'::text,v_telemetry.observed_at;
end;
$ims$;
revoke all on function public.ims_resolve_device_alert(uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.ims_resolve_device_alert(uuid,uuid,text,text,jsonb) to service_role;
