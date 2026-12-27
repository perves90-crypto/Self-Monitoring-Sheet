-- Atomic alert-delivery receipt and reminder-job state update.
create or replace function public.ims_record_alert_delivery(
  p_job_id uuid,
  p_device_id uuid,
  p_owner_user_id uuid,
  p_delivery_channel text,
  p_result text,
  p_reason text
) returns table(job_id uuid, status text)
language plpgsql
security definer
set search_path = ''
as $ims$
declare
  v_job public.ims_reminder_jobs%rowtype;
  v_status text;
begin
  if p_delivery_channel not in ('local_notification','local_tts') then
    raise exception 'Invalid alert delivery channel.';
  end if;
  if p_result not in ('attempted','delivered','failed','permission_blocked','device_offline','unknown') then
    raise exception 'Invalid alert delivery result.';
  end if;
  select job.* into v_job from public.ims_reminder_jobs as job
  where job.id=p_job_id and job.device_id=p_device_id and job.owner_user_id=p_owner_user_id
  for update;
  if not found then raise exception 'Alert job does not belong to this device.'; end if;
  v_status := case
    when p_result='delivered' then 'delivered'
    when p_result='attempted' then 'scheduled'
    when p_result in ('permission_blocked','device_offline') then 'skipped'
    else 'failed'
  end;
  insert into public.ims_alert_delivery_events(
    job_id,device_id,owner_user_id,delivery_channel,result,reason
  ) values (
    p_job_id,p_device_id,p_owner_user_id,p_delivery_channel,p_result,coalesce(p_reason,'')
  );
  update public.ims_reminder_jobs
  set status=v_status,updated_at=now()
  where id=p_job_id;
  return query select p_job_id,v_status;
end;
$ims$;

revoke all on function public.ims_record_alert_delivery(uuid,uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.ims_record_alert_delivery(uuid,uuid,uuid,text,text,text) to service_role;
