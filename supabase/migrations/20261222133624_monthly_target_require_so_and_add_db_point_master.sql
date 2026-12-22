create or replace function public.target_achievement_area_options()
returns table(id uuid, code text, name text)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not (public.is_team_admin() or public.has_role_panel_access('Target & Achievement')) then
    raise exception 'Permission denied: Target & Achievement';
  end if;
  return query
  select u.id,u.code,u.name
  from public.org_units u
  where u.unit_type='asm_area' and u.is_active
    and (public.is_team_admin() or public.can_access_org_unit(u.id))
  order by u.name,u.code;
end;
$$;

create or replace function public.target_achievement_create_db_point(
  p_parent_area_unit_id uuid,
  p_name text
)
returns table(id uuid, code text, name text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_code text;
  v_name text := trim(coalesce(p_name,''));
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.has_role_panel_access('Target & Achievement') then
    raise exception 'Permission denied: Target & Achievement panel access';
  end if;
  if not public.has_role_permission('Target & Achievement','create') then
    raise exception 'Permission denied: Target & Achievement / Create';
  end if;
  if v_name = '' then raise exception 'DB Point Area name is required'; end if;
  if length(v_name) > 120 then raise exception 'DB Point Area name is too long'; end if;
  if not exists (
    select 1 from public.org_units a
    where a.id=p_parent_area_unit_id and a.unit_type='asm_area' and a.is_active
      and (public.is_team_admin() or public.can_access_org_unit(a.id))
  ) then
    raise exception 'Select an active Area within your permitted scope';
  end if;
  if exists (
    select 1 from public.org_units d
    where d.unit_type='db_point' and d.parent_id=p_parent_area_unit_id
      and d.is_active and lower(trim(d.name))=lower(v_name)
  ) then
    raise exception 'This DB Point Area already exists under the selected Area';
  end if;
  v_id := gen_random_uuid();
  v_code := 'DBP-' || upper(substr(replace(v_id::text,'-',''),1,12));
  insert into public.org_units(id,parent_id,unit_type,code,name,is_active,effective_from)
  values(v_id,p_parent_area_unit_id,'db_point',v_code,v_name,true,current_date);
  insert into public.audit_log(actor_user_id,entity_table,entity_id,action,new_data)
  values(auth.uid(),'org_units',v_id::text,'created',
    jsonb_build_object('unit_type','db_point','parent_id',p_parent_area_unit_id,'code',v_code,'name',v_name,'source','Target & Achievement'));
  return query select v_id,v_code,v_name;
end;
$$;

create or replace function public.enforce_monthly_target_so_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_parent uuid;
  v_type text;
begin
  if new.so_unit_id is null then
    raise exception 'Employee Name (SO) is mandatory for monthly targets';
  end if;
  select unit_type,parent_id into v_type,v_parent
  from public.org_units where id=new.so_unit_id and is_active;
  if v_type is distinct from 'so' or v_parent is distinct from new.db_point_unit_id then
    raise exception 'Selected SO must be assigned under the selected DB Point';
  end if;
  if not exists (
    select 1 from public.org_units d
    where d.id=new.db_point_unit_id and d.unit_type='db_point' and d.is_active
  ) then
    raise exception 'An active DB Point Area is mandatory';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_monthly_target_so_owner on public.monthly_targets;
create trigger trg_enforce_monthly_target_so_owner
before insert or update of db_point_unit_id,so_unit_id on public.monthly_targets
for each row execute function public.enforce_monthly_target_so_owner();

revoke all on function public.target_achievement_area_options() from public, anon;
grant execute on function public.target_achievement_area_options() to authenticated;
revoke all on function public.target_achievement_create_db_point(uuid,text) from public, anon;
grant execute on function public.target_achievement_create_db_point(uuid,text) to authenticated;
revoke all on function public.enforce_monthly_target_so_owner() from public, anon, authenticated;
