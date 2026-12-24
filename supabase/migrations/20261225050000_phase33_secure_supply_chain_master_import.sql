-- Phase 33: tenant-bound Supply Chain master-data import backend.
-- Preview and commit are server-validated; commit is atomic and idempotent.
begin;

alter table public.supply_chain_locations
  add column if not exists metadata jsonb not null default '{}'::jsonb;

create unique index if not exists supply_chain_locations_tenant_type_code_uidx
  on public.supply_chain_locations(company_id, concern_id, location_type, lower(location_code));

create table if not exists public.supply_chain_master_import_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  concern_id uuid not null,
  actor_user_id uuid not null,
  idempotency_key text not null,
  payload_fingerprint text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  constraint supply_chain_master_import_runs_tenant_fk
    foreign key (concern_id, company_id) references public.concerns(id, company_id),
  constraint supply_chain_master_import_runs_idempotency_uidx
    unique (company_id, concern_id, idempotency_key)
);
alter table public.supply_chain_master_import_runs enable row level security;
revoke all on public.supply_chain_master_import_runs from public, anon, authenticated;

create or replace function public.supply_chain_master_import_preflight(
  p_company_id uuid, p_concern_id uuid, p_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_errors jsonb := '[]'::jsonb;
  v_row jsonb;
  v_code text;
  v_employee text;
  v_org_code text;
  v_role_key text;
  v_count integer;
  v_required text[] := array['Jashore Central Depot','Mymensingh Central Depot','Chittagong Central Depot','Bogura Central Depot','Faridpur Central Depot','Rangpur Central Depot','Dhaka Warehouse Central Depot'];
  v_name text;
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  if p_company_id is null or p_concern_id is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Company, Concern and workbook payload are required';
  end if;
  if not public.supply_chain_has_active_concern_membership(v_actor,p_company_id,p_concern_id) then
    raise exception 'Active Company and Concern membership required';
  end if;
  select a.role_key into v_role
  from public.supply_chain_role_assignments a
  where a.user_id=v_actor and a.company_id=p_company_id and a.concern_id=p_concern_id
    and a.is_active and a.is_primary
  order by a.created_at desc limit 1;
  if v_role is null or v_role not in ('admin_department','distribution_manager') then
    raise exception 'Only an assigned Admin Department or Distribution Manager may import Supply Chain master data';
  end if;

  if jsonb_typeof(p_payload->'depots') is distinct from 'array'
     or jsonb_typeof(p_payload->'factories') is distinct from 'array'
     or jsonb_typeof(p_payload->'distributors') is distinct from 'array'
     or jsonb_typeof(p_payload->'assignments') is distinct from 'array' then
    return jsonb_build_object('valid',false,'errors',jsonb_build_array('Payload must contain depots, factories, distributors and assignments arrays'));
  end if;

  foreach v_name in array v_required loop
    if not exists (select 1 from jsonb_array_elements(p_payload->'depots') d where lower(btrim(d->>'name'))=lower(v_name)) then
      v_errors:=v_errors||jsonb_build_array('Required Central Depot missing: '||v_name);
    end if;
  end loop;

  for v_row in select value from jsonb_array_elements(p_payload->'depots') loop
    v_code:=nullif(btrim(v_row->>'code'),'');
    v_name:=nullif(btrim(v_row->>'name'),'');
    if v_code is null or v_name is null then v_errors:=v_errors||jsonb_build_array('Depot row requires code and name'); continue; end if;
    if exists(select 1 from public.supply_chain_locations l where l.company_id=p_company_id and l.concern_id=p_concern_id and l.location_type='depot' and lower(l.location_code)=lower(v_code)) then
      v_errors:=v_errors||jsonb_build_array('Depot code already exists: '||v_code);
    end if;
    if (select count(*) from jsonb_array_elements(p_payload->'depots') x where lower(x->>'code')=lower(v_code))>1 then
      v_errors:=v_errors||jsonb_build_array('Duplicate Depot code in workbook: '||v_code);
    end if;
  end loop;

  for v_row in select value from jsonb_array_elements(p_payload->'factories') loop
    v_code:=nullif(btrim(v_row->>'code'),'');
    if v_code is null or nullif(btrim(v_row->>'name'),'') is null then v_errors:=v_errors||jsonb_build_array('Factory row requires code and name'); continue; end if;
    if exists(select 1 from public.supply_chain_locations l where l.company_id=p_company_id and l.concern_id=p_concern_id and l.location_type='factory' and lower(l.location_code)=lower(v_code)) then
      v_errors:=v_errors||jsonb_build_array('Factory code already exists: '||v_code);
    end if;
    if (select count(*) from jsonb_array_elements(p_payload->'factories') x where lower(x->>'code')=lower(v_code))>1 then
      v_errors:=v_errors||jsonb_build_array('Duplicate Factory code in workbook: '||v_code);
    end if;
  end loop;

  for v_row in select value from jsonb_array_elements(p_payload->'distributors') loop
    v_code:=nullif(btrim(v_row->>'code'),'');
    if v_code is null or nullif(btrim(v_row->>'name'),'') is null or nullif(btrim(v_row->>'depot_code'),'') is null then
      v_errors:=v_errors||jsonb_build_array('Distributor row requires code, name and assigned depot code'); continue;
    end if;
    if not exists(select 1 from public.supply_chain_locations l where l.company_id=p_company_id and l.concern_id=p_concern_id and l.location_type='depot' and lower(l.location_code)=lower(v_row->>'depot_code'))
       and not exists(select 1 from jsonb_array_elements(p_payload->'depots') d where lower(d->>'code')=lower(v_row->>'depot_code')) then
      v_errors:=v_errors||jsonb_build_array('Distributor '||v_code||' references an unknown Depot code');
    end if;
    if exists(select 1 from public.supply_chain_locations l where l.company_id=p_company_id and l.concern_id=p_concern_id and l.location_type='distributor' and lower(l.location_code)=lower(v_code)) then
      v_errors:=v_errors||jsonb_build_array('Distributor code already exists: '||v_code);
    end if;
    if (select count(*) from jsonb_array_elements(p_payload->'distributors') x where lower(x->>'code')=lower(v_code))>1 then
      v_errors:=v_errors||jsonb_build_array('Duplicate Distributor code in workbook: '||v_code);
    end if;
    v_org_code:=nullif(btrim(v_row->>'db_point_area'),'');
    if v_org_code is null or (select count(*) from public.org_units u where u.is_active and u.unit_type='db_point_area' and lower(u.name)=lower(v_org_code))<>1 then
      v_errors:=v_errors||jsonb_build_array('Distributor '||v_code||' DB Point Area must resolve to exactly one active DB Point Area');
    end if;
  end loop;

  for v_row in select value from jsonb_array_elements(p_payload->'assignments') loop
    v_employee:=nullif(btrim(v_row->>'employee_id'),'');
    v_role_key:=lower(nullif(btrim(v_row->>'role'),''));
    if v_employee is null or v_role_key is null then
      v_errors:=v_errors||jsonb_build_array('Role assignment requires Employee ID and Supply Chain Role');
      continue;
    end if;
    if (select count(*) from public.user_profiles p where p.is_active and lower(p.employee_code)=lower(v_employee))<>1 then
      v_errors:=v_errors||jsonb_build_array('Employee ID must resolve to exactly one active employee profile: '||v_employee);
    end if;
    if v_role_key not in ('primary','distributor','asm','rsm','admin_department','order_management','finance','distribution_manager','depot','factory') then
      v_errors:=v_errors||jsonb_build_array('Unsupported Supply Chain role for employee: '||v_employee);
    end if;
    if coalesce(lower(v_row->>'active'),'yes') in ('yes','true','1')
       and coalesce(lower(v_row->>'primary'),'yes') in ('yes','true','1') then
      if exists (
        select 1 from public.supply_chain_role_assignments a
        join public.user_profiles p on p.user_id=a.user_id
        where lower(p.employee_code)=lower(v_employee) and a.company_id=p_company_id and a.concern_id=p_concern_id and a.is_active and a.is_primary
      ) then v_errors:=v_errors||jsonb_build_array('Employee already has an active primary Supply Chain assignment: '||v_employee); end if;
      if (select count(*) from jsonb_array_elements(p_payload->'assignments') x
        where lower(x->>'employee_id')=lower(v_employee)
          and coalesce(lower(x->>'active'),'yes') in ('yes','true','1')
          and coalesce(lower(x->>'primary'),'yes') in ('yes','true','1'))<>1 then
        v_errors:=v_errors||jsonb_build_array('Employee must have exactly one active primary assignment in workbook: '||v_employee);
      end if;
    end if;
    if v_role_key in ('asm','rsm','primary') then
      v_org_code:=nullif(btrim(v_row->>'org_unit_code'),'');
      if v_org_code is null or (select count(*) from public.org_units u where u.is_active and lower(u.code)=lower(v_org_code) and lower(u.unit_type)=lower(v_row->>'org_unit_type'))<>1 then
        v_errors:=v_errors||jsonb_build_array('Employee '||v_employee||' Org Unit code/type must resolve to exactly one active org unit');
      end if;
    elsif v_role_key in ('depot','factory','distributor') then
      v_code:=nullif(btrim(v_row->>'location_code'),'');
      if v_code is null then
        v_errors:=v_errors||jsonb_build_array('Employee '||v_employee||' requires a location code for role '||v_role_key);
      elsif v_role_key='depot' and not exists(select 1 from public.supply_chain_locations l where l.company_id=p_company_id and l.concern_id=p_concern_id and l.location_type='depot' and lower(l.location_code)=lower(v_code) and l.is_active)
        and not exists(select 1 from jsonb_array_elements(p_payload->'depots') d where lower(d->>'code')=lower(v_code) and coalesce(lower(d->>'active'),'yes') in ('yes','true','1')) then
        v_errors:=v_errors||jsonb_build_array('Depot role location does not resolve to an active Depot: '||v_code);
      elsif v_role_key='factory' and not exists(select 1 from jsonb_array_elements(p_payload->'factories') d where lower(d->>'code')=lower(v_code))
        and not exists(select 1 from public.supply_chain_locations l where l.company_id=p_company_id and l.concern_id=p_concern_id and l.location_type='factory' and lower(l.location_code)=lower(v_code) and l.is_active) then
        v_errors:=v_errors||jsonb_build_array('Factory role location does not resolve: '||v_code);
      elsif v_role_key='distributor' and not exists(select 1 from jsonb_array_elements(p_payload->'distributors') d where lower(d->>'code')=lower(v_code))
        and not exists(select 1 from public.supply_chain_locations l where l.company_id=p_company_id and l.concern_id=p_concern_id and l.location_type='distributor' and lower(l.location_code)=lower(v_code) and l.is_active) then
        v_errors:=v_errors||jsonb_build_array('Distributor role location does not resolve: '||v_code);
      end if;
    end if;
    if not exists(select 1 from public.user_profiles p join public.user_concern_memberships m on m.user_id=p.user_id
      where p.is_active and lower(p.employee_code)=lower(v_employee) and m.company_id=p_company_id and m.concern_id=p_concern_id and m.is_active) then
      v_errors:=v_errors||jsonb_build_array('Employee '||v_employee||' has no active membership in the selected Concern');
    end if;
  end loop;

  return jsonb_build_object('valid',jsonb_array_length(v_errors)=0,'errors',v_errors,
    'counts',jsonb_build_object('depots',jsonb_array_length(p_payload->'depots'),'factories',jsonb_array_length(p_payload->'factories'),
    'distributors',jsonb_array_length(p_payload->'distributors'),'assignments',jsonb_array_length(p_payload->'assignments')));
end;
$$;

create or replace function public.supply_chain_master_import_commit(
  p_company_id uuid, p_concern_id uuid, p_payload jsonb, p_idempotency_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_check jsonb;
  v_row jsonb;
  v_id uuid;
  v_depot_id uuid;
  v_user_id uuid;
  v_org_id uuid;
  v_key text;
  v_result jsonb;
  v_fingerprint text;
  v_role_key text;
  v_existing public.supply_chain_master_import_runs%rowtype;
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null or length(p_idempotency_key)<12 or length(p_idempotency_key)>128 then
    raise exception 'A 12-128 character idempotency key is required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||p_concern_id::text||':'||p_idempotency_key,0));
  v_fingerprint:=md5(p_payload::text);
  select * into v_existing from public.supply_chain_master_import_runs r
   where r.company_id=p_company_id and r.concern_id=p_concern_id and r.idempotency_key=p_idempotency_key;
  if found then
    if v_existing.payload_fingerprint<>v_fingerprint or v_existing.actor_user_id<>v_actor then
      raise exception 'Idempotency key has already been used with a different payload or actor';
    end if;
    return v_existing.result;
  end if;

  v_check:=public.supply_chain_master_import_preflight(p_company_id,p_concern_id,p_payload);
  if not coalesce((v_check->>'valid')::boolean,false) then
    raise exception 'Master-data import preflight failed: %',v_check->'errors';
  end if;

  for v_row in select value from jsonb_array_elements(p_payload->'depots') loop
    insert into public.supply_chain_locations(location_type,location_code,location_name,company_id,concern_id,is_active,metadata)
    values('depot',btrim(v_row->>'code'),btrim(v_row->>'name'),p_company_id,p_concern_id,coalesce((v_row->>'active')::boolean,true),
      jsonb_build_object('address',coalesce(v_row->>'address',''),'import_source','phase33'))
    returning id into v_id;
  end loop;
  for v_row in select value from jsonb_array_elements(p_payload->'factories') loop
    insert into public.supply_chain_locations(location_type,location_code,location_name,company_id,concern_id,is_active,metadata)
    values('factory',btrim(v_row->>'code'),btrim(v_row->>'name'),p_company_id,p_concern_id,coalesce((v_row->>'active')::boolean,true),
      jsonb_build_object('address',coalesce(v_row->>'address',''),'import_source','phase33'))
    returning id into v_id;
  end loop;
  for v_row in select value from jsonb_array_elements(p_payload->'distributors') loop
    select id into v_depot_id from public.supply_chain_locations
    where company_id=p_company_id and concern_id=p_concern_id and location_type='depot' and lower(location_code)=lower(v_row->>'depot_code') and is_active;
    if v_depot_id is null then raise exception 'Assigned Depot must be active for Distributor %',v_row->>'code'; end if;
    select id into v_org_id from public.org_units
    where is_active and unit_type='db_point_area' and lower(name)=lower(v_row->>'db_point_area')
    order by id limit 1;
    insert into public.supply_chain_locations(location_type,location_code,location_name,org_unit_id,parent_location_id,company_id,concern_id,is_active,metadata)
    values('distributor',btrim(v_row->>'code'),btrim(v_row->>'name'),v_org_id,v_depot_id,p_company_id,p_concern_id,
      coalesce((v_row->>'active')::boolean,true),
      jsonb_build_object('db_id',v_row->>'db_id','address',v_row->>'address','mobile_number',v_row->>'mobile_number','login_id',v_row->>'login_id','import_source','phase33'))
    returning id into v_id;
  end loop;
  for v_row in select value from jsonb_array_elements(p_payload->'assignments') loop
    select user_id into v_user_id from public.user_profiles where is_active and lower(employee_code)=lower(v_row->>'employee_id') limit 1;
    v_role_key:=lower(v_row->>'role');
    v_org_id:=null;
    v_id:=null;
    if v_role_key in ('primary','asm','rsm') then
      select id into v_org_id from public.org_units where is_active and lower(code)=lower(v_row->>'org_unit_code') and lower(unit_type)=lower(v_row->>'org_unit_type') limit 1;
    elsif v_role_key='distributor' then
      select id into v_id from public.supply_chain_locations where company_id=p_company_id and concern_id=p_concern_id and location_type='distributor' and lower(location_code)=lower(v_row->>'location_code');
    elsif v_role_key='depot' then
      select id into v_id from public.supply_chain_locations where company_id=p_company_id and concern_id=p_concern_id and location_type='depot' and lower(location_code)=lower(v_row->>'location_code');
    elsif v_role_key='factory' then
      select id into v_id from public.supply_chain_locations where company_id=p_company_id and concern_id=p_concern_id and location_type='factory' and lower(location_code)=lower(v_row->>'location_code');
    end if;
    if not exists(select 1 from public.user_concern_memberships m where m.user_id=v_user_id and m.company_id=p_company_id and m.concern_id=p_concern_id and m.is_active) then
      raise exception 'Employee % has no active membership in selected Concern',v_row->>'employee_id';
    end if;
    insert into public.supply_chain_role_assignments(user_id,role_key,org_unit_id,location_id,is_primary,is_active,company_id,concern_id)
    values(v_user_id,v_role_key,v_org_id,v_id,coalesce((v_row->>'primary')::boolean,true),coalesce((v_row->>'active')::boolean,true),p_company_id,p_concern_id);
  end loop;

  v_result:=jsonb_build_object('success',true,'company_id',p_company_id,'concern_id',p_concern_id,
    'created',jsonb_build_object('depots',jsonb_array_length(p_payload->'depots'),'factories',jsonb_array_length(p_payload->'factories'),
    'distributors',jsonb_array_length(p_payload->'distributors'),'assignments',jsonb_array_length(p_payload->'assignments')));
  insert into public.supply_chain_master_import_runs(company_id,concern_id,actor_user_id,idempotency_key,payload_fingerprint,result)
  values(p_company_id,p_concern_id,v_actor,p_idempotency_key,v_fingerprint,v_result);
  return v_result;
end;
$$;

revoke all on function public.supply_chain_master_import_preflight(uuid,uuid,jsonb) from public,anon;
revoke all on function public.supply_chain_master_import_commit(uuid,uuid,jsonb,text) from public,anon;
grant execute on function public.supply_chain_master_import_preflight(uuid,uuid,jsonb) to authenticated,service_role;
grant execute on function public.supply_chain_master_import_commit(uuid,uuid,jsonb,text) to authenticated,service_role;

commit;
