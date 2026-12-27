-- Retry transient escalation delivery failures (including notification/TTS permission
-- blocks and temporary offline conditions) through the existing five-minute retry queue.
-- Delivery events remain append-only; the job row only tracks the latest aggregate state.
create or replace function public.ims_record_alert_delivery(
  p_job_id uuid,
  p_device_id uuid,
  p_owner_user_id uuid,
  p_delivery_channel text,
  p_result text,
  p_reason text
) returns table(job_id uuid, status text)
language plpgsql security definer set search_path=''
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

  select job.* into v_job
  from public.ims_reminder_jobs job
  where job.id=p_job_id
    and job.device_id=p_device_id
    and job.owner_user_id=p_owner_user_id
  for update;

  if not found then
    raise exception 'Alert job does not belong to this device.';
  end if;

  insert into public.ims_alert_delivery_events(
    job_id,device_id,owner_user_id,delivery_channel,result,reason
  ) values (
    p_job_id,p_device_id,p_owner_user_id,p_delivery_channel,p_result,coalesce(p_reason,'')
  );

  if v_job.alert_type='device_escalation_voice' then
    if p_delivery_channel='local_tts' then
      -- Only a completed voice delivery closes this escalation job. Any transient
      -- failure is retried by ims_escalate_due_device_alerts after its retry delay.
      v_status:=case
        when p_result='delivered' then 'delivered'
        when p_result='attempted' then 'scheduled'
        else 'failed'
      end;
    else
      -- Notification and TTS receipts are independent. Notification success alone
      -- must never complete the voice escalation job.
      v_status:=v_job.status;
    end if;
  else
    v_status:=case
      when p_result='delivered' then 'delivered'
      when p_result='attempted' then 'scheduled'
      else 'failed'
    end;
  end if;

  update public.ims_reminder_jobs
  set status=v_status,updated_at=now()
  where id=p_job_id;

  return query select p_job_id,v_status;
end;
$ims$;

revoke all on function public.ims_record_alert_delivery(uuid,uuid,uuid,text,text,text)
  from public,anon,authenticated;
grant execute on function public.ims_record_alert_delivery(uuid,uuid,uuid,text,text,text)
  to service_role;

comment on function public.ims_record_alert_delivery(uuid,uuid,uuid,text,text,text)
  is 'Records immutable channel receipts; transient escalation failures remain eligible for the five-minute retry worker.';
