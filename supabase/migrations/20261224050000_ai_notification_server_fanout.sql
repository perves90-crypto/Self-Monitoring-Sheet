-- Server-only recipient fan-out based on active concern membership and actual org scope.
create or replace function public.ai_notification_dispatch(p_notification_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  notification_row public.ai_notifications%rowtype;
  inserted_count integer := 0;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'Service role required';
  end if;

  select * into notification_row
  from public.ai_notifications
  where id = p_notification_id;

  if not found then raise exception 'Notification not found'; end if;

  if notification_row.db_point_unit_id is null then
    raise exception 'DB Point scope is required for this dispatch version';
  end if;

  with recursive org_path as (
    select u.id,u.parent_id,u.unit_type,u.name,u.code,0 as depth
    from public.org_units u
    where u.id=notification_row.db_point_unit_id
    union all
    select parent.id,parent.parent_id,parent.unit_type,parent.name,parent.code,child.depth+1
    from public.org_units parent
    join org_path child on parent.id=child.parent_id
  ),
  org_scope as (
    select
      (array_agg(id) filter (where unit_type='db_point'))[1] as db_id,
      max(name) filter (where unit_type='db_point') as db_name,
      (array_agg(id) filter (where unit_type='asm_area'))[1] as area_id,
      max(name) filter (where unit_type='asm_area') as area_name,
      (array_agg(id) filter (where unit_type='region'))[1] as region_id,
      max(name) filter (where unit_type='region') as region_name,
      (array_agg(id) filter (where unit_type='division'))[1] as division_id,
      max(name) filter (where unit_type='division') as division_name,
      (array_agg(id) filter (where unit_type='zone'))[1] as zone_id,
      max(name) filter (where unit_type='zone') as zone_name
    from org_path
  ),
  recipients as (
    select distinct
      a.user_id,
      a.role,
      a.org_unit_id,
      up.employee_code,
      up.display_name,
      coalesce(nullif(up.phone,''),nullif(td.mobile,'')) as mobile,
      assigned.name as assigned_unit_name,
      os.db_name,os.area_id,os.area_name,os.region_name,os.division_name,os.zone_name,
      case
        when a.role='so' then array['My DB Point - '||os.db_name]
        when a.role='asm' then array[
          coalesce(os.area_name,'Area')||' All DB Points',
          'DB Point - '||os.db_name
        ]
        when a.role='rsm' then array[
          'ASM - '||coalesce(asm_profile.display_name,os.area_name),
          coalesce(os.area_name,'Area')||' All DB Points',
          'DB Point - '||os.db_name
        ]
        when a.role='division_manager' then array[
          'Division - '||os.division_name,'Region - '||os.region_name,
          'RSM - '||coalesce(rsm_profile.display_name,os.region_name),
          'ASM - '||coalesce(asm_profile.display_name,os.area_name),
          coalesce(os.area_name,'Area')||' All DB Points','DB Point - '||os.db_name
        ]
        when a.role='zone_manager' then array[
          'Zone - '||os.zone_name,'Division - '||os.division_name,
          'Region - '||os.region_name,
          'RSM - '||coalesce(rsm_profile.display_name,os.region_name),
          'ASM - '||coalesce(asm_profile.display_name,os.area_name),
          coalesce(os.area_name,'Area')||' All DB Points','DB Point - '||os.db_name
        ]
        else array[
          'National','Zone - '||os.zone_name,'Division - '||os.division_name,
          'Region - '||os.region_name,
          'RSM - '||coalesce(rsm_profile.display_name,os.region_name),
          'ASM - '||coalesce(asm_profile.display_name,os.area_name),
          coalesce(os.area_name,'Area')||' All DB Points','DB Point - '||os.db_name
        ]
      end as folder_path,
      jsonb_build_object(
        'zone',os.zone_name,'division',os.division_name,'region',os.region_name,
        'area',os.area_name,'db_point',os.db_name,
        'assigned_unit',assigned.name,'role',a.role
      ) as folder_snapshot
    from public.user_scope_assignments a
    join public.user_concern_memberships m
      on m.user_id=a.user_id
     and m.company_id=notification_row.company_id
     and m.concern_id=notification_row.concern_id
     and m.is_active
    join public.user_profiles up on up.user_id=a.user_id and up.is_active
    left join public.team_directory td on td.employee_id=up.employee_code
    left join public.org_units assigned on assigned.id=a.org_unit_id
    cross join org_scope os
    left join lateral (
      select asm_up.display_name
      from public.user_scope_assignments asm_a
      join public.user_profiles asm_up on asm_up.user_id=asm_a.user_id and asm_up.is_active
      where asm_a.is_active and asm_a.role='asm' and asm_a.org_unit_id=os.area_id
      order by asm_a.is_primary desc, asm_up.display_name
      limit 1
    ) asm_profile on true
    left join lateral (
      select rsm_up.display_name
      from public.user_scope_assignments rsm_a
      join public.user_profiles rsm_up on rsm_up.user_id=rsm_a.user_id and rsm_up.is_active
      where rsm_a.is_active and rsm_a.role='rsm' and rsm_a.org_unit_id=os.region_id
      order by rsm_a.is_primary desc, rsm_up.display_name
      limit 1
    ) rsm_profile on true
    where a.is_active
      and (
        (a.role='so' and assigned.unit_type='so'
          and public.org_unit_is_descendant(assigned.id,notification_row.db_point_unit_id))
        or (a.role='asm' and a.org_unit_id=os.area_id)
        or (a.role='rsm' and a.org_unit_id=os.region_id)
        or (a.role='division_manager' and a.org_unit_id=os.division_id)
        or (a.role='zone_manager' and a.org_unit_id=os.zone_id)
        or a.role in ('mis','national_admin','admin')
      )
  ),
  inserted as (
    insert into public.ai_notification_recipients(
      notification_id,user_id,recipient_role,recipient_employee_id,recipient_name,recipient_mobile,
      folder_path,folder_snapshot,status,comment_required,next_reminder_at,sound_enabled
    )
    select
      p_notification_id,r.user_id,r.role,r.employee_code,r.display_name,r.mobile,
      array_remove(r.folder_path,null),r.folder_snapshot,'unread',true,
      now()+case when notification_row.severity in ('critical','important') then interval '10 minutes' else interval '30 minutes' end,
      (r.role='asm')
    from recipients r
    on conflict (notification_id,user_id) do nothing
    returning id,user_id
  )
  select count(*) into inserted_count from inserted;

  insert into public.ai_notification_events(notification_id,event_type,event_data)
  values (
    p_notification_id,'recipient_fanout_completed',
    jsonb_build_object('recipient_count',inserted_count,'concern_id',notification_row.concern_id)
  );

  return inserted_count;
end;
$$;

revoke all on function public.ai_notification_dispatch(uuid) from public, anon, authenticated;
grant execute on function public.ai_notification_dispatch(uuid) to service_role;
