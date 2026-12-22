-- Admin Distribution Setup: atomic distributor master + account mapping.
-- Additive only. Review and validate in staging before applying to production.

alter table public.user_scope_assignments
  drop constraint if exists user_scope_assignments_role_check;
alter table public.user_scope_assignments
  add constraint user_scope_assignments_role_check
  check (role in ('so','sales_officer','asm','rsm','region_manager','zone_manager','division_manager','national_admin','mis','system_admin','it','admin_department','admin','distributor'));

create table if not exists public.supply_chain_distributors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete restrict,
  location_id uuid not null unique references public.supply_chain_locations(id) on delete restrict,
  db_id text not null,
  db_name text not null,
  db_code text not null,
  db_address text not null,
  db_mobile_number text not null,
  login_id text not null,
  division_unit_id uuid not null references public.org_units(id) on delete restrict,
  region_unit_id uuid not null references public.org_units(id) on delete restrict,
  area_unit_id uuid not null references public.org_units(id) on delete restrict,
  db_point_area_unit_id uuid not null references public.org_units(id) on delete restrict,
  assigned_depot_location_id uuid not null references public.supply_chain_locations(id) on delete restrict,
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint supply_chain_distributors_db_id_key unique (db_id),
  constraint supply_chain_distributors_db_code_key unique (db_code),
  constraint supply_chain_distributors_login_id_key unique (login_id)
);

create unique index if not exists supply_chain_distributors_db_id_ci_idx on public.supply_chain_distributors(lower(db_id));
create unique index if not exists supply_chain_distributors_db_code_ci_idx on public.supply_chain_distributors(lower(db_code));
create unique index if not exists supply_chain_distributors_login_id_ci_idx on public.supply_chain_distributors(lower(login_id));
create unique index if not exists user_profiles_employee_code_ci_idx on public.user_profiles(lower(employee_code)) where employee_code is not null;

create index if not exists supply_chain_distributors_org_idx
  on public.supply_chain_distributors(division_unit_id,region_unit_id,area_unit_id,db_point_area_unit_id);
create index if not exists supply_chain_distributors_depot_idx
  on public.supply_chain_distributors(assigned_depot_location_id,is_active);

alter table public.supply_chain_distributors enable row level security;
drop policy if exists "admins read distributor setup" on public.supply_chain_distributors;
create policy "admins read distributor setup"
on public.supply_chain_distributors for select to authenticated
using (exists (
  select 1 from public.user_scope_assignments a
  where a.user_id=auth.uid() and a.is_active
    and a.role in ('system_admin','admin_department','admin')
));
revoke all on public.supply_chain_distributors from anon,authenticated;
grant select on public.supply_chain_distributors to authenticated;

create or replace function public.admin_create_distributor_setup(p_user_id uuid,p_actor_user_id uuid,p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path=public
as $$
declare
  v_location_id uuid;
  v_depot_id uuid;
  v_division_id uuid;
  v_region_id uuid;
  v_area_id uuid;
  v_db_point_id uuid;
  v_result uuid;
  v_code text;
  v_name text;
  v_login text;
  v_db_id text;
begin
  if auth.role() <> 'service_role' then
    raise exception 'This operation is available only through the secured account provisioning service';
  end if;
  if p_user_id is null or p_actor_user_id is null then raise exception 'Authenticated administrator is required'; end if;

  v_code := upper(btrim(coalesce(p_data->>'db_code','')));
  v_name := btrim(coalesce(p_data->>'db_name',''));
  v_login := btrim(coalesce(p_data->>'login_id',''));
  v_db_id := btrim(coalesce(p_data->>'db_id',''));
  if v_code='' or v_name='' or v_login='' or v_db_id='' then
    raise exception 'Complete DB ID, DB Name, DB Code and Login ID';
  end if;
  if length(v_code)>40 or length(v_login)>32 or v_login !~ '^[A-Za-z0-9_-]{3,32}$' then
    raise exception 'DB Code or Login ID format is invalid';
  end if;
  if nullif(btrim(coalesce(p_data->>'db_address','')),'') is null
     or nullif(btrim(coalesce(p_data->>'db_mobile_number','')),'') is null then
    raise exception 'DB Address and DB Mobile Number are required';
  end if;

  v_division_id := (p_data->>'division_unit_id')::uuid;
  v_region_id := (p_data->>'region_unit_id')::uuid;
  v_area_id := (p_data->>'area_unit_id')::uuid;
  v_db_point_id := (p_data->>'db_point_area_unit_id')::uuid;
  v_depot_id := (p_data->>'assigned_depot_location_id')::uuid;

  if not exists(select 1 from public.org_units where id=v_division_id and unit_type='division' and is_active) then raise exception 'Select a valid active Division'; end if;
  if not exists(select 1 from public.org_units where id=v_region_id and unit_type='region' and parent_id=v_division_id and is_active) then raise exception 'Region does not belong to the selected Division'; end if;
  if not exists(select 1 from public.org_units where id=v_area_id and unit_type='asm_area' and parent_id=v_region_id and is_active) then raise exception 'Area does not belong to the selected Region'; end if;
  if not exists(select 1 from public.org_units where id=v_db_point_id and unit_type='db_point' and parent_id=v_area_id and is_active) then raise exception 'DB Point Area does not belong to the selected Area'; end if;
  if not exists(select 1 from public.supply_chain_locations where id=v_depot_id and location_type='depot' and is_active) then raise exception 'Select a valid active Central Depot'; end if;

  if exists(select 1 from public.supply_chain_distributors where lower(db_id)=lower(v_db_id)
       or lower(db_code)=lower(v_code) or lower(login_id)=lower(v_login))
     or exists(select 1 from public.user_profiles where lower(employee_code)=lower(v_login)) then
    raise exception 'Duplicate DB ID, DB Code or Login ID already exists';
  end if;

  insert into public.supply_chain_locations(location_type,location_code,location_name,org_unit_id,is_active)
  values('distributor',v_code,v_name,v_db_point_id,true)
  returning id into v_location_id;

  insert into public.supply_chain_distributors(
    user_id,location_id,db_id,db_name,db_code,db_address,db_mobile_number,login_id,
    division_unit_id,region_unit_id,area_unit_id,db_point_area_unit_id,assigned_depot_location_id,
    created_by,updated_by
  ) values (
    p_user_id,v_location_id,v_db_id,v_name,v_code,btrim(p_data->>'db_address'),
    btrim(p_data->>'db_mobile_number'),v_login,v_division_id,v_region_id,v_area_id,v_db_point_id,
    v_depot_id,p_actor_user_id,p_actor_user_id
  ) returning id into v_result;

  insert into public.user_profiles(user_id,display_name,employee_code,phone,is_active)
  values(p_user_id,v_name,v_login,btrim(p_data->>'db_mobile_number'),true);

  insert into public.user_scope_assignments(user_id,role,org_unit_id,is_primary,is_active)
  values(p_user_id,'distributor',v_db_point_id,true,true);

  insert into public.supply_chain_role_assignments(user_id,role_key,location_id,is_primary,is_active)
  values(p_user_id,'distributor',v_location_id,true,true);

  insert into public.audit_log(actor_user_id,entity_table,entity_id,action,old_data,new_data)
  values(p_actor_user_id,'supply_chain_distributors',v_result::text,'created',null,
    jsonb_build_object('db_id',v_db_id,'db_code',v_code,'login_id',v_login,
      'division_unit_id',v_division_id,'region_unit_id',v_region_id,'area_unit_id',v_area_id,
      'db_point_area_unit_id',v_db_point_id,'assigned_depot_location_id',v_depot_id,
      'created_user_id',p_user_id));
  return v_result;
end;
$$;

revoke all on function public.admin_create_distributor_setup(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.admin_create_distributor_setup(uuid,uuid,jsonb) to service_role;
