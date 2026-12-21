-- Phase 2B: enforce the central action matrix for Work Calendar changes.
-- Existing date unlock rules and hierarchy/date validation remain unchanged.

create or replace function public.sales_entry_admin_set_calendar_day(
  p_date date,
  p_status text,
  p_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role_permission('Work Calendar', 'edit') then
    raise exception 'Permission denied: Work Calendar / Edit';
  end if;
  if p_status not in ('working_day','weekly_off','holiday') then
    raise exception 'Invalid calendar status';
  end if;

  insert into public.sales_work_calendar(work_date,day_status,note,updated_by)
  values(p_date,p_status,coalesce(p_note,''),auth.uid())
  on conflict(work_date) do update
    set day_status=excluded.day_status,
        note=excluded.note,
        updated_by=auth.uid(),
        updated_at=now();

  insert into public.audit_log(actor_user_id,entity_table,entity_id,action,new_data)
  values(auth.uid(),'sales_work_calendar',p_date::text,'calendar_updated',
    jsonb_build_object('day_status',p_status,'note',coalesce(p_note,'')));
end;
$$;

create or replace function public.sales_entry_admin_set_date_unlock(
  p_date date,
  p_new_entry boolean,
  p_edit_existing boolean,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  old_row public.sales_entry_date_unlocks%rowtype;
begin
  if not public.has_role_permission('Work Calendar', 'edit') then
    raise exception 'Permission denied: Work Calendar / Edit';
  end if;
  if nullif(trim(p_reason),'') is null then
    raise exception 'Unlock/lock reason is required';
  end if;

  select * into old_row
  from public.sales_entry_date_unlocks
  where report_date=p_date
  for update;

  insert into public.sales_entry_date_unlocks(
    report_date,new_entry_unlocked,edit_existing_unlocked,reason,updated_by
  )
  values(p_date,p_new_entry,p_edit_existing,p_reason,auth.uid())
  on conflict(report_date) do update
    set new_entry_unlocked=excluded.new_entry_unlocked,
        edit_existing_unlocked=excluded.edit_existing_unlocked,
        reason=excluded.reason,
        updated_by=auth.uid(),
        updated_at=now();

  insert into public.audit_log(actor_user_id,entity_table,entity_id,action,old_data,new_data)
  values(auth.uid(),'sales_entry_date_unlocks',p_date::text,
    case when p_new_entry or p_edit_existing then 'date_unlocked' else 'date_locked' end,
    to_jsonb(old_row),
    jsonb_build_object(
      'new_entry_unlocked',p_new_entry,
      'edit_existing_unlocked',p_edit_existing,
      'reason',p_reason
    ));
end;
$$;

-- Users who can edit the calendar must also be able to read its date-access settings.
drop policy if exists "sales unlocks admin read" on public.sales_entry_date_unlocks;
create policy "sales unlocks permissioned read"
on public.sales_entry_date_unlocks
for select
to authenticated
using (public.has_role_permission('Work Calendar','edit'));

revoke all on function public.sales_entry_admin_set_calendar_day(date,text,text) from public,anon;
revoke all on function public.sales_entry_admin_set_date_unlock(date,boolean,boolean,text) from public,anon;
grant execute on function public.sales_entry_admin_set_calendar_day(date,text,text) to authenticated;
grant execute on function public.sales_entry_admin_set_date_unlock(date,boolean,boolean,text) to authenticated;

comment on function public.sales_entry_admin_set_calendar_day(date,text,text) is
  'Updates a central Work Calendar day only when the actor has Work Calendar / Edit permission; changes are audit logged.';
comment on function public.sales_entry_admin_set_date_unlock(date,boolean,boolean,text) is
  'Updates reporting date unlocks only when the actor has Work Calendar / Edit permission; changes are audit logged.';
