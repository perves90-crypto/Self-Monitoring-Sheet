-- Stop pending/retry escalation deliveries as soon as the source alert is resolved.
create or replace function public.ims_cancel_resolved_device_alert_deliveries()
returns trigger
language plpgsql
security definer
set search_path=''
as $ims$
begin
  if new.status='resolved' and old.status is distinct from new.status then
    update public.ims_reminder_jobs
    set status='cancelled',updated_at=now()
    where alert_type='device_escalation_voice'
      and status in ('scheduled','failed','skipped')
      and payload->>'deviceAlertId'=new.id::text;
  end if;
  return new;
end;
$ims$;

drop trigger if exists ims_cancel_resolved_escalation_deliveries on public.ims_device_alerts;
create trigger ims_cancel_resolved_escalation_deliveries
after update of status on public.ims_device_alerts
for each row execute function public.ims_cancel_resolved_device_alert_deliveries();

-- A failed job is retryable only while its parent alert remains unresolved.
create or replace function public.ims_escalate_due_device_alerts()
returns table(alert_id uuid,device_id uuid,org_unit_id uuid,escalation_level smallint,target_role text)
language plpgsql
security definer
set search_path=''
as $ims$
declare
  v_settings public.ims_device_alert_escalation_settings%rowtype;
  v_alert public.ims_device_alerts%rowtype;
  v_level smallint;
  v_role text;
  v_round smallint;
  v_inserted integer;
begin
  update public.ims_reminder_jobs job
  set status='scheduled',scheduled_for=now(),updated_at=now()
  where job.alert_type='device_escalation_voice'
    and job.status='failed'
    and job.updated_at<=now()-interval '5 minutes'
    and exists (
      select 1 from public.ims_device_alerts alert
      where alert.id::text=job.payload->>'deviceAlertId'
        and alert.status<>'resolved'
    );

  select * into v_settings
  from public.ims_device_alert_escalation_settings
  where id=true;

  for v_alert in
    select * from public.ims_device_alerts
    where status<>'resolved'
      and next_escalation_at is not null
      and next_escalation_at<=now()
    order by next_escalation_at
    for update skip locked
  loop
    if v_alert.last_escalated_level=0 then
      v_level:=1; v_role:='rsm';
    elsif v_alert.last_escalated_level=1 then
      v_level:=2; v_role:='admin';
    else
      v_level:=3; v_role:='admin';
    end if;

    if v_level=3 then
      select coalesce(max(escalation_round),0)+1 into v_round
      from public.ims_device_alert_escalation_events
      where alert_id=v_alert.id and escalation_level=3;
    else
      v_round:=1;
    end if;

    insert into public.ims_device_alert_escalation_events(
      alert_id,escalation_level,escalation_round,target_role,recipient_user_id
    )
    select v_alert.id,v_level,v_round,v_role,a.user_id
    from public.user_scope_assignments a
    where a.is_active and a.is_primary
      and (
        (v_role='rsm' and a.role in ('rsm','region_manager')
          and public.org_unit_is_descendant(v_alert.org_unit_id,a.org_unit_id))
        or (v_role='admin' and a.role in ('admin','system_admin','national_admin'))
      )
    on conflict(alert_id,escalation_level,recipient_user_id,escalation_round) do nothing;

    get diagnostics v_inserted=row_count;
    if v_inserted=0 then
      update public.ims_device_alerts
      set next_escalation_at=now()+interval '5 minutes',updated_at=now()
      where id=v_alert.id;
      continue;
    end if;

    update public.ims_device_alerts
    set last_escalated_level=v_level,
      next_escalation_at=case
        when v_level=1 then v_alert.opened_at+make_interval(mins=>v_settings.admin_after_minutes)
        when v_level>=2 and v_settings.repeat_admin_every_minutes is not null
          then now()+make_interval(mins=>v_settings.repeat_admin_every_minutes)
        else null
      end,
      updated_at=now()
    where id=v_alert.id;

    return query select v_alert.id,v_alert.device_id,v_alert.org_unit_id,v_level,v_role;
  end loop;
  return;
end;
$ims$;

revoke all on function public.ims_escalate_due_device_alerts() from public,anon,authenticated;
grant execute on function public.ims_escalate_due_device_alerts() to service_role;

-- Reject a late device receipt if the parent alert was resolved after the job was polled.
create or replace function public.ims_record_alert_delivery(
  p_job_id uuid,
  p_device_id uuid,
  p_owner_user_id uuid,
  p_delivery_channel text,
  p_result text,
  p_reason text
) returns table(job_id uuid,status text)
language plpgsql
security definer
set search_path=''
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

  select * into v_job
  from public.ims_reminder_jobs
  where id=p_job_id and device_id=p_device_id and owner_user_id=p_owner_user_id
  for update;
  if not found then raise exception 'Alert job does not belong to this device.'; end if;

  if v_job.alert_type='device_escalation_voice'
    and exists (
      select 1 from public.ims_device_alerts alert
      where alert.id::text=v_job.payload->>'deviceAlertId'
        and alert.status='resolved'
    )
  then
    update public.ims_reminder_jobs
    set status='cancelled',updated_at=now()
    where id=p_job_id;
    return query select p_job_id,'cancelled'::text;
    return;
  end if;

  insert into public.ims_alert_delivery_events(
    job_id,device_id,owner_user_id,delivery_channel,result,reason
  ) values (
    p_job_id,p_device_id,p_owner_user_id,p_delivery_channel,p_result,coalesce(p_reason,'')
  );

  if v_job.alert_type='device_escalation_voice' then
    if p_delivery_channel='local_tts' then
      v_status:=case
        when p_result='delivered' then 'delivered'
        when p_result='attempted' then 'scheduled'
        else 'failed'
      end;
    else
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
