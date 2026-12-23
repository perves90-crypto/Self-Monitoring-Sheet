-- The OUT-column contract changes, so replace the prior RPC signature explicitly.
drop function if exists public.notification_get_contacts(uuid);

-- Return the complete subordinate contact directory within the caller's
-- authorized organization scope and the notification's active tenant.
-- This directory is intentionally independent of notification recipients:
-- it exposes contact details only, never creates notification/follow-up targets.

create or replace function public.notification_get_contacts(p_recipient_id uuid)
returns table (
  contact_id uuid,
  recipient_role text,
  employee_id text,
  display_name text,
  mobile text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  target_company_id uuid;
  target_concern_id uuid;
  target_notification_id uuid;
begin
  if caller_id is null then
    raise exception 'Authentication required';
  end if;

  select r.notification_id, n.company_id, n.concern_id
    into target_notification_id, target_company_id, target_concern_id
  from public.ai_notification_recipients r
  join public.ai_notifications n on n.id = r.notification_id
  where r.id = p_recipient_id
    and r.user_id = caller_id;

  if target_notification_id is null then
    raise exception 'Notification recipient not found';
  end if;

  if not exists (
    select 1
    from public.user_concern_memberships m
    where m.user_id = caller_id
      and m.company_id = target_company_id
      and m.concern_id = target_concern_id
      and m.is_active
  ) then
    raise exception 'Active tenant membership required';
  end if;

  return query
  with manager_scopes as (
    select a.role, a.org_unit_id,
      case a.role
        when 'asm' then 2 when 'rsm' then 3
        when 'division_manager' then 4 when 'zone_manager' then 5
        when 'mis' then 6 when 'national_admin' then 7
        when 'admin' then 8 else 0
      end as role_rank
    from public.user_scope_assignments a
    where a.user_id = caller_id and a.is_active
      and a.role in ('asm','rsm','division_manager','zone_manager','mis','national_admin','admin')
  ),
  subordinate_contacts as (
    select
      up.user_id as contact_id,
      subordinate.role as recipient_role,
      up.employee_code as employee_id,
      up.display_name,
      coalesce(nullif(up.phone,''),nullif(td.mobile,'')) as mobile,
      subordinate.org_unit_id,
      case subordinate.role
        when 'so' then 1 when 'asm' then 2 when 'rsm' then 3
        when 'division_manager' then 4 when 'zone_manager' then 5
        when 'mis' then 6 when 'national_admin' then 7
        when 'admin' then 8 else 99
      end as role_rank
    from public.user_scope_assignments subordinate
    join public.user_profiles up
      on up.user_id = subordinate.user_id and up.is_active
    left join public.team_directory td
      on td.employee_id = up.employee_code
    join public.user_concern_memberships membership
      on membership.user_id = subordinate.user_id
     and membership.company_id = target_company_id
     and membership.concern_id = target_concern_id
     and membership.is_active
    where subordinate.is_active and subordinate.user_id <> caller_id
  )
  select distinct on (contact.contact_id)
    contact.contact_id, contact.recipient_role, contact.employee_id,
    contact.display_name, contact.mobile
  from subordinate_contacts contact
  where exists (
    select 1 from manager_scopes manager
    where contact.role_rank < manager.role_rank
      and (
        (manager.org_unit_id is null and manager.role in ('mis','national_admin','admin'))
        or (manager.org_unit_id is not null
          and public.org_unit_is_descendant(contact.org_unit_id,manager.org_unit_id))
      )
  )
  order by contact.contact_id, contact.role_rank;
end;
$$;

revoke all on function public.notification_get_contacts(uuid) from public, anon;
grant execute on function public.notification_get_contacts(uuid) to authenticated;
