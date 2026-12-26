-- Contract tests for IMS backup metadata, private bucket and immutable audit history.
DO $$
DECLARE
  v_snapshot jsonb;
  v_backup_settings record;
  v_device_id uuid;
  v_alert_id uuid;
  v_invalid_alert_id uuid;
  v_work_result record;
  v_rls boolean;
  v_public boolean;
  v_blocked boolean := false;
  v_missing_tables text[];
BEGIN
  SELECT relrowsecurity INTO v_rls FROM pg_class WHERE oid='public.ims_backup_settings'::regclass;
  IF NOT v_rls THEN RAISE EXCEPTION 'Backup settings must have RLS enabled.'; END IF;
  SELECT * INTO v_backup_settings FROM public.ims_backup_settings WHERE id=true;
  IF v_backup_settings.daily_backup_time <> '00:00:00'::time
     OR v_backup_settings.daily_retention_days <> 30
     OR v_backup_settings.monthly_retention_count <> 12
     OR v_backup_settings.yearly_retention_count <> 3 THEN
    RAISE EXCEPTION 'Approved backup schedule and retention defaults are incorrect.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='public.ims_backup_alerts'::regclass AND relrowsecurity) THEN
    RAISE EXCEPTION 'Backup Admin alerts must have RLS enabled.';
  END IF;
  SELECT public INTO v_public FROM storage.buckets WHERE id='ims-backups';
  IF v_public IS DISTINCT FROM false THEN RAISE EXCEPTION 'IMS backup bucket must remain private.'; END IF;
  IF to_regprocedure('public.ims_build_backup_snapshot()') IS NULL THEN
    RAISE EXCEPTION 'Transaction-consistent backup snapshot RPC is missing.';
  END IF;
  IF has_function_privilege('authenticated','public.ims_build_backup_snapshot()','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated users must not execute the privileged backup snapshot RPC directly.';
  END IF;
  SELECT public.ims_build_backup_snapshot() INTO v_snapshot;
  IF NOT (v_snapshot->'tables' ? 'org_units') THEN
    RAISE EXCEPTION 'Backup snapshot did not include organization units.';
  END IF;
  SELECT array_agg(required.table_name ORDER BY required.table_name)
  INTO v_missing_tables
  FROM unnest(ARRAY[
    'org_units','user_profiles','user_scope_assignments','approval_events','audit_log',
    'sku_items','reporting_cycles','monthly_targets','work_calendar_days','sales_work_calendar',
    'sales_entry_date_unlocks','daily_sales_entries','sales_entry_reports','sales_entry_lines',
    'sales_entry_workflow_events','sku_stock_documents','sku_stock_ledger',
    'ims_device_registry','ims_device_role_permissions','ims_device_approval_events',
    'ims_device_telemetry','ims_alert_delivery_events','ims_reminder_jobs','ims_device_audit_events',
    'ims_device_security_incidents','ims_device_reactivation_requests','ims_device_alerts',
    'ims_device_alert_escalation_events','ims_device_alert_escalation_settings',
    'ims_global_reminder_policy','ims_reminder_policies','ims_regional_reminder_policies'
  ]) AS required(table_name)
  WHERE to_regclass('public.' || required.table_name) IS NOT NULL
    AND NOT (v_snapshot->'tables' ? required.table_name);
  IF v_missing_tables IS NOT NULL THEN
    RAISE EXCEPTION 'Backup snapshot omitted existing allowlisted tables: %', array_to_string(v_missing_tables, ', ');
  END IF;
  IF to_regclass('public.ims_regional_reminder_policies') IS NOT NULL
     AND NOT (v_snapshot->'tables' ? 'ims_regional_reminder_policies') THEN
    RAISE EXCEPTION 'Backup snapshot omitted regional reminder policies.';
  END IF;
  IF to_regprocedure('public.ims_restore_backup_snapshot(jsonb,uuid,boolean)') IS NULL THEN
    RAISE EXCEPTION 'Transactional Admin restore RPC is missing.';
  END IF;
  IF to_regprocedure('public.ims_ensure_backup_cron_schedule()') IS NULL THEN
    RAISE EXCEPTION 'Vault-gated midnight backup scheduler RPC is missing.';
  END IF;
  IF has_function_privilege('authenticated','public.ims_ensure_backup_cron_schedule()','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated users must not execute the privileged backup scheduler RPC directly.';
  END IF;
  IF has_function_privilege('authenticated','public.ims_restore_backup_snapshot(jsonb,uuid,boolean)','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated users must not execute the privileged restore RPC directly.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid='public.ims_backup_audit_events'::regclass
      AND tgname='ims_backup_audit_no_update' AND NOT tgisinternal
  ) THEN RAISE EXCEPTION 'Append-only backup audit trigger is missing.'; END IF;
  INSERT INTO public.ims_backup_audit_events(actor_type,action,details)
  VALUES('system','backup_started','{"test":true}'::jsonb);
  BEGIN
    UPDATE public.ims_backup_audit_events SET reason='tamper attempt'
    WHERE details @> '{"test":true}'::jsonb;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := position('append-only' in lower(SQLERRM)) > 0;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'Backup audit history accepted an update.'; END IF;
  IF to_regprocedure('public.ims_start_device_alert_work(uuid,uuid,text,text)') IS NULL THEN
    RAISE EXCEPTION 'Audited alert In Progress transition RPC is missing.';
  END IF;
  IF has_function_privilege('authenticated','public.ims_start_device_alert_work(uuid,uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated users must not execute the privileged alert transition RPC directly.';
  END IF;
  INSERT INTO public.user_scope_assignments(user_id,role,org_unit_id,is_active,is_primary)
  VALUES('00000000-0000-0000-0000-000000000001','admin',null,true,true);
  INSERT INTO public.ims_device_registry(
    owner_user_id,installation_id,role_snapshot,status
  ) VALUES (
    '00000000-0000-0000-0000-000000000001',gen_random_uuid(),'admin','approved_active'
  ) RETURNING id INTO v_device_id;
  INSERT INTO public.ims_device_alert_credentials(device_id,token_hash)
  VALUES(v_device_id,'ci-alert-credential-'||v_device_id::text);
  INSERT INTO public.ims_device_alerts(
    device_id,alert_type,title,status,acknowledged_by,acknowledged_at
  ) VALUES (
    v_device_id,'ci_lifecycle','CI alert lifecycle','acknowledged',
    '00000000-0000-0000-0000-000000000001',now()
  ) RETURNING id INTO v_alert_id;
  SELECT * INTO v_work_result FROM public.ims_start_device_alert_work(
    v_alert_id,'00000000-0000-0000-0000-000000000001','admin','CI transition'
  );
  IF v_work_result.status <> 'in_progress' OR v_work_result.assigned_to <> '00000000-0000-0000-0000-000000000001' THEN
    RAISE EXCEPTION 'Alert did not transition to In Progress with an assigned owner.';
  END IF;
  INSERT INTO public.ims_device_alerts(
    device_id,alert_type,title,status,acknowledged_by,acknowledged_at
  ) VALUES (
    v_device_id,'ci_lifecycle_invalid','CI invalid transition','acknowledged',
    '00000000-0000-0000-0000-000000000001',now()
  ) RETURNING id INTO v_invalid_alert_id;
  BEGIN
    PERFORM * FROM public.ims_acknowledge_device_alert(
      v_invalid_alert_id,'00000000-0000-0000-0000-000000000001','admin','CI duplicate acknowledgement'
    );
    RAISE EXCEPTION 'An acknowledged alert was acknowledged twice.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Only New alerts%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM * FROM public.ims_start_device_alert_work(
      v_alert_id,'00000000-0000-0000-0000-000000000001','admin','CI duplicate start'
    );
    RAISE EXCEPTION 'An In Progress alert was started twice.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Only Acknowledged alerts%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM * FROM public.ims_resolve_device_alert(
      v_invalid_alert_id,'00000000-0000-0000-0000-000000000001','admin','CI invalid resolve','{}'::jsonb
    );
    RAISE EXCEPTION 'An acknowledged alert was resolved without entering In Progress.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%must be In Progress%' THEN RAISE; END IF;
  END;
  PERFORM public.ims_restore_backup_snapshot(
    '{"schemaVersion":1,"tables":{"org_units":[{"id":"f0000000-0000-0000-0000-000000000001","parent_id":null,"unit_type":"zone","code":"RESTORE-CI","name":"Restore CI","is_active":true}]}}'::jsonb,
    '00000000-0000-0000-0000-000000000001',true
  );
  IF NOT EXISTS (SELECT 1 FROM public.org_units WHERE id='f0000000-0000-0000-0000-000000000001' AND code='RESTORE-CI') THEN
    RAISE EXCEPTION 'Transactional restore did not insert the approved snapshot row.';
  END IF;
  PERFORM public.ims_restore_backup_snapshot(
    '{"schemaVersion":1,"tables":{"org_units":[{"id":"f0000000-0000-0000-0000-000000000001","parent_id":null,"unit_type":"zone","code":"RESTORE-CI-CHANGED","name":"Restore CI Changed","is_active":true}]}}'::jsonb,
    '00000000-0000-0000-0000-000000000001',true
  );
  IF (SELECT count(*) FROM public.org_units WHERE id='f0000000-0000-0000-0000-000000000001') <> 1
     OR NOT EXISTS (SELECT 1 FROM public.org_units WHERE id='f0000000-0000-0000-0000-000000000001' AND code='RESTORE-CI') THEN
    RAISE EXCEPTION 'Repeated restore duplicated or overwrote an existing organization record.';
  END IF;
  v_blocked := false;
  BEGIN
    PERFORM public.ims_restore_backup_snapshot(
      '{"schemaVersion":1,"tables":{}}'::jsonb,
      '00000000-0000-0000-0000-000000000002',true
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := position('Only an active Admin' in SQLERRM) > 0;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'Restore accepted a non-Admin actor.'; END IF;
  v_blocked := false;
  BEGIN
    PERFORM public.ims_restore_backup_snapshot(
      '{"schemaVersion":1,"tables":{}}'::jsonb,
      '00000000-0000-0000-0000-000000000001',false
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := position('Explicit Admin restore confirmation' in SQLERRM) > 0;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'Restore accepted a missing explicit confirmation.'; END IF;
  IF EXISTS (SELECT 1 FROM public.ims_device_alert_credentials WHERE device_id=v_device_id AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'Restored device alert credential was not revoked.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ims_device_registry WHERE id=v_device_id AND status <> 'inactive') THEN
    RAISE EXCEPTION 'Restored device authorization must remain inactive.';
  END IF;
  RAISE NOTICE 'IMS backup metadata contract passed.';
END $$;
