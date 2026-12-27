-- Model B org-unit tenant mapping contract fixture.
-- DISPOSABLE ONLY: creates TEMP tables, performs assertions, and rolls back.
-- This does not inspect or modify Production org_units or write a tenant mapping.
begin;

create temp table fixture_org_units (
  id text primary key,
  parent_id text,
  unit_type text not null
) on commit drop;

create temp table fixture_tenant_pairs (
  company_id text primary key,
  concern_id text not null,
  company_active boolean not null,
  concern_active boolean not null
) on commit drop;

-- Deliberately no primary key: duplicate mapping rows must be detectable.
create temp table fixture_org_unit_tenant_map (
  org_unit_id text not null,
  company_id text not null,
  concern_id text not null
) on commit drop;

insert into fixture_org_units values
 ('z1', null, 'zone'),
 ('d1', 'z1', 'division'),
 ('r1', 'd1', 'region'),
 ('a1', 'r1', 'asm_area'),
 ('b1', 'a1', 'db_point'),
 ('s1', 'b1', 'so');

insert into fixture_tenant_pairs values ('co1', 'cn1', true, true);

-- Happy-path complete, same-tenant parent chain.
insert into fixture_org_unit_tenant_map values
 ('z1','co1','cn1'),('d1','co1','cn1'),('r1','co1','cn1'),
 ('a1','co1','cn1'),('b1','co1','cn1'),('s1','co1','cn1');

do $$
declare
  org_count integer;
  map_count integer;
  bad_count integer;
begin
  select count(*) into org_count from fixture_org_units;
  select count(*) into map_count from fixture_org_unit_tenant_map;
  if org_count <> map_count then raise exception 'FAIL: complete mapping coverage'; end if;

  select count(*) into bad_count
  from fixture_org_unit_tenant_map m
  left join fixture_tenant_pairs t
    on t.company_id=m.company_id and t.concern_id=m.concern_id
  where t.company_id is null or not t.company_active or not t.concern_active;
  if bad_count <> 0 then raise exception 'FAIL: active exact tenant pair'; end if;

  select count(*) into bad_count
  from fixture_org_units child
  join fixture_org_units parent on parent.id=child.parent_id
  join fixture_org_unit_tenant_map cm on cm.org_unit_id=child.id
  join fixture_org_unit_tenant_map pm on pm.org_unit_id=parent.id
  where cm.company_id<>pm.company_id or cm.concern_id<>pm.concern_id;
  if bad_count <> 0 then raise exception 'FAIL: parent-child tenant consistency'; end if;
end $$;

-- Missing mapping must be detected (never auto-filled).
delete from fixture_org_unit_tenant_map where org_unit_id='s1';
do $$
begin
  if (select count(*) from fixture_org_units) =
     (select count(*) from fixture_org_unit_tenant_map)
  then raise exception 'FAIL: missing mapping was not detected'; end if;
end $$;

-- Cross-tenant parent/child assignment must be detected.
insert into fixture_org_unit_tenant_map values ('s1','co1','cn1');
insert into fixture_tenant_pairs values ('co2','cn2',true,true);
update fixture_org_unit_tenant_map
set company_id='co2', concern_id='cn2'
where org_unit_id='s1';
do $$
begin
  if not exists (
    select 1
    from fixture_org_units child
    join fixture_org_units parent on parent.id=child.parent_id
    join fixture_org_unit_tenant_map cm on cm.org_unit_id=child.id
    join fixture_org_unit_tenant_map pm on pm.org_unit_id=parent.id
    where cm.company_id<>pm.company_id or cm.concern_id<>pm.concern_id
  ) then raise exception 'FAIL: cross-tenant child was not detected'; end if;
end $$;

-- Duplicate mappings must be detected.
insert into fixture_org_unit_tenant_map values ('s1','co1','cn1');
do $$
begin
  if not exists (
    select 1 from fixture_org_unit_tenant_map
    group by org_unit_id having count(*)>1
  ) then raise exception 'FAIL: duplicate mapping was not detected'; end if;
end $$;

rollback;
