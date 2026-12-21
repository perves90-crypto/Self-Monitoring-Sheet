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
