DO $$
DECLARE v_interval smallint;
BEGIN
  SELECT health_check_interval_minutes INTO v_interval
  FROM public.ims_device_alert_escalation_settings WHERE id=true;
  IF v_interval IS DISTINCT FROM 30 THEN
    RAISE EXCEPTION 'Default IMS background health-check interval must be 30 minutes; found %.',v_interval;
  END IF;
END $$;
