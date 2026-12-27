-- MODEL B STAGE B1 MIGRATION CONTRACT TEST — DISPOSABLE DATABASE ONLY.
-- Mirrors the proposed Stage B1 DDL against an isolated fixture schema.
-- Does NOT execute against public application tables or validate the real migration.
-- Run only in a throwaway PostgreSQL database. Entire script rolls back.

begin;
create schema model_b_b1_fixture;

create table model_b_b1_fixture.companies (
  id uuid primary key
);
create table model_b_b1_fixture.concerns (
  id uuid primary key,
  company_id uuid not null references model_b_b1_fixture.companies(id),
  unique (id, company_id)
);
create table model_b_b1_fixture.org_units (
  id uuid primary key,
  parent_id uuid,
  unit_type text not null,
  code text not null,
  name text not null
);

-- Seed legacy rows before applying the proposed additive DDL.
-- These rows intentionally have no Company/Concern mapping.
insert into model_b_b1_fixture.org_units
  (id,parent_id,unit_type,code,name)
values
  ('10000000-0000-4000-8000-000000000001',null,'zone','Z-OLD','Legacy Zone'),
  ('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','division','D-OLD','Legacy Division');

-- Snapshot legacy business columns for before/after comparison.
create temporary table legacy_snapshot on commit drop as
select id,parent_id,unit_type,code,name
from model_b_b1_fixture.org_units
order by id;

-- Stage B1 DDL, schema-qualified to keep all objects isolated.
alter table model_b_b1_fixture.org_units
  add column company_id uuid,
  add column concern_id uuid;

create unique index org_units_id_company_concern_uq
  on model_b_b1_fixture.org_units (id, company_id, concern_id);
create index org_units_company_concern_parent_idx
  on model_b_b1_fixture.org_units (company_id, concern_id, parent_id);

alter table model_b_b1_fixture.org_units
  add constraint org_units_concern_company_fk
  foreign key (concern_id, company_id)
  references model_b_b1_fixture.concerns (id, company_id)
  on update restrict on delete restrict not valid;

alter table model_b_b1_fixture.org_units
  add constraint org_units_parent_same_tenant_fk
  foreign key (parent_id, company_id, concern_id)
  references model_b_b1_fixture.org_units (id, company_id, concern_id)
  on update restrict on delete restrict not valid;

do $$
declare
  co_a uuid := gen_random_uuid();
  co_b uuid := gen_random_uuid();
  cn_a uuid := gen_random_uuid();
  cn_b uuid := gen_random_uuid();
  zone_a uuid := gen_random_uuid();
  division_a uuid := gen_random_uuid();
  failed boolean;
  before_count bigint;
  after_count bigint;
  invalid_count integer;
begin
  -- B1-01: Legacy rows survive with NULL tenant columns.
  select count(*) into before_count from legacy_snapshot;
  select count(*) into after_count from model_b_b1_fixture.org_units;
  if before_count <> after_count then
    raise exception 'B1-01 failed: legacy row count changed';
  end if;
  if exists (
    select 1 from model_b_b1_fixture.org_units
    where company_id is not null or concern_id is not null
  ) then
    raise exception 'B1-01 failed: tenant values were invented for legacy rows';
  end if;
  if exists (
    (select id,parent_id,unit_type,code,name from legacy_snapshot)
    except
    (select id,parent_id,unit_type,code,name from model_b_b1_fixture.org_units)
  ) then
    raise exception 'B1-01 failed: legacy business columns changed';
  end if;

  -- B1-02: Both new FKs exist and remain NOT VALID during legacy transition.
  select count(*) into invalid_count
  from pg_constraint
  where conrelid='model_b_b1_fixture.org_units'::regclass
    and conname in ('org_units_concern_company_fk','org_units_parent_same_tenant_fk')
    and contype='f' and not convalidated;
  if invalid_count <> 2 then
    raise exception 'B1-02 failed: expected two NOT VALID foreign keys; found %', invalid_count;
  end if;

  insert into model_b_b1_fixture.companies values (co_a),(co_b);
  insert into model_b_b1_fixture.concerns values (cn_a,co_a),(cn_b,co_b);

  -- B1-03: New fully mapped same-tenant root/child rows are accepted.
  insert into model_b_b1_fixture.org_units
    (id,parent_id,unit_type,code,name,company_id,concern_id)
  values
    (zone_a,null,'zone','Z-A','Zone A',co_a,cn_a),
    (division_a,zone_a,'division','D-A','Division A',co_a,cn_a);

  -- B1-04: New row cannot pair a Concern with the wrong Company.
  failed := false;
  begin
    insert into model_b_b1_fixture.org_units
      (id,parent_id,unit_type,code,name,company_id,concern_id)
    values
      (gen_random_uuid(),null,'zone','Z-BAD','Bad tenant pair',co_b,cn_a);
  exception when foreign_key_violation then failed := true;
  end;
  if not failed then raise exception 'B1-04 failed: mismatched Concern/Company accepted'; end if;

  -- B1-05: New child cannot reference a parent from another tenant.
  failed := false;
  begin
    insert into model_b_b1_fixture.org_units
      (id,parent_id,unit_type,code,name,company_id,concern_id)
    values
      (gen_random_uuid(),zone_a,'division','D-BAD','Cross tenant child',co_b,cn_b);
  exception when foreign_key_violation then failed := true;
  end;
  if not failed then raise exception 'B1-05 failed: cross-tenant parent accepted'; end if;

  -- B1-06: Indexes are present and valid.
  if not exists (
    select 1 from pg_index i
    join pg_class c on c.oid=i.indexrelid
    where c.relnamespace='model_b_b1_fixture'::regnamespace
      and c.relname='org_units_id_company_concern_uq'
      and i.indisvalid and i.indisunique
  ) then raise exception 'B1-06 failed: composite unique index missing/invalid'; end if;

  if not exists (
    select 1 from pg_index i
    join pg_class c on c.oid=i.indexrelid
    where c.relnamespace='model_b_b1_fixture'::regnamespace
      and c.relname='org_units_company_concern_parent_idx'
      and i.indisvalid
  ) then raise exception 'B1-06 failed: tenant parent index missing/invalid'; end if;
end $$;

-- B1-07: rollback leaves no fixture schema or test objects.
rollback;
