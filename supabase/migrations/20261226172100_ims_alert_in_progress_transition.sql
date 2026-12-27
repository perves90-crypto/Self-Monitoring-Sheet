-- Complete the approved New -> Acknowledged -> In Progress -> Resolved alert lifecycle.
create or replace function public.ims_start_device_alert_work(
  p_alert_id uuid,
  p_actor_user_id uuid,
  p_actor_role text,
  p_reason text
) returns table(alert_id uuid,status text,assigned_to uuid,assigned_at timestamptz)
language plpgsql security definer set search_path=''
as $ims$
declare v_alert public.ims_device_alerts%rowtype;
begin
  select * into v_alert from public.ims_device_alerts where id=p_alert_id for update;
  if not found then raise exception 'Alert not found.'; end if;
  if v_alert.status='resolved' then raise exception 'Resolved alerts cannot be moved to in progress.'; end if;
  if v_alert.status not in ('acknowledged','in_progress') then
    raise exception 'Alert must be acknowledged before work can start.';
  end if;
  update public.ims_device_alerts a
    set status='in_progress',
        assigned_to=coalesce(a.assigned_to,p_actor_user_id),
        assigned_at=coalesce(a.assigned_at,now()),
        updated_at=now()
    where a.id=p_alert_id
    returning a.* into v_alert;
  insert into public.ims_device_audit_events(
    device_id,actor_user_id,actor_role,action,reason,before_data,after_data
  ) values (
    v_alert.device_id,p_actor_user_id,p_actor_role,'device_alert_work_started',coalesce(p_reason,''),
    jsonb_build_object('alert_id',v_alert.id,'status','acknowledged'),
    jsonb_build_object('alert_id',v_alert.id,'status','in_progress','assigned_to',v_alert.assigned_to,'assigned_at',v_alert.assigned_at)
  );
  return query select v_alert.id,v_alert.status,v_alert.assigned_to,v_alert.assigned_at;
end;
$ims$;
revoke all on function public.ims_start_device_alert_work(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.ims_start_device_alert_work(uuid,uuid,text,text) to service_role;
