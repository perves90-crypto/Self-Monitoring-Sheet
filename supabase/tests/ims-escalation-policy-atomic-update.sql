-- Atomic policy update, audit, and open-alert rescheduling contract.
do $test$
declare
  v_alert_id uuid;
  v_result jsonb;
  v_expected timestamptz;
  v_actual timestamptz;
  v_version bigint;
  v_null_rejected boolean := false;
begin
  begin
    perform public.ims_update_device_alert_escalation_policy(
      '00000000-0000-0000-0000-000000000006',
      35::smallint,70::smallint,null::smallint,30::smallint,30::smallint
    );
  exception when others then
    v_null_rejected := sqlerrm = 'Invalid IMS escalation policy values.';
  end;
  if not v_null_rejected then
    raise exception 'Atomic policy RPC must reject a null Admin repeat interval.';
  end if;

  insert into public.ims_device_registry(
    owner_user_id,installation_id,role_snapshot,employee_code_snapshot,
    employee_name_snapshot,device_model,manufacturer,os_version,app_version,status
  ) values (
    '00000000-0000-0000-0000-000000000006',
    'a0000000-0000-0000-0000-000000000099',
    'admin','CI-ADMIN','CI Escalation Test Device',
    'CI Test Device','OpenAI CI','PostgreSQL','1.0.0','pending_asm_review'
  );

  insert into public.ims_device_alerts(
    device_id,org_unit_id,alert_type,severity,title,opened_at,last_escalated_level,next_escalation_at
  )
  select id,org_unit_id,'ci_escalation_policy_test','warning','CI escalation policy test',
         now()-interval '10 minutes',0,now()
  from public.ims_device_registry
  where installation_id='a0000000-0000-0000-0000-000000000099'
  returning id into v_alert_id;

  if v_alert_id is null then
    raise exception 'Test device fixture missing for escalation policy reschedule.';
  end if;

  v_result:=public.ims_update_device_alert_escalation_policy(
    '00000000-0000-0000-0000-000000000006',
    35::smallint,70::smallint,25::smallint,30::smallint,30::smallint
  );

  select next_escalation_at into v_actual
  from public.ims_device_alerts where id=v_alert_id;
  select opened_at+interval '35 minutes' into v_expected
  from public.ims_device_alerts where id=v_alert_id;

  if v_actual is distinct from v_expected then
    raise exception 'Open alert was not rescheduled using the updated RSM threshold.';
  end if;

  v_version:=(v_result->>'policyVersion')::bigint;
  if not exists (
    select 1 from public.ims_device_alert_escalation_policy_audit
    where policy_version=v_version and action='updated'
      and actor_user_id='00000000-0000-0000-0000-000000000006'
  ) then
    raise exception 'Atomic policy update did not create its actor-attributed audit snapshot.';
  end if;

  if (v_result->>'rescheduledAlerts')::integer<1 then
    raise exception 'Atomic policy update did not report rescheduled alerts.';
  end if;

end;
$test$;
