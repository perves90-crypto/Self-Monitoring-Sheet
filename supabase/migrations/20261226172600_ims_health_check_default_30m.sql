-- Apply the user-approved 30-minute default to all existing IMS health-check settings.
alter table public.ims_device_alert_escalation_settings
  add column if not exists health_check_interval_minutes smallint default 30;
update public.ims_device_alert_escalation_settings
  set health_check_interval_minutes=30
  where health_check_interval_minutes is null;
alter table public.ims_device_alert_escalation_settings
  alter column health_check_interval_minutes set default 30,
  alter column health_check_interval_minutes set not null;
