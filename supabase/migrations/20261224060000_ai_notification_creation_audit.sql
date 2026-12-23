-- Record canonical AI observation creation in the append-only notification event ledger.
create or replace function public.ai_notification_audit_create()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.ai_notification_events(notification_id,event_type,event_data)
  values (
    new.id,'notification_created',
    jsonb_build_object(
      'source_key',new.source_key,
      'source_type',new.source_type,
      'category',new.category,
      'severity',new.severity,
      'company_id',new.company_id,
      'concern_id',new.concern_id,
      'zone_unit_id',new.zone_unit_id,
      'division_unit_id',new.division_unit_id,
      'region_unit_id',new.region_unit_id,
      'area_unit_id',new.area_unit_id,
      'db_point_unit_id',new.db_point_unit_id,
      'detected_at',new.detected_at
    )
  );
  return new;
end;
$$;

drop trigger if exists ai_notification_audit_create_trigger on public.ai_notifications;
create trigger ai_notification_audit_create_trigger
after insert on public.ai_notifications
for each row execute function public.ai_notification_audit_create();
