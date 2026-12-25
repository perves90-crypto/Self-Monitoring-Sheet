-- Atomic regional IMS reminder policy upsert with immutable audit snapshot.
create or replace function public.ims_upsert_reminder_policy(
  p_region_unit_id uuid,
  p_actor_user_id uuid,
  p_actor_role text,
  p_interval_minutes smallint,
  p_is_enabled boolean
) returns table(region_unit_id uuid, reminder_interval_minutes smallint, is_enabled boolean, updated_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $ims$
declare
  v_before public.ims_reminder_policies%rowtype;
  v_after public.ims_reminder_policies%rowtype;
begin
  if p_interval_minutes < 5 or p_interval_minutes > 60 or p_interval_minutes % 5 <> 0 then
    raise exception 'Reminder interval must be 5 to 60 minutes in 5-minute steps.';
  end if;
  if not exists (select 1 from public.org_units where id=p_region_unit_id and unit_type='region' and is_active) then
    raise exception 'An active Region organizational unit is required.';
  end if;
  select policy.* into v_before from public.ims_reminder_policies as policy where policy.region_unit_id=p_region_unit_id for update;
  insert into public.ims_reminder_policies(region_unit_id,reminder_interval_minutes,is_enabled,updated_by,updated_at)
  values(p_region_unit_id,p_interval_minutes,p_is_enabled,p_actor_user_id,now())
  on conflict on constraint ims_reminder_policies_region_unit_id_key do update set
    reminder_interval_minutes=excluded.reminder_interval_minutes,
    is_enabled=excluded.is_enabled,
    updated_by=excluded.updated_by,
    updated_at=now()
  returning * into v_after;

  insert into public.ims_device_audit_events(
    device_id,actor_user_id,actor_role,action,reason,before_data,after_data
  ) values (
    null,p_actor_user_id,p_actor_role,'reminder_policy_updated',
    'Regional IMS reminder policy changed.',
    case when v_before.id is null then null else jsonb_build_object(
      'region_unit_id',v_before.region_unit_id,
      'interval_minutes',v_before.reminder_interval_minutes,
      'is_enabled',v_before.is_enabled
    ) end,
    jsonb_build_object(
      'region_unit_id',v_after.region_unit_id,
      'interval_minutes',v_after.reminder_interval_minutes,
      'is_enabled',v_after.is_enabled
    )
  );
  return query select v_after.region_unit_id,v_after.reminder_interval_minutes,v_after.is_enabled,v_after.updated_at;
end;
$ims$;

revoke all on function public.ims_upsert_reminder_policy(uuid,uuid,text,smallint,boolean) from public, anon, authenticated;
grant execute on function public.ims_upsert_reminder_policy(uuid,uuid,text,smallint,boolean) to service_role;

drop policy if exists ims_device_audit_events_scoped_read on public.ims_device_audit_events;
create policy ims_device_audit_events_scoped_read on public.ims_device_audit_events
for select to authenticated
using (
  (
    device_id is not null and exists (
      select 1 from public.ims_device_registry d
      where d.id = device_id
        and private.ims_can_read_device(d.owner_user_id,d.org_unit_id,d.role_snapshot)
    )
  )
  or exists (
    select 1 from public.user_scope_assignments a
    where a.user_id = auth.uid() and a.is_active
      and a.role in ('admin','system_admin','national_admin')
  )
  or (
    device_id is null and action = 'reminder_policy_updated'
    and exists (
      select 1 from public.user_scope_assignments a
      where a.user_id = auth.uid() and a.is_active and a.role = 'rsm'
        and a.org_unit_id::text = after_data->>'region_unit_id'
    )
  )
);
