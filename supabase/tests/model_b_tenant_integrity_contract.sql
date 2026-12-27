-- DISPOSABLE DATABASE CONTRACT TEST ONLY — NOT A PRODUCTION MIGRATION.
-- Run only in a newly-created throwaway PostgreSQL database with permission to create schema.
-- This script creates and drops its own isolated schema inside one transaction.
-- It does not reference or mutate public application tables.
begin;

create schema model_b_test;

create table model_b_test.companies (
  id uuid primary key
);
create table model_b_test.concerns (
  id uuid primary key,
  company_id uuid not null references model_b_test.companies(id),
  unique (id, company_id)
);
create table model_b_test.org_units (
  id uuid primary key,
  parent_id uuid,
  unit_type text not null check (unit_type in ('zone','division','region','asm_area','db_point','so')),
  company_id uuid not null,
  concern_id uuid not null,
  unique (id, company_id, concern_id),
  foreign key (concern_id, company_id)
    references model_b_test.concerns(id, company_id),
  foreign key (parent_id, company_id, concern_id)
    references model_b_test.org_units(id, company_id, concern_id),
  check (
    (unit_type = 'zone' and parent_id is null)
    or (unit_type <> 'zone' and parent_id is not null)
  )
);
create table model_b_test.memberships (
  user_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  is_active boolean not null default true,
  primary key (user_id, concern_id),
  foreign key (concern_id, company_id)
    references model_b_test.concerns(id, company_id)
);
create table model_b_test.operational_scopes (
  user_id uuid not null,
  org_unit_id uuid not null,
  company_id uuid not null,
  concern_id uuid not null,
  foreign key (org_unit_id, company_id, concern_id)
    references model_b_test.org_units(id, company_id, concern_id)
);

-- Mirror the repository's approved hierarchy: Zone → Division → Region → ASM Area → DB Point → SO.
create function model_b_test.validate_org_parent()
returns trigger language plpgsql as $function$
declare
  parent_type text;
begin
  if new.parent_id is null then
    if new.unit_type <> 'zone' then
      raise exception 'Only Zone may be a root unit';
    end if;
    return new;
  end if;

  select unit_type into parent_type
  from model_b_test.org_units where id = new.parent_id;

  if parent_type is null then
    raise exception 'Parent organization unit not found';
  end if;

  if (new.unit_type = 'division' and parent_type <> 'zone')
     or (new.unit_type = 'region' and parent_type <> 'division')
     or (new.unit_type = 'asm_area' and parent_type <> 'region')
     or (new.unit_type = 'db_point' and parent_type <> 'asm_area')
     or (new.unit_type = 'so' and parent_type <> 'db_point') then
    raise exception 'Invalid parent type for %', new.unit_type;
  end if;

  if new.id is not null then
    if new.parent_id = new.id then
      raise exception 'A unit cannot parent itself';
    end if;
    if exists (
      with recursive descendants(id) as (
        select new.id
        union all
        select child.id
        from model_b_test.org_units child
        join descendants d on child.parent_id = d.id
        where child.id <> new.id
      )
      select 1 from descendants where id = new.parent_id
    ) then
      raise exception 'Organization hierarchy cannot contain cycles';
    end if;
  end if;
  return new;
end $function$;

create trigger org_parent_guard
before insert or update of parent_id, unit_type
on model_b_test.org_units
for each row execute function model_b_test.validate_org_parent();

create function model_b_test.assert_scope_membership()
returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from model_b_test.memberships m
    where m.user_id = new.user_id
      and m.company_id = new.company_id
      and m.concern_id = new.concern_id
      and m.is_active
  ) then
    raise exception 'active exact-tenant membership required';
  end if;
  return new;
end $$;

create trigger scope_membership_guard
before insert or update on model_b_test.operational_scopes
for each row execute function model_b_test.assert_scope_membership();

do $$
declare
  c_a uuid := gen_random_uuid();
  c_b uuid := gen_random_uuid();
  n_a uuid := gen_random_uuid();
  n_b uuid := gen_random_uuid();
  z_a uuid := gen_random_uuid();
  d_a uuid := gen_random_uuid();
  r_a uuid := gen_random_uuid();
  a_a uuid := gen_random_uuid();
  db_a uuid := gen_random_uuid();
  so_a uuid := gen_random_uuid();
  user_a uuid := gen_random_uuid();
  user_b uuid := gen_random_uuid();
  failed boolean;
begin
  insert into model_b_test.companies values (c_a), (c_b);
  insert into model_b_test.concerns values (n_a,c_a), (n_b,c_b);

  -- B01: Valid root and same-tenant child chain are accepted.
  insert into model_b_test.org_units values (z_a,null,'zone',c_a,n_a);
  insert into model_b_test.org_units values (d_a,z_a,'division',c_a,n_a);
  insert into model_b_test.org_units values (r_a,d_a,'region',c_a,n_a);
  insert into model_b_test.org_units values (a_a,r_a,'asm_area',c_a,n_a);
  insert into model_b_test.org_units values (db_a,a_a,'db_point',c_a,n_a);
  insert into model_b_test.org_units values (so_a,db_a,'so',c_a,n_a);

  -- B02: A child cannot claim another tenant from its parent.
  failed := false;
  begin
    insert into model_b_test.org_units values
      (gen_random_uuid(),z_a,'division',c_b,n_b);
  exception when foreign_key_violation then failed := true;
  end;
  if not failed then raise exception 'B02 failed: cross-tenant parent accepted'; end if;

  -- B03: Concern cannot be paired with the wrong Company.
  failed := false;
  begin
    insert into model_b_test.org_units values
      (gen_random_uuid(),null,'zone',c_b,n_a);
  exception when foreign_key_violation then failed := true;
  end;
  if not failed then raise exception 'B03 failed: mismatched Concern/Company accepted'; end if;

  -- B04: Zone must be a root.
  failed := false;
  begin
    insert into model_b_test.org_units values
      (gen_random_uuid(),z_a,'zone',c_a,n_a);
  exception when check_violation then failed := true;
  end;
  if not failed then raise exception 'B04 failed: non-root Zone accepted'; end if;

  -- B05: Non-root unit must have a parent.
  failed := false;
  begin
    insert into model_b_test.org_units values
      (gen_random_uuid(),null,'division',c_a,n_a);
  exception when check_violation then failed := true;
  end;
  if not failed then raise exception 'B05 failed: parentless Division accepted'; end if;

  -- B06: Invalid parent unit type is rejected by the hierarchy trigger.
  failed := false;
  begin
    insert into model_b_test.org_units values
      (gen_random_uuid(),z_a,'region',c_a,n_a);
  exception when raise_exception then failed := true;
  end;
  if not failed then raise exception 'B06 failed: Region under Zone accepted'; end if;

  -- B07: A unit cannot parent itself.
  failed := false;
  begin
    -- Zone has no allowed parent type, so the trigger reaches its explicit self-parent guard.
    update model_b_test.org_units set parent_id=z_a where id=z_a;
  exception when raise_exception then failed := true;
  end;
  if not failed then raise exception 'B07 failed: self-parent accepted'; end if;

  -- B08: Reparenting a root beneath one of its descendants is rejected as a cycle.
  failed := false;
  begin
    update model_b_test.org_units set parent_id=r_a where id=z_a;
  exception when raise_exception then failed := true;
  end;
  if not failed then raise exception 'B08 failed: hierarchy cycle accepted'; end if;

  -- B09: Exact active membership permits a matching operational scope.
  insert into model_b_test.memberships values (user_a,c_a,n_a,true);
  insert into model_b_test.operational_scopes values (user_a,r_a,c_a,n_a);

  -- B10: Membership in a different Concern cannot authorize the scope.
  insert into model_b_test.memberships values (user_b,c_b,n_b,true);
  failed := false;
  begin
    insert into model_b_test.operational_scopes values (user_b,r_a,c_a,n_a);
  exception when raise_exception then failed := true;
  end;
  if not failed then raise exception 'B10 failed: mismatched membership accepted'; end if;

  -- B11: Inactive exact membership cannot authorize a new scope.
  update model_b_test.memberships set is_active=false
  where user_id=user_a and concern_id=n_a;
  failed := false;
  begin
    insert into model_b_test.operational_scopes values (user_a,r_a,c_a,n_a);
  exception when raise_exception then failed := true;
  end;
  if not failed then raise exception 'B11 failed: inactive membership accepted'; end if;
end $$;

-- Rollback assertion: this entire isolated test fixture must leave no schema behind.
rollback;
