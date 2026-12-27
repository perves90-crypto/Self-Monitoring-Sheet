-- Isolated PostgreSQL regression test for immutable escalation-policy snapshots.
do $test$
declare
  v_before_version bigint;
  v_after_version bigint;
  v_audit_count bigint;
  v_before jsonb;
  v_after jsonb;
  v_blocked boolean := false;
begin
  select policy_version into v_before_version
  from public.ims_device_alert_escalation_settings where id = true;

  update public.ims_device_alert_escalation_settings
  set rsm_after_minutes = case when rsm_after_minutes = 1440 then 1439 else rsm_after_minutes + 1 end,
      updated_at = now()
  where id = true
  returning policy_version into v_after_version;

  if v_after_version <> v_before_version + 1 then
    raise exception 'Policy version did not increment exactly once.';
  end if;

  select count(*), (array_agg(before_data order by id desc))[1],
         (array_agg(after_data order by id desc))[1]
    into v_audit_count, v_before, v_after
  from public.ims_device_alert_escalation_policy_audit
  where policy_version = v_after_version and action = 'updated';

  if v_audit_count <> 1 then
    raise exception 'Expected exactly one immutable policy audit snapshot; found %.', v_audit_count;
  end if;
  if v_before->>'rsm_after_minutes' is null or v_after->>'rsm_after_minutes' is null then
    raise exception 'Policy audit snapshot is missing before/after values.';
  end if;
  if (v_before->>'rsm_after_minutes') = (v_after->>'rsm_after_minutes') then
    raise exception 'Policy audit before/after values did not capture the change.';
  end if;

  begin
    update public.ims_device_alert_escalation_policy_audit
      set action = 'baseline'
    where policy_version = v_after_version and action = 'updated';
  exception when others then
    if sqlerrm = 'IMS escalation policy audit history is immutable.' then
      v_blocked := true;
    else
      raise;
    end if;
  end;
  if not v_blocked then
    raise exception 'Audit history mutation was not blocked.';
  end if;
end;
$test$;
