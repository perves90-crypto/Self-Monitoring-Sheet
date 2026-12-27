-- MODEL B DISTRIBUTOR / LOCATION / DEPOT TENANT CONTRACT TEST
-- Disposable PostgreSQL fixture only. This is a design contract, NOT an application
-- migration and NOT proof of the current live schema. Entire test rolls back.
begin;
create schema model_b_dist_fixture;

create table model_b_dist_fixture.companies(id uuid primary key);
create table model_b_dist_fixture.concerns(
  id uuid primary key,
  company_id uuid not null references model_b_dist_fixture.companies(id),
  is_active boolean not null default true,
  unique(id,company_id)
);
create table model_b_dist_fixture.org_units(
  id uuid primary key,
  parent_id uuid,
  unit_type text not null check(unit_type in ('zone','division','region','asm_area','db_point','so')),
  company_id uuid not null,
  concern_id uuid not null,
  is_active boolean not null default true,
  unique(id,company_id,concern_id),
  foreign key(concern_id,company_id)
    references model_b_dist_fixture.concerns(id,company_id),
  foreign key(parent_id,company_id,concern_id)
    references model_b_dist_fixture.org_units(id,company_id,concern_id)
);
create table model_b_dist_fixture.locations(
  id uuid primary key,
  location_type text not null check(location_type in ('distributor','depot')),
  company_id uuid not null,
  concern_id uuid not null,
  org_unit_id uuid,
  is_active boolean not null default true,
  unique(id,company_id,concern_id),
  foreign key(concern_id,company_id)
    references model_b_dist_fixture.concerns(id,company_id),
  foreign key(org_unit_id,company_id,concern_id)
    references model_b_dist_fixture.org_units(id,company_id,concern_id)
);
create table model_b_dist_fixture.distributors(
  id uuid primary key,
  location_id uuid not null unique,
  company_id uuid not null,
  concern_id uuid not null,
  division_id uuid not null,
  region_id uuid not null,
  area_id uuid not null,
  db_point_id uuid not null,
  canonical_db_point_id uuid not null,
  assigned_depot_location_id uuid not null,
  foreign key(concern_id,company_id)
    references model_b_dist_fixture.concerns(id,company_id),
  foreign key(location_id,company_id,concern_id)
    references model_b_dist_fixture.locations(id,company_id,concern_id),
  foreign key(division_id,company_id,concern_id)
    references model_b_dist_fixture.org_units(id,company_id,concern_id),
  foreign key(region_id,company_id,concern_id)
    references model_b_dist_fixture.org_units(id,company_id,concern_id),
  foreign key(area_id,company_id,concern_id)
    references model_b_dist_fixture.org_units(id,company_id,concern_id),
  foreign key(db_point_id,company_id,concern_id)
    references model_b_dist_fixture.org_units(id,company_id,concern_id),
  foreign key(canonical_db_point_id,company_id,concern_id)
    references model_b_dist_fixture.org_units(id,company_id,concern_id),
  foreign key(assigned_depot_location_id,company_id,concern_id)
    references model_b_dist_fixture.locations(id,company_id,concern_id)
);

create function model_b_dist_fixture.validate_distributor_chain()
returns trigger language plpgsql as $fn$
declare
  v_region uuid; v_area uuid; v_db uuid;
  v_loc_type text; v_loc_db uuid;
  v_depot_type text; v_depot_active boolean;
begin
  select parent_id into v_region from model_b_dist_fixture.org_units
    where id=new.division_id and unit_type='division' and is_active;
  if v_region is distinct from new.region_id then
    raise exception 'Division must have selected active Region as parent';
  end if;
  select parent_id into v_area from model_b_dist_fixture.org_units
    where id=new.region_id and unit_type='region' and is_active;
  if v_area is distinct from new.area_id then
    raise exception 'Region must have selected active Area as parent';
  end if;
  select parent_id into v_db from model_b_dist_fixture.org_units
    where id=new.area_id and unit_type='asm_area' and is_active;
  if v_db is distinct from new.db_point_id then
    raise exception 'Area must have selected active DB Point as child';
  end if;
  if not exists(select 1 from model_b_dist_fixture.org_units
    where id=new.db_point_id and unit_type='db_point' and is_active) then
    raise exception 'Selected DB Point must be active';
  end if;
  if new.canonical_db_point_id is distinct from new.db_point_id then
    raise exception 'Canonical Location must resolve to the exact selected DB Point';
  end if;
  select location_type,org_unit_id into v_loc_type,v_loc_db
    from model_b_dist_fixture.locations
    where id=new.location_id and company_id=new.company_id
      and concern_id=new.concern_id and is_active;
  if v_loc_type is distinct from 'distributor' or v_loc_db is distinct from new.db_point_id then
    raise exception 'Distributor Location must be active and linked to exact DB Point';
  end if;
  select location_type,is_active into v_depot_type,v_depot_active
    from model_b_dist_fixture.locations
    where id=new.assigned_depot_location_id and company_id=new.company_id
      and concern_id=new.concern_id;
  if v_depot_type is distinct from 'depot' or v_depot_active is distinct from true then
    raise exception 'Assigned Depot must be active and in exact tenant';
  end if;
  return new;
end $fn$;
create trigger distributor_chain_guard
before insert or update on model_b_dist_fixture.distributors
for each row execute function model_b_dist_fixture.validate_distributor_chain();

do $$
declare
  c1 uuid:=gen_random_uuid(); c2 uuid:=gen_random_uuid();
  n1 uuid:=gen_random_uuid(); n2 uuid:=gen_random_uuid();
  z uuid:=gen_random_uuid(); dv uuid:=gen_random_uuid();
  rg uuid:=gen_random_uuid(); ar uuid:=gen_random_uuid(); dbp uuid:=gen_random_uuid();
  loc uuid:=gen_random_uuid(); depot uuid:=gen_random_uuid();
  bad_depot uuid:=gen_random_uuid(); other_db uuid:=gen_random_uuid();
  failed boolean;
begin
  insert into model_b_dist_fixture.companies values(c1),(c2);
  insert into model_b_dist_fixture.concerns(id,company_id) values(n1,c1),(n2,c2);
  insert into model_b_dist_fixture.org_units values
    (z,null,'zone',c1,n1,true),
    (dv,z,'division',c1,n1,true),
    (rg,dv,'region',c1,n1,true),
    (ar,rg,'asm_area',c1,n1,true),
    (dbp,ar,'db_point',c1,n1,true),
    (other_db,null,'zone',c2,n2,true);
  insert into model_b_dist_fixture.locations values
    (loc,'distributor',c1,n1,dbp,true),
    (depot,'depot',c1,n1,null,true),
    (bad_depot,'depot',c2,n2,null,true);

  -- D01: exact same-tenant chain, canonical DB Point and active Depot accepted.
  insert into model_b_dist_fixture.distributors values
    (gen_random_uuid(),loc,c1,n1,dv,rg,ar,dbp,dbp,depot);

  -- D02: cross-tenant Depot is rejected by composite FK.
  failed:=false;
  begin
    insert into model_b_dist_fixture.distributors values
      (gen_random_uuid(),loc,c1,n1,dv,rg,ar,dbp,dbp,bad_depot);
  exception when foreign_key_violation then failed:=true;
  end;
  if not failed then raise exception 'D02 failed: cross-tenant Depot accepted'; end if;

  -- D03: wrong canonical DB Point is rejected.
  failed:=false;
  begin
    insert into model_b_dist_fixture.distributors values
      (gen_random_uuid(),loc,c1,n1,dv,rg,ar,dbp,other_db,depot);
  exception when foreign_key_violation then failed:=true;
  end;
  if not failed then raise exception 'D03 failed: cross-tenant canonical DB Point accepted'; end if;

  -- D04: structurally wrong but same-tenant hierarchy is rejected by trigger.
  failed:=false;
  begin
    insert into model_b_dist_fixture.distributors values
      (gen_random_uuid(),loc,c1,n1,dv,dbp,ar,dbp,dbp,depot);
  exception when raise_exception then failed:=true;
  end;
  if not failed then raise exception 'D04 failed: invalid Division/Region/Area chain accepted'; end if;

  -- D05: inactive assigned Depot is rejected.
  update model_b_dist_fixture.locations set is_active=false where id=depot;
  failed:=false;
  begin
    insert into model_b_dist_fixture.distributors values
      (gen_random_uuid(),loc,c1,n1,dv,rg,ar,dbp,dbp,depot);
  exception when raise_exception then failed:=true;
  end;
  if not failed then raise exception 'D05 failed: inactive Depot accepted'; end if;

  -- D06: Distributor Location must be the canonical active Location for the same DB Point.
  update model_b_dist_fixture.locations set is_active=true where id=depot;
  update model_b_dist_fixture.locations set org_unit_id=null where id=loc;
  failed:=false;
  begin
    insert into model_b_dist_fixture.distributors values
      (gen_random_uuid(),loc,c1,n1,dv,rg,ar,dbp,dbp,depot);
  exception when raise_exception then failed:=true;
  end;
  if not failed then raise exception 'D06 failed: mismatched canonical Location accepted'; end if;
end $$;

rollback;
