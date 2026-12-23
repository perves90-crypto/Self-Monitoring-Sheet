-- Allow organization-wide MIS/Admin managers (whose production scope is NULL)
-- to view and follow up only on lower-level recipients. Scoped managers remain
-- restricted to descendants of their assigned org units.
create or replace function public.notification_get_contacts(p_recipient_id uuid)
returns table (
  recipient_id uuid,
  recipient_role text,
  employee_id text,
  display_name text,
  mobile text,
  status text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_notification_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select r.notification_id
    into target_notification_id
  from public.ai_notification_recipients r
  where r.id = p_recipient_id
    and r.user_id = auth.uid();

  if target_notification_id is null then
    raise exception 'Notification recipient not found';
  end if;

  return query
  select distinct on (r.id)
    r.id,
    r.recipient_role,
    r.recipient_employee_id,
    r.recipient_name,
    r.recipient_mobile,
    r.status
  from public.ai_notification_recipients r
  join public.user_scope_assignments subordinate_scope
    on subordinate_scope.user_id = r.user_id
   and subordinate_scope.is_active
   and subordinate_scope.role = r.recipient_role
  join public.user_scope_assignments manager_scope
    on manager_scope.user_id = auth.uid()
   and manager_scope.is_active
   and manager_scope.role in ('asm', 'rsm', 'division_manager', 'zone_manager', 'mis', 'national_admin', 'admin')
  where r.notification_id = target_notification_id
    and r.user_id <> auth.uid()
    and case subordinate_scope.role
      when 'so' then 1
      when 'asm' then 2
      when 'rsm' then 3
      when 'division_manager' then 4
      when 'zone_manager' then 5
      when 'mis' then 6
      when 'national_admin' then 7
      when 'admin' then 8
      else 99
    end
    <
    case manager_scope.role
      when 'asm' then 2
      when 'rsm' then 3
      when 'division_manager' then 4
      when 'zone_manager' then 5
      when 'mis' then 6
      when 'national_admin' then 7
      when 'admin' then 8
      else 0
    end
    and (
      (manager_scope.org_unit_id is null
        and manager_scope.role in ('mis', 'national_admin', 'admin'))
      or public.org_unit_is_descendant(
        subordinate_scope.org_unit_id,
        manager_scope.org_unit_id
      )
    )
  order by r.id;
end;
$$;

revoke all on function public.notification_get_contacts(uuid) from public, anon;
grant execute on function public.notification_get_contacts(uuid) to authenticated;

create or replace function public.notification_send_followup(
  p_recipient_id uuid,
  p_comment text,
  p_due_at timestamptz default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  source_row public.ai_notification_recipients%rowtype;
  manager_role text;
  manager_scope_count integer := 0;
  target_count integer := 0;
  effective_due_at timestamptz := coalesce(p_due_at, now()+interval '10 minutes');
begin
  if caller_id is null then raise exception 'Authentication required'; end if;
  if length(trim(coalesce(p_comment,''))) < 3 then
    raise exception 'Follow-up instruction is required';
  end if;

  select * into source_row
  from public.ai_notification_recipients
  where id=p_recipient_id and user_id=caller_id;

  if not found then raise exception 'Notification recipient not found'; end if;

  manager_role := source_row.recipient_role;
  if manager_role not in ('asm','rsm','division_manager','zone_manager','mis','national_admin','admin') then
    raise exception 'Only authorized line managers can send follow-up';
  end if;

  select count(*) into manager_scope_count
  from public.user_scope_assignments
  where user_id=caller_id and is_active
    and role=manager_role;

  if manager_scope_count=0 then raise exception 'Active management scope not found'; end if;

  insert into public.ai_notification_comments(
    notification_id,recipient_id,user_id,action_type,comment,next_followup_at
  ) values (
    source_row.notification_id,p_recipient_id,caller_id,'followup_requested',trim(p_comment),effective_due_at
  );

  with manager_scopes as (
    select org_unit_id, role
    from public.user_scope_assignments
    where user_id=caller_id and is_active and role=manager_role
  ),
  targets as (
    select distinct r.id
    from public.ai_notification_recipients r
    join public.user_scope_assignments subordinate
      on subordinate.user_id=r.user_id
     and subordinate.is_active
     and subordinate.role=r.recipient_role
    join manager_scopes ms
      on (
        (ms.org_unit_id is null and manager_role in ('mis','national_admin','admin'))
        or public.org_unit_is_descendant(subordinate.org_unit_id,ms.org_unit_id)
      )
    where r.notification_id=source_row.notification_id
      and r.user_id<>caller_id
      and case subordinate.role
        when 'so' then 1
        when 'asm' then 2
        when 'rsm' then 3
        when 'division_manager' then 4
        when 'zone_manager' then 5
        when 'mis' then 6
        when 'national_admin' then 7
        when 'admin' then 8
        else 99
      end
      <
      case manager_role
        when 'asm' then 2
        when 'rsm' then 3
        when 'division_manager' then 4
        when 'zone_manager' then 5
        when 'mis' then 6
        when 'national_admin' then 7
        when 'admin' then 8
        else 0
      end
  ),
  updated as (
    update public.ai_notification_recipients r
    set status='unread',
        read_at=null,
        acknowledged_at=null,
        followup_required=true,
        followup_requested_at=now(),
        followup_due_at=effective_due_at,
        followup_parent_recipient_id=p_recipient_id,
        sound_enabled=true,
        next_reminder_at=now()+interval '10 minutes',
        updated_at=now()
    where r.id in (select id from targets)
    returning r.id,r.user_id
  ),
  logged as (
    insert into public.ai_notification_events(
      notification_id,recipient_id,actor_user_id,event_type,event_data
    )
    select source_row.notification_id,u.id,caller_id,'followup_requested',
      jsonb_build_object(
        'from_recipient_id',p_recipient_id,
        'target_user_id',u.user_id,
        'instruction',trim(p_comment),
        'due_at',effective_due_at,
        'sound_enabled',true
      )
    from updated u
    returning id
  )
  select count(*) into target_count from updated;

  insert into public.ai_notification_events(
    notification_id,recipient_id,actor_user_id,event_type,event_data
  ) values (
    source_row.notification_id,p_recipient_id,caller_id,'followup_dispatched',
    jsonb_build_object('target_count',target_count,'due_at',effective_due_at)
  );

  return target_count;
end;
$$;

revoke all on function public.notification_send_followup(uuid,text,timestamptz)
  from public, anon;
grant execute on function public.notification_send_followup(uuid,text,timestamptz)
  to authenticated;
