-- Restrict notification phone contacts to the caller's own subordinate hierarchy.
-- A line manager can see direct and indirect reports, never peers or unrelated users.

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
      when 'national_admin' then 6
      when 'admin' then 6
      else 99
    end
    <
    case manager_scope.role
      when 'asm' then 2
      when 'rsm' then 3
      when 'division_manager' then 4
      when 'zone_manager' then 5
      when 'mis' then 6
      when 'national_admin' then 6
      when 'admin' then 6
      else 0
    end
    and public.org_unit_is_descendant(
      subordinate_scope.org_unit_id,
      manager_scope.org_unit_id
    )
  order by r.id;
end;
$$;

revoke all on function public.notification_get_contacts(uuid) from public, anon;
grant execute on function public.notification_get_contacts(uuid) to authenticated;
