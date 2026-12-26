-- Keep security incident reviews and reactivation rejections atomic with their audit records.
create or replace function public.ims_review_device_security_incident(
  p_incident_id uuid,p_actor_user_id uuid,p_actor_role text,p_decision text,p_reason text
) returns table(incident_id uuid,status text)
language plpgsql security definer set search_path=''
as $ims$
declare v_incident public.ims_device_security_incidents%rowtype;
declare v_device public.ims_device_registry%rowtype;
declare v_next_status text;
begin
  if p_decision not in ('resolve','keep_open') or length(trim(coalesce(p_reason,'')))<3 then
    raise exception 'A valid incident decision and review reason are required.';
  end if;
  select * into v_incident from public.ims_device_security_incidents where id=p_incident_id for update;
  if not found or v_incident.status='resolved' then raise exception 'Security incident is missing or already resolved.'; end if;
  select * into v_device from public.ims_device_registry where id=v_incident.device_id for update;
  if not found then raise exception 'Device record not found.'; end if;
  v_next_status:=case when p_decision='resolve' then 'resolved' else v_incident.status end;
  update public.ims_device_security_incidents
  set status=v_next_status,reviewed_by=p_actor_user_id,reviewed_at=now(),review_note=p_reason,
      resolved_at=case when p_decision='resolve' then now() else null end,updated_at=now()
  where id=p_incident_id;
  insert into public.ims_device_audit_events(
    device_id,actor_user_id,actor_role,action,reason,before_data,after_data
  ) values (
    v_device.id,p_actor_user_id,p_actor_role,'security_incident_reviewed',p_reason,
    jsonb_build_object('incident_id',v_incident.id,'status',v_incident.status),
    jsonb_build_object('incident_id',v_incident.id,'status',v_next_status,'reviewed',true)
  );
  return query select p_incident_id,v_next_status;
end;
$ims$;
revoke all on function public.ims_review_device_security_incident(uuid,uuid,text,text,text)
  from public,anon,authenticated;
grant execute on function public.ims_review_device_security_incident(uuid,uuid,text,text,text)
  to service_role;

create or replace function public.ims_reject_device_reactivation_request(
  p_request_id uuid,p_actor_user_id uuid,p_actor_role text,p_reason text
) returns table(request_id uuid,device_id uuid,status text)
language plpgsql security definer set search_path=''
as $ims$
declare v_request public.ims_device_reactivation_requests%rowtype;
begin
  if length(trim(coalesce(p_reason,'')))<3 then raise exception 'A review reason is required.'; end if;
  select * into v_request from public.ims_device_reactivation_requests where id=p_request_id for update;
  if not found or v_request.status<>'pending' then raise exception 'Reactivation request is missing or no longer pending.'; end if;
  update public.ims_device_reactivation_requests
  set status='rejected',reviewed_by=p_actor_user_id,reviewed_at=now(),review_reason=p_reason,updated_at=now()
  where id=p_request_id;
  insert into public.ims_device_audit_events(
    device_id,actor_user_id,actor_role,action,reason,before_data,after_data
  ) values (
    v_request.device_id,p_actor_user_id,p_actor_role,'device_reactivation_request_rejected',p_reason,
    jsonb_build_object('request_id',v_request.id,'status',v_request.status),
    jsonb_build_object('request_id',v_request.id,'status','rejected')
  );
  return query select v_request.id,v_request.device_id,'rejected'::text;
end;
$ims$;
revoke all on function public.ims_reject_device_reactivation_request(uuid,uuid,text,text)
  from public,anon,authenticated;
grant execute on function public.ims_reject_device_reactivation_request(uuid,uuid,text,text)
  to service_role;
