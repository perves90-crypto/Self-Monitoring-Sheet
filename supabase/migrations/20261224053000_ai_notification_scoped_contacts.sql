-- Expose phone contacts only for recipients of the same notification and only to an assigned user.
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
  if auth.uid() is null then raise exception 'Authentication required'; end if;

  select r.notification_id into target_notification_id
  from public.ai_notification_recipients r
  where r.id=p_recipient_id and r.user_id=auth.uid();

  if target_notification_id is null then raise exception 'Notification recipient not found'; end if;

  return query
  select r.id,r.recipient_role,r.recipient_employee_id,r.recipient_name,r.recipient_mobile,r.status
  from public.ai_notification_recipients r
  where r.notification_id=target_notification_id
  order by case r.recipient_role when 'so' then 1 when 'asm' then 2 when 'rsm' then 3 else 4 end,
           r.recipient_name;
end;
$$;

revoke all on function public.notification_get_contacts(uuid) from public, anon;
grant execute on function public.notification_get_contacts(uuid) to authenticated;
