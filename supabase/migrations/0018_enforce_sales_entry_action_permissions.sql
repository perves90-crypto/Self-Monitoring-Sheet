-- Phase 2A: enforce the Admin-managed action matrix on the central Sales Entry workflow.
-- Existing RPCs and RLS continue to enforce identity, hierarchy scope, status and date rules.
-- These triggers add the missing server-side action-permission check.

create or replace function public.has_role_permission(
  p_module text,
  p_action text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  actor_role text;
  role_key text;
  saved_value text;
begin
  if auth.uid() is null then
    return false;
  end if;

  -- Head Office Admin retains operational override; the matrix governs managed roles.
  if public.is_team_admin() then
    return true;
  end if;

  actor_role := public.sales_entry_actor_role();
  role_key := case actor_role
    when 'so' then 'sales_officer'
    else actor_role
  end;

  if role_key is null then
    return false;
  end if;

  select rp.action_permissions #>> array[p_module, p_action]
    into saved_value
  from public.role_permissions rp
  where rp.role_key = role_key;

  if saved_value in ('true', 'false') then
    return saved_value = 'true';
  end if;

  -- Match the application's safe default matrix until an Admin explicitly
  -- saves a value for this module/action. A stored false always overrides.
  return case
    when role_key = 'sales_officer' then
      (p_module = 'Daily Sales Report' and p_action in ('create','edit','delete','export','download'))
      or (p_module = 'Lifting Entry' and p_action in ('create','edit'))
      or (p_module in ('Reports','Self Monitoring Analysis') and p_action in ('export','download'))
      or (p_module = 'Settings' and p_action = 'edit')

    when role_key in ('asm','rsm','zone_manager','division_manager') then
      (p_module = 'Daily Sales Report' and p_action in ('create','edit','approve','return','export','download'))
      or (p_module = 'Work Calendar' and p_action = 'edit')
      or (p_module = 'Target & Achievement' and p_action in ('create','edit'))
      or (p_module = 'SKU & Stock' and p_action = 'edit')
      or (p_module = 'Lifting Entry' and p_action in ('create','edit'))
      or (p_module = 'Team Management' and p_action in ('create','edit'))
      or (p_module in ('Reports','Self Monitoring Analysis') and p_action in ('export','download'))
      or (p_module = 'Settings' and p_action = 'edit')

    when role_key in ('national_admin','mis') then
      p_module in ('Reports','Self Monitoring Analysis')
      and p_action in ('export','download')

    when role_key = 'system_admin' then
      (p_module = 'Team Management' and p_action in ('create','edit','delete'))
      or (p_module = 'Audit Trail' and p_action in ('export','download'))
      or (p_module = 'Settings' and p_action = 'edit')

    else false
  end;
end;
$$;

-- The action check is applied inside PostgreSQL, so bypassing the UI cannot
-- bypass Create, Edit, Approve or Delete permissions for Sales Entry.
create or replace function public.enforce_sales_entry_action_permission()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if not public.has_role_permission('Daily Sales Report', 'create') then
      raise exception 'Permission denied: Daily Sales Report / Create';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.last_edited_at is distinct from old.last_edited_at
       and new.last_edited_by = auth.uid()
       and not public.has_role_permission('Daily Sales Report', 'edit') then
      raise exception 'Permission denied: Daily Sales Report / Edit';
    end if;

    if old.status is distinct from new.status and new.status = 'approved'
       and not public.has_role_permission('Daily Sales Report', 'approve') then
      raise exception 'Permission denied: Daily Sales Report / Approve';
    end if;

    if old.status is distinct from new.status and new.status = 'deleted'
       and not public.has_role_permission('Daily Sales Report', 'delete') then
      raise exception 'Permission denied: Daily Sales Report / Delete';
    end if;
    return new;
  end if;

  raise exception 'Direct deletion of Sales Entry reports is not permitted';
end;
$$;

drop trigger if exists trg_enforce_sales_entry_action_permission
on public.sales_entry_reports;

create trigger trg_enforce_sales_entry_action_permission
before insert or update or delete
on public.sales_entry_reports
for each row
execute function public.enforce_sales_entry_action_permission();

revoke all on function public.has_role_permission(text, text) from public, anon, authenticated;
revoke all on function public.enforce_sales_entry_action_permission() from public, anon, authenticated;

comment on function public.has_role_permission(text, text) is
  'Evaluates the central role_permissions action matrix, with application defaults when no explicit value has been saved.';
comment on function public.enforce_sales_entry_action_permission() is
  'Database trigger enforcing Create, Edit, Approve and Delete action permissions for Sales Entry.';


-- Align edit eligibility with the permission matrix: an SO may edit only its own
-- report; assigned ASM, RSM, or Division Manager may edit within assigned scope.
create or replace function public.sales_entry_edit(
  p_report_id uuid,
  p_lines jsonb,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.sales_entry_reports%rowtype;
  before_json jsonb;
  item jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select *
    into r
  from public.sales_entry_reports
  where id = p_report_id
  for update;

  if not found then
    raise exception 'Report not found';
  end if;

  if r.status not in ('pending_approval', 'pending_correction') then
    raise exception 'Only pending reports can be edited';
  end if;

  if public.sales_entry_actor_role() not in ('so', 'asm', 'rsm', 'division_manager')
     or not public.sales_entry_can_act_for_so(r.so_unit_id) then
    raise exception 'You are not authorized to edit this SO report';
  end if;

  if not public.sales_entry_date_is_open(r.report_date, true) then
    raise exception 'Existing-entry editing is locked for this date';
  end if;

  if nullif(trim(p_reason), '') is null then
    raise exception 'Edit reason is required';
  end if;

  select coalesce(jsonb_agg(to_jsonb(l) order by l.sku_id), '[]'::jsonb)
    into before_json
  from public.sales_entry_lines l
  where l.report_id = p_report_id;

  if jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'SKU lines must be a JSON array';
  end if;
  if jsonb_array_length(p_lines) = 0 then
    raise exception 'At least one SKU line is required';
  end if;

  delete from public.sales_entry_lines
  where report_id = p_report_id;

  for item in select value from jsonb_array_elements(p_lines) loop
    if not exists (
      select 1 from public.sku_items s
      where s.id = (item->>'sku_id')::uuid and s.is_active
    ) then
      raise exception 'Invalid or inactive SKU';
    end if;

    insert into public.sales_entry_lines(
      report_id, sku_id, order_qty, order_value, ims_qty, ims_value
    )
    values (
      p_report_id,
      (item->>'sku_id')::uuid,
      coalesce((item->>'order_qty')::numeric, 0),
      coalesce((item->>'order_value')::numeric, 0),
      coalesce((item->>'ims_qty')::numeric, 0),
      coalesce((item->>'ims_value')::numeric, 0)
    );
  end loop;

  update public.sales_entry_reports
  set last_edited_by = auth.uid(),
      last_edited_at = now(),
      updated_at = now()
  where id = p_report_id;

  perform public.sales_entry_write_audit(
    p_report_id,
    'edited',
    p_reason,
    before_json,
    (
      select coalesce(jsonb_agg(to_jsonb(l) order by l.sku_id), '[]'::jsonb)
      from public.sales_entry_lines l
      where l.report_id = p_report_id
    )
  );
end;
$$;

revoke all on function public.sales_entry_edit(uuid, jsonb, text) from public, anon;
grant execute on function public.sales_entry_edit(uuid, jsonb, text) to authenticated;

comment on function public.sales_entry_edit(uuid, jsonb, text) is
  'Edits pending reports within the actor scope; SO may edit own reports, while ASM/RSM/Division Manager may edit assigned SO reports. Central action permissions are enforced by the report trigger.';


-- Each signed-in employee may read only the permission row for their own
-- primary role; only Head Office Admin retains full management access.
create or replace function public.current_role_permission_key()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case public.sales_entry_actor_role()
    when 'so' then 'sales_officer'
    else public.sales_entry_actor_role()
  end;
$$;

revoke all on function public.current_role_permission_key() from public, anon;
grant execute on function public.current_role_permission_key() to authenticated;

drop policy if exists "Users read own role permissions" on public.role_permissions;
create policy "Users read own role permissions"
on public.role_permissions
for select
to authenticated
using (
  public.is_team_admin()
  or role_key = public.current_role_permission_key()
);
