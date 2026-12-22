-- Distributor DB type, automatic numeric DB Code/Login ID sequence, and encrypted common password settings.
-- Additive migration. Validate in staging before production rollout.

alter table public.supply_chain_distributors
  add column if not exists db_type text;

update public.supply_chain_distributors
set db_type = 'General Distributor'
where db_type is null;

alter table public.supply_chain_distributors
  alter column db_type set not null,
  alter column db_type set default 'General Distributor';

alter table public.supply_chain_distributors
  drop constraint if exists supply_chain_distributors_db_type_check;
alter table public.supply_chain_distributors
  add constraint supply_chain_distributors_db_type_check
  check (db_type in (
    'General Distributor','Commission Distributor','Wholesale Distributor',
    'Export','Corporate','Chain Shop','Institutional Distributor',
    'Sub-Distributor','E-commerce Distributor','Project & Tender Distributor',
    'Exclusive Distributor','Regional Distributor'
  ));

create table if not exists public.supply_chain_distributor_code_config (
  singleton boolean primary key default true check (singleton),
  next_code text not null,
  common_password_ciphertext text not null,
  updated_by uuid not null references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now(),
  constraint supply_chain_distributor_code_config_next_code_check
    check (next_code ~ '^[0-9]{6,30}$')
);

alter table public.supply_chain_distributor_code_config enable row level security;
revoke all on public.supply_chain_distributor_code_config from public, anon, authenticated;

create or replace function public.admin_save_distributor_code_config(
  p_starting_code text,
  p_common_password_ciphertext text,
  p_actor_user_id uuid
) returns text
language plpgsql
security definer
set search_path=public
as $$
begin
  if auth.role() <> 'service_role' then
    raise exception 'This operation is available only through the secured administration service';
  end if;
  if p_actor_user_id is null then raise exception 'Administrator is required'; end if;
  if p_starting_code !~ '^[0-9]{6,30}$' then
    raise exception 'Starting DB Code must contain at least 6 digits';
  end if;
  if coalesce(length(p_common_password_ciphertext),0) < 40 then
    raise exception 'Encrypted common password is invalid';
  end if;

  insert into public.supply_chain_distributor_code_config(singleton,next_code,common_password_ciphertext,updated_by)
  values(true,p_starting_code,p_common_password_ciphertext,p_actor_user_id)
  on conflict(singleton) do update
    set next_code=excluded.next_code,
        common_password_ciphertext=excluded.common_password_ciphertext,
        updated_by=excluded.updated_by,
        updated_at=now();

  return p_starting_code;
end;
$$;

create or replace function public.admin_get_distributor_code_status()
returns table(configured boolean,next_code text)
language sql
security definer
set search_path=public
as $$
  select true, c.next_code
  from public.supply_chain_distributor_code_config c
  where c.singleton=true
  union all
  select false, null::text
  where not exists(select 1 from public.supply_chain_distributor_code_config where singleton=true)
  limit 1;
$$;

create or replace function public.admin_allocate_distributor_code()
returns text
language plpgsql
security definer
set search_path=public
as $
declare
  v_code text;
begin
  if auth.role() <> 'service_role' then
    raise exception 'This operation is available only through the secured account provisioning service';
  end if;
  select next_code into v_code
  from public.supply_chain_distributor_code_config
  where singleton=true;
  if v_code is null then raise exception 'Configure the Starting DB Code and Common Password first'; end if;
  -- Read-only reservation preview. The counter advances only inside the successful
  -- master/profile creation transaction, so rejected submissions do not consume codes.
  return v_code;
end;
$;

create or replace function public.admin_get_distributor_common_password_ciphertext()
returns text
language sql
security definer
set search_path=public
as $$
  select common_password_ciphertext
  from public.supply_chain_distributor_code_config
  where singleton=true;
$$;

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
  v_db_type text;
  v_expected_code text;
  v_next_code text;
  v_code_width integer;
begin
  if auth.role() <> 'service_role' then
    raise exception 'This operation is available only through the secured account provisioning service';
  end if;
  if p_user_id is null or p_actor_user_id is null then raise exception 'Authenticated administrator is required'; end if;

  v_code := upper(btrim(coalesce(p_data->>'db_code','')));
  v_name := btrim(coalesce(p_data->>'db_name',''));
  v_login := btrim(coalesce(p_data->>'login_id',''));
  v_db_id := btrim(coalesce(p_data->>'db_id',''));
  v_db_type := btrim(coalesce(p_data->>'db_type',''));
  if v_code !~ '^[0-9]{6,30}
  if v_name='' or v_db_id='' then raise exception 'DB ID and DB Name are required'; end if;
  if v_db_type not in (
    'General Distributor','Commission Distributor','Wholesale Distributor',
    'Export','Corporate','Chain Shop','Institutional Distributor',
    'Sub-Distributor','E-commerce Distributor','Project & Tender Distributor',
    'Exclusive Distributor','Regional Distributor'
  ) then raise exception 'Select a valid DB Type'; end if;
  if length(v_code)>30 then raise exception 'DB Code is too long'; end if;
  if nullif(btrim(coalesce(p_data->>'db_address','')),'') is null
     or nullif(btrim(coalesce(p_data->>'db_mobile_number','')),'') is null then
    raise exception 'DB Address and DB Mobile Number are required';
  end if;

  v_division_id := (p_data->>'division_unit_id')::uuid;
  v_region_id := (p_data->>'region_unit_id')::uuid;
  v_area_id := (p_data->>'area_unit_id')::uuid;
  v_db_point_id := (p_data->>'db_point_area_unit_id')::uuid;
  v_depot_id := (p_data->>'assigned_depot_location_id')::uuid;

  if not exists(select 1 from public.org_units where id=v_division_id and unit_type='zone' and is_active) then raise exception 'Select a valid active Division'; end if;
  if not exists(select 1 from public.org_units where id=v_region_id and unit_type='region' and parent_id=v_division_id and is_active) then raise exception 'Region does not belong to the selected Division'; end if;
  if not exists(select 1 from public.org_units where id=v_area_id and unit_type='asm_area' and parent_id=v_region_id and is_active) then raise exception 'Area does not belong to the selected Region'; end if;
  if not exists(select 1 from public.org_units where id=v_db_point_id and unit_type='db_point' and parent_id=v_area_id and is_active) then raise exception 'DB Point Area does not belong to the selected Area'; end if;
  if not exists(select 1 from public.supply_chain_locations where id=v_depot_id and location_type='depot' and is_active) then raise exception 'Select a valid active Central Depot'; end if;

  if exists(select 1 from public.supply_chain_distributors where lower(db_id)=lower(v_db_id)
       or lower(db_code)=lower(v_code) or lower(login_id)=lower(v_login))
     or exists(select 1 from public.user_profiles where lower(employee_code)=lower(v_login)) then
    raise exception 'Duplicate DB ID or generated Login ID already exists';
  end if;

  insert into public.supply_chain_locations(location_type,location_code,location_name,org_unit_id,is_active)
  values('distributor',v_code,v_name,v_db_point_id,true)
  returning id into v_location_id;

  insert into public.supply_chain_distributors(
    user_id,location_id,db_id,db_name,db_type,db_code,db_address,db_mobile_number,login_id,
    division_unit_id,region_unit_id,area_unit_id,db_point_area_unit_id,assigned_depot_location_id,
    created_by,updated_by
  ) values (
    p_user_id,v_location_id,v_db_id,v_name,v_db_type,v_code,btrim(p_data->>'db_address'),
    btrim(p_data->>'db_mobile_number'),v_login,v_division_id,v_region_id,v_area_id,v_db_point_id,
    v_depot_id,p_actor_user_id,p_actor_user_id
  ) returning id into v_result;

  insert into public.user_profiles(user_id,display_name,employee_code,phone,is_active)
  values(p_user_id,v_name,v_login,btrim(p_data->>'db_mobile_number'));

  insert into public.user_scope_assignments(user_id,role,org_unit_id,is_primary,is_active)
  values(p_user_id,'distributor',v_db_point_id,true,true);

  insert into public.supply_chain_role_assignments(user_id,role_key,location_id,is_primary,is_active)
  values(p_user_id,'distributor',v_location_id,true,true);

  insert into public.audit_log(actor_user_id,entity_table,entity_id,action,old_data,new_data)
  values(p_actor_user_id,'supply_chain_distributors',v_result::text,'created',null,
    jsonb_build_object('db_id',v_db_id,'db_name',v_name,'db_type',v_db_type,
      'db_code',v_code,'login_id',v_login,'division_unit_id',v_division_id,
      'region_unit_id',v_region_id,'area_unit_id',v_area_id,
      'db_point_area_unit_id',v_db_point_id,'assigned_depot_location_id',v_depot_id,
      'created_user_id',p_user_id));

  v_next_code := (v_expected_code::numeric + 1)::text;
  if length(v_next_code) > 30 then raise exception 'DB Code sequence reached the maximum supported length'; end if;
  update public.supply_chain_distributor_code_config
  set next_code=lpad(v_next_code,greatest(v_code_width,length(v_next_code)),'0'), updated_at=now()
  where singleton=true;

  return v_result;
end;
$$;

revoke all on function public.admin_save_distributor_code_config(text,text,uuid) from public,anon,authenticated;
revoke all on function public.admin_get_distributor_code_status() from public,anon,authenticated;
revoke all on function public.admin_allocate_distributor_code() from public,anon,authenticated;
revoke all on function public.admin_get_distributor_common_password_ciphertext() from public,anon,authenticated;
revoke all on function public.admin_create_distributor_setup(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.admin_save_distributor_code_config(text,text,uuid) to service_role;
grant execute on function public.admin_get_distributor_code_status() to service_role;
grant execute on function public.admin_allocate_distributor_code() to service_role;
grant execute on function public.admin_get_distributor_common_password_ciphertext() to service_role;
grant execute on function public.admin_create_distributor_setup(uuid,uuid,jsonb) to service_role;
 or v_login <> v_code then
    raise exception 'Generated DB Code and Login ID must be the same numeric code of at least 6 digits';
  end if;
  select next_code into v_expected_code
  from public.supply_chain_distributor_code_config
  where singleton=true
  for update;
  if v_expected_code is null then raise exception 'Configure the Starting DB Code and Common Password first'; end if;
  if v_expected_code <> v_code then
    raise exception 'DB Code sequence changed during account creation. Please retry.';
  end if;
  v_code_width := length(v_expected_code);
  if v_name='' or v_db_id='' then raise exception 'DB ID and DB Name are required'; end if;
  if v_db_type not in (
    'General Distributor','Commission Distributor','Wholesale Distributor',
    'Export','Corporate','Chain Shop','Institutional Distributor',
    'Sub-Distributor','E-commerce Distributor','Project & Tender Distributor',
    'Exclusive Distributor','Regional Distributor'
  ) then raise exception 'Select a valid DB Type'; end if;
  if length(v_code)>30 then raise exception 'DB Code is too long'; end if;
  if nullif(btrim(coalesce(p_data->>'db_address','')),'') is null
     or nullif(btrim(coalesce(p_data->>'db_mobile_number','')),'') is null then
    raise exception 'DB Address and DB Mobile Number are required';
  end if;

  v_division_id := (p_data->>'division_unit_id')::uuid;
  v_region_id := (p_data->>'region_unit_id')::uuid;
  v_area_id := (p_data->>'area_unit_id')::uuid;
  v_db_point_id := (p_data->>'db_point_area_unit_id')::uuid;
  v_depot_id := (p_data->>'assigned_depot_location_id')::uuid;

  if not exists(select 1 from public.org_units where id=v_division_id and unit_type='zone' and is_active) then raise exception 'Select a valid active Division'; end if;
  if not exists(select 1 from public.org_units where id=v_region_id and unit_type='region' and parent_id=v_division_id and is_active) then raise exception 'Region does not belong to the selected Division'; end if;
  if not exists(select 1 from public.org_units where id=v_area_id and unit_type='asm_area' and parent_id=v_region_id and is_active) then raise exception 'Area does not belong to the selected Region'; end if;
  if not exists(select 1 from public.org_units where id=v_db_point_id and unit_type='db_point' and parent_id=v_area_id and is_active) then raise exception 'DB Point Area does not belong to the selected Area'; end if;
  if not exists(select 1 from public.supply_chain_locations where id=v_depot_id and location_type='depot' and is_active) then raise exception 'Select a valid active Central Depot'; end if;

  if exists(select 1 from public.supply_chain_distributors where lower(db_id)=lower(v_db_id)
       or lower(db_code)=lower(v_code) or lower(login_id)=lower(v_login))
     or exists(select 1 from public.user_profiles where lower(employee_code)=lower(v_login)) then
    raise exception 'Duplicate DB ID or generated Login ID already exists';
  end if;

  insert into public.supply_chain_locations(location_type,location_code,location_name,org_unit_id,is_active)
  values('distributor',v_code,v_name,v_db_point_id,true)
  returning id into v_location_id;

  insert into public.supply_chain_distributors(
    user_id,location_id,db_id,db_name,db_type,db_code,db_address,db_mobile_number,login_id,
    division_unit_id,region_unit_id,area_unit_id,db_point_area_unit_id,assigned_depot_location_id,
    created_by,updated_by
  ) values (
    p_user_id,v_location_id,v_db_id,v_name,v_db_type,v_code,btrim(p_data->>'db_address'),
    btrim(p_data->>'db_mobile_number'),v_login,v_division_id,v_region_id,v_area_id,v_db_point_id,
    v_depot_id,p_actor_user_id,p_actor_user_id
  ) returning id into v_result;

  insert into public.user_profiles(user_id,display_name,employee_code,phone,is_active)
  values(p_user_id,v_name,v_login,btrim(p_data->>'db_mobile_number'));

  insert into public.user_scope_assignments(user_id,role,org_unit_id,is_primary,is_active)
  values(p_user_id,'distributor',v_db_point_id,true,true);

  insert into public.supply_chain_role_assignments(user_id,role_key,location_id,is_primary,is_active)
  values(p_user_id,'distributor',v_location_id,true,true);

  insert into public.audit_log(actor_user_id,entity_table,entity_id,action,old_data,new_data)
  values(p_actor_user_id,'supply_chain_distributors',v_result::text,'created',null,
    jsonb_build_object('db_id',v_db_id,'db_name',v_name,'db_type',v_db_type,
      'db_code',v_code,'login_id',v_login,'division_unit_id',v_division_id,
      'region_unit_id',v_region_id,'area_unit_id',v_area_id,
      'db_point_area_unit_id',v_db_point_id,'assigned_depot_location_id',v_depot_id,
      'created_user_id',p_user_id));
  return v_result;
end;
$$;

revoke all on function public.admin_save_distributor_code_config(text,text,uuid) from public,anon,authenticated;
revoke all on function public.admin_get_distributor_code_status() from public,anon,authenticated;
revoke all on function public.admin_allocate_distributor_code() from public,anon,authenticated;
revoke all on function public.admin_get_distributor_common_password_ciphertext() from public,anon,authenticated;
revoke all on function public.admin_create_distributor_setup(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.admin_save_distributor_code_config(text,text,uuid) to service_role;
grant execute on function public.admin_get_distributor_code_status() to service_role;
grant execute on function public.admin_allocate_distributor_code() to service_role;
grant execute on function public.admin_get_distributor_common_password_ciphertext() to service_role;
grant execute on function public.admin_create_distributor_setup(uuid,uuid,jsonb) to service_role;
