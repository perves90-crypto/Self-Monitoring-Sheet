-- Atomically approve a reactivation request and reactivate its device.
create or replace function public.ims_approve_device_reactivation_request(
  p_request_id uuid,
  p_actor_user_id uuid,
  p_actor_role text,
  p_reason text
) returns table(request_id uuid,device_id uuid,device_status text,request_status text)
language plpgsql security definer set search_path=''
as $ims$
declare
  v_request public.ims_device_reactivation_requests%rowtype;
  v_device public.ims_device_registry%rowtype;
  v_incident_count integer;
begin
  if p_actor_user_id is null or length(trim(coalesce(p_reason,'')))<3 then
    raise exception 'Authenticated actor and review reason are required.';
  end if;
  select * into v_request from public.ims_device_reactivation_requests
  where id=p_request_id for update;
  if not found or v_request.status<>'pending' then
    raise exception 'Reactivation request is missing or no longer pending.';
  end if;
  select * into v_device from public.ims_device_registry
  where id=v_request.device_id for update;
  if not found or v_device.status not in ('revoked','inactive') then
    raise exception 'Device is no longer eligible for reactivation.';
  end if;
  select count(*) into v_incident_count
  from public.ims_device_security_incidents
  where device_id=v_device.id
    and (status<>'resolved' or reviewed_at is null or reviewed_by is null);
  if v_incident_count>0 then
    raise exception 'Security incident review is required before device reactivation.';
  end if;

  update public.ims_device_registry
  set status='approved_active',revoked_at=null,revocation_reason='',
      reviewed_by=p_actor_user_id,reviewed_at=now(),activated_at=now(),updated_at=now()
  where id=v_device.id;

  update public.ims_device_reactivation_requests
  set status='approved',reviewed_by=p_actor_user_id,reviewed_at=now(),
      review_reason=p_reason,updated_at=now()
  where id=v_request.id;

  insert into public.ims_device_audit_events(
    device_id,actor_user_id,actor_role,action,reason,before_data,after_data
  ) values (
    v_device.id,p_actor_user_id,p_actor_role,'device_reactivation_request_approved',p_reason,
    jsonb_build_object('device_status',v_device.status,'request_status',v_request.status),
    jsonb_build_object('device_status','approved_active','request_status','approved')
  );

  return query select v_request.id,v_device.id,'approved_active'::text,'approved'::text;
end;
$ims$;
revoke all on function public.ims_approve_device_reactivation_request(uuid,uuid,text,text)
  from public,anon,authenticated;
grant execute on function public.ims_approve_device_reactivation_request(uuid,uuid,text,text)
  to service_role;
