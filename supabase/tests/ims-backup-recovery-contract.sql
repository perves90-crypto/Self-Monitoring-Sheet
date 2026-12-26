-- Contract tests for IMS backup metadata, private bucket and immutable audit history.
DO $$
DECLARE
  v_rls boolean;
  v_public boolean;
  v_blocked boolean := false;
BEGIN
  SELECT relrowsecurity INTO v_rls FROM pg_class WHERE oid='public.ims_backup_settings'::regclass;
  IF NOT v_rls THEN RAISE EXCEPTION 'Backup settings must have RLS enabled.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='public.ims_backup_alerts'::regclass AND relrowsecurity) THEN
    RAISE EXCEPTION 'Backup Admin alerts must have RLS enabled.';
  END IF;
  SELECT public INTO v_public FROM storage.buckets WHERE id='ims-backups';
  IF v_public IS DISTINCT FROM false THEN RAISE EXCEPTION 'IMS backup bucket must remain private.'; END IF;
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
  RAISE NOTICE 'IMS backup metadata contract passed.';
END $$;
