-- End-to-end SQL regression coverage for escalation scope, repeat rounds,
-- idempotency, independent notification/TTS receipts, retry, and resolution.
do $test$
declare
  v_alert_id uuid;
  v_device_id uuid;
  v_rsm_device uuid;
  v_admin_device uuid;
  v_asm_device uuid;
  v_initial_alert_id uuid;
  v_level smallint;
  v_role text;
  v_job_id uuid;
  v_status text;
  v_count integer;
  v_rounds integer;
begin
  -- Isolated organization: SO area is inside the assigned RSM region.
  insert into public.org_units(id,parent_id,unit_type,code,name) values
    ('81000000-0000-0000-0000-000000000001',null,'region','CI-REG-1','CI Region One'),
    ('81000000-0000-0000-0000-000000000002',null,'region','CI-REG-2','CI Region Two'),
    ('81000000-0000-0000-0000-000000000003','81000000-0000-0000-0000-000000000001','area','CI-AREA-1','CI Area One');

  insert into public.user_scope_assignments(user_id,role,org_unit_id,is_active,is_primary) values
    ('00000000-0000-0000-0000-000000000002','rsm','81000000-0000-0000-0000-000000000001',true,true),
    ('00000000-0000-0000-0000-000000000004','rsm','81000000-0000-0000-0000-000000000002',true,true),
    ('00000000-0000-0000-0000-000000000003','admin',null,true,true);

  -- The SO source device, plus approved Android recipient devices for the
  -- in-scope RSM and global Admin. The out-of-region RSM has no recipient device.
  insert into public.ims_device_registry(
    owner_user_id,installation_id,role_snapshot,employee_code_snapshot,
    employee_name_snapshot,device_model,manufacturer,os_version,app_version,
    status,org_unit_id
  ) values (
    '00000000-0000-0000-0000-000000000001',
    '81000000-0000-0000-0000-000000000011',
    'so','CI-SO-1','CI Escalation SO','CI Device','CI','PostgreSQL','1.0.0',
    'approved_active','81000000-0000-0000-0000-000000000003'
  ) returning id into v_device_id;

  insert into public.ims_device_registry(
    owner_user_id,installation_id,role_snapshot,employee_code_snapshot,
    employee_name_snapshot,device_model,manufacturer,os_version,app_version,
    status,org_unit_id
  ) values (
    '00000000-0000-0000-0000-000000000002',
    '81000000-0000-0000-0000-000000000012',
    'rsm','CI-RSM-1','CI In-scope RSM','CI Device','CI','PostgreSQL','1.0.0',
    'approved_active','81000000-0000-0000-0000-000000000001'
  ) returning id into v_rsm_device;

  insert into public.ims_device_registry(
    owner_user_id,installation_id,role_snapshot,employee_code_snapshot,
    employee_name_snapshot,device_model,manufacturer,os_version,app_version,status
  ) values (
    '00000000-0000-0000-0000-000000000003',
    '81000000-0000-0000-0000-000000000013',
    'admin','CI-ADMIN-1','CI Global Admin','CI Device','CI','PostgreSQL','1.0.0',
    'approved_active'
  ) returning id into v_admin_device;

  -- New alerts must immediately notify the owning SO and responsible ASM.
  insert into public.user_scope_assignments(user_id,role,org_unit_id,is_active,is_primary)
  values ('00000000-0000-0000-0000-000000000005','asm','81000000-0000-0000-0000-000000000003',true,true);

  insert into public.ims_device_registry(
    owner_user_id,installation_id,role_snapshot,employee_code_snapshot,
    employee_name_snapshot,device_model,manufacturer,os_version,app_version,
    status,org_unit_id
  ) values (
    '00000000-0000-0000-0000-000000000005',
    '81000000-0000-0000-0000-000000000015',
    'asm','CI-ASM-1','CI Responsible ASM','CI Device','CI','PostgreSQL','1.0.0',
    'approved_active','81000000-0000-0000-0000-000000000003'
  ) returning id into v_asm_device;

  v_initial_alert_id := public.ims_create_device_alert(
    v_device_id,null,'ci_initial_notification','warning','CI initial alert','Immediate recipient regression'
  );
  if not exists (
    select 1 from public.ims_device_alert_escalation_events
    where alert_id=v_initial_alert_id and escalation_level=0
      and target_role='so' and recipient_user_id='00000000-0000-0000-0000-000000000001'
  ) then
    raise exception 'New alert did not create an immediate SO notification event.';
  end if;
  if not exists (
    select 1 from public.ims_device_alert_escalation_events
    where alert_id=v_initial_alert_id and escalation_level=0
      and target_role='asm' and recipient_user_id='00000000-0000-0000-0000-000000000005'
  ) then
    raise exception 'New alert did not create an immediate responsible ASM notification event.';
  end if;
  if not exists (
    select 1 from public.ims_reminder_jobs
    where device_id=v_device_id and alert_type='device_escalation_voice'
      and payload->>'deviceAlertId'=v_initial_alert_id::text
  ) or not exists (
    select 1 from public.ims_reminder_jobs
    where device_id=v_asm_device and alert_type='device_escalation_voice'
      and payload->>'deviceAlertId'=v_initial_alert_id::text
  ) then
    raise exception 'Immediate SO/ASM alert events did not enqueue both Android delivery jobs.';
  end if;

  update public.ims_device_alert_escalation_settings
  set rsm_after_minutes=30,admin_after_minutes=60,repeat_admin_every_minutes=5
  where id=true;

  insert into public.ims_device_alerts(
    device_id,org_unit_id,alert_type,severity,title,opened_at,last_escalated_level,next_escalation_at
  ) values (
    v_device_id,'81000000-0000-0000-0000-000000000003',
    'ci_escalation_regression','warning','CI escalation regression',
    now()-interval '40 minutes',0,now()
  ) returning id into v_alert_id;

  -- RSM escalation must be limited to the source device's Region.
  select escalation_level,target_role into v_level,v_role
  from public.ims_escalate_due_device_alerts()
  where alert_id=v_alert_id;
  if v_level<>1 or v_role<>'rsm' then
    raise exception 'Expected first escalation to the scoped RSM.';
  end if;
  if not exists (
    select 1 from public.ims_device_alert_escalation_events
    where alert_id=v_alert_id and escalation_level=1
      and recipient_user_id='00000000-0000-0000-0000-000000000002'
  ) or exists (
    select 1 from public.ims_device_alert_escalation_events
    where alert_id=v_alert_id and escalation_level=1
      and recipient_user_id='00000000-0000-0000-0000-000000000004'
  ) then
    raise exception 'RSM escalation recipient scope leaked outside the source Region.';
  end if;
  if (select next_escalation_at from public.ims_device_alerts where id=v_alert_id)
       <> (select opened_at + interval '60 minutes' from public.ims_device_alerts where id=v_alert_id) then
    raise exception 'After RSM escalation, the next due time must remain at the approved 60-minute Admin threshold.';
  end if;

  -- Admin escalation is global and creates a voice/notification job for its
  -- approved native Android device.
  update public.ims_device_alerts set next_escalation_at=now() where id=v_alert_id;
  select escalation_level,target_role into v_level,v_role
  from public.ims_escalate_due_device_alerts()
  where alert_id=v_alert_id;
  if v_level<>2 or v_role<>'admin' then
    raise exception 'Expected second escalation to global Admin.';
  end if;
  if (select next_escalation_at from public.ims_device_alerts where id=v_alert_id)
       not between now()+interval '4 minutes' and now()+interval '6 minutes' then
    raise exception 'After Admin escalation, the next due time must use the configured 5-minute repeat interval.';
  end if;

  select id into v_job_id from public.ims_reminder_jobs
  where device_id=v_admin_device and alert_type='device_escalation_voice'
    and payload->>'deviceAlertId'=v_alert_id::text
  order by created_at desc limit 1;
  if v_job_id is null then
    raise exception 'Admin escalation did not enqueue an Android delivery job.';
  end if;

  -- A worker call while next_escalation_at is in the future must not duplicate
  -- an escalation event for the same round.
  select count(*) into v_count from public.ims_device_alert_escalation_events
  where alert_id=v_alert_id and escalation_level=2;
  perform * from public.ims_escalate_due_device_alerts();
  if (select count(*) from public.ims_device_alert_escalation_events
      where alert_id=v_alert_id and escalation_level=2)<>v_count then
    raise exception 'Repeated worker execution duplicated an Admin escalation event.';
  end if;

  -- Run two configured repeat rounds; each round must be distinct and idempotent.
  update public.ims_device_alerts set next_escalation_at=now() where id=v_alert_id;
  perform * from public.ims_escalate_due_device_alerts();
  update public.ims_device_alerts set next_escalation_at=now() where id=v_alert_id;
  perform * from public.ims_escalate_due_device_alerts();
  select count(distinct escalation_round),count(*) into v_rounds,v_count
  from public.ims_device_alert_escalation_events
  where alert_id=v_alert_id and escalation_level=3
    and recipient_user_id='00000000-0000-0000-0000-000000000003';
  if v_rounds<>2 or v_count<>2 then
    raise exception 'Admin repeat escalation did not create exactly two distinct rounds.';
  end if;
  if exists (
    select escalation_round from public.ims_device_alert_escalation_events
    where alert_id=v_alert_id and escalation_level=3
      and recipient_user_id='00000000-0000-0000-0000-000000000003'
    group by escalation_round having count(*)>1
  ) then
    raise exception 'Duplicate Admin recipient event exists within a repeat round.';
  end if;

  -- Notification receipt does not complete the voice job; failed TTS is retried.
  select id into v_job_id from public.ims_reminder_jobs
  where device_id=v_admin_device and alert_type='device_escalation_voice'
    and payload->>'deviceAlertId'=v_alert_id::text
  order by created_at limit 1;
  select status into v_status from public.ims_record_alert_delivery(
    v_job_id,v_admin_device,'00000000-0000-0000-0000-000000000003',
    'local_notification','delivered','CI notification delivered'
  );
  if v_status<>'scheduled' then
    raise exception 'Notification success incorrectly completed the voice escalation job.';
  end if;
  select status into v_status from public.ims_record_alert_delivery(
    v_job_id,v_admin_device,'00000000-0000-0000-0000-000000000003',
    'local_tts','failed','CI TTS temporary failure'
  );
  if v_status<>'failed' then
    raise exception 'Failed TTS was not marked retryable.';
  end if;

  update public.ims_reminder_jobs
  set updated_at=now()-interval '6 minutes'
  where id=v_job_id;
  update public.ims_device_alerts
  set next_escalation_at=now()+interval '1 hour'
  where id=v_alert_id;
  perform * from public.ims_escalate_due_device_alerts();
  if (select status from public.ims_reminder_jobs where id=v_job_id)<>'scheduled' then
    raise exception 'Failed TTS delivery was not returned to the retry queue.';
  end if;

  -- Resolving the source alert cancels queued deliveries; a late receipt cannot
  -- resurrect a cancelled job or append a false delivery success.
  update public.ims_device_alerts
  set status='resolved',resolved_by='00000000-0000-0000-0000-000000000006',
      resolved_at=now(),next_escalation_at=null
  where id=v_alert_id;
  if (select status from public.ims_reminder_jobs where id=v_job_id)<>'cancelled' then
    raise exception 'Resolving the alert did not cancel its pending retry job.';
  end if;
  select status into v_status from public.ims_record_alert_delivery(
    v_job_id,v_admin_device,'00000000-0000-0000-0000-000000000003',
    'local_tts','delivered','Late receipt after resolution'
  );
  if v_status<>'cancelled' then
    raise exception 'Late TTS receipt resurrected a resolved alert delivery.';
  end if;
end;
$test$;
