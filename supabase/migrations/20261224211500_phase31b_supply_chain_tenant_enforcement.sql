-- Phase 31B: establish explicit Supply Chain concern boundaries.
-- Fail closed: legacy Supply Chain rows must be mapped explicitly before this migration.
-- This migration is a reviewed candidate only; it must not be applied to production without approval.

begin;

do $$
declare
  v_count bigint;
begin
  select
    (select count(*) from public.supply_chain_locations) +
    (select count(*) from public.supply_chain_role_assignments) +
    (select count(*) from public.supply_chain_demands) +
    (select count(*) from public.supply_chain_demand_lines) +
    (select count(*) from public.supply_chain_demand_events) +
    (select count(*) from public.supply_chain_depot_inventory_batches) +
    (select count(*) from public.supply_chain_depot_inventory_ledger)
  into v_count;
  if v_count <> 0 then
    raise exception 'Phase 31B aborted: existing Supply Chain rows require an explicit company/concern mapping before tenant backfill (rows=%)', v_count;
  end if;
end
$$;

alter table public.supply_chain_locations
  add column company_id uuid not null,
  add column concern_id uuid not null;
alter table public.supply_chain_role_assignments
  add column company_id uuid not null,
  add column concern_id uuid not null;
alter table public.supply_chain_demands
  add column company_id uuid not null,
  add column concern_id uuid not null;

alter table public.supply_chain_locations
  add constraint supply_chain_locations_concern_company_fk
  foreign key (concern_id, company_id)
  references public.concerns(id, company_id);
create unique index supply_chain_locations_company_concern_id_uidx
  on public.supply_chain_locations(company_id, concern_id, id);

alter table public.supply_chain_role_assignments
  add constraint supply_chain_role_assignments_concern_company_fk
  foreign key (concern_id, company_id)
  references public.concerns(id, company_id),
  add constraint supply_chain_role_assignments_location_tenant_fk
  foreign key (company_id, concern_id, location_id)
  references public.supply_chain_locations(company_id, concern_id, id);

alter table public.supply_chain_demands
  add constraint supply_chain_demands_concern_company_fk
  foreign key (concern_id, company_id)
  references public.concerns(id, company_id),
  add constraint supply_chain_demands_distributor_tenant_fk
  foreign key (company_id, concern_id, distributor_location_id)
  references public.supply_chain_locations(company_id, concern_id, id),
  add constraint supply_chain_demands_depot_tenant_fk
  foreign key (company_id, concern_id, depot_location_id)
  references public.supply_chain_locations(company_id, concern_id, id);

drop index if exists public.supply_chain_role_one_primary_idx;
create unique index supply_chain_role_one_primary_per_concern_uidx
  on public.supply_chain_role_assignments(user_id, company_id, concern_id)
  where is_active and is_primary;
create index if not exists supply_chain_role_tenant_scope_idx
  on public.supply_chain_role_assignments(company_id, concern_id, role_key, is_active);

alter table public.supply_chain_role_assignments
  drop constraint if exists supply_chain_role_assignments_check;
alter table public.supply_chain_role_assignments
  add constraint supply_chain_role_assignments_check check (
    (role_key = 'distributor' and location_id is not null and org_unit_id is null)
    or (role_key in ('depot','factory') and location_id is not null and org_unit_id is null)
    or (role_key not in ('distributor','depot','factory') and location_id is null)
  );

create or replace function public.supply_chain_validate_role_location()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_type text;
begin
  if new.location_id is null then
    return new;
  end if;
  select l.location_type into v_type
  from public.supply_chain_locations l
  where l.id = new.location_id
    and l.company_id = new.company_id
    and l.concern_id = new.concern_id;
  if v_type is distinct from new.role_key then
    raise exception 'Supply Chain role/location type mismatch' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists supply_chain_validate_role_location on public.supply_chain_role_assignments;
create trigger supply_chain_validate_role_location
before insert or update of role_key, location_id, company_id, concern_id
on public.supply_chain_role_assignments
for each row execute function public.supply_chain_validate_role_location();

-- Trigger-only SECURITY DEFINER function: prevent direct client invocation.
revoke all on function public.supply_chain_validate_role_location() from public, anon, authenticated;

create or replace function public.supply_chain_has_active_concern_membership(
  p_user_id uuid, p_company_id uuid, p_concern_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_user_id is not null
    and p_company_id is not null
    and p_concern_id is not null
    and exists (
      select 1
      from public.companies c
      join public.concerns n on n.company_id = c.id
      join public.user_concern_memberships m
        on m.company_id = c.id and m.concern_id = n.id
      where c.id = p_company_id and c.is_active
        and n.id = p_concern_id and n.is_active
        and m.user_id = p_user_id and m.is_active
    );
$$;

create or replace function public.supply_chain_actor_role(
  p_company_id uuid, p_concern_id uuid
)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select a.role_key
  from public.supply_chain_role_assignments a
  where a.user_id = auth.uid()
    and a.company_id = p_company_id
    and a.concern_id = p_concern_id
    and a.is_active and a.is_primary
    and public.supply_chain_has_active_concern_membership(auth.uid(), p_company_id, p_concern_id)
  order by a.created_at desc
  limit 1;
$$;

create or replace function public.supply_chain_has_role(
  p_user_id uuid, p_role text, p_company_id uuid, p_concern_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.supply_chain_has_active_concern_membership(p_user_id,p_company_id,p_concern_id)
    and exists (
      select 1 from public.supply_chain_role_assignments a
      where a.user_id=p_user_id and a.role_key=p_role
        and a.company_id=p_company_id and a.concern_id=p_concern_id
        and a.is_active and a.is_primary
    );
$$;

create or replace function public.supply_chain_can_view_demand(p_demand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.supply_chain_demands d
    where d.id=p_demand_id
      and public.supply_chain_has_active_concern_membership(auth.uid(),d.company_id,d.concern_id)
      and (
        d.submitted_by=auth.uid()
        or d.assigned_user_id=auth.uid()
        or exists (
          select 1 from public.supply_chain_role_assignments a
          where a.user_id=auth.uid()
            and a.company_id=d.company_id and a.concern_id=d.concern_id
            and a.is_active and a.is_primary
            and a.role_key in ('asm','rsm','admin_department','order_management','finance','distribution_manager')
            and (
              a.org_unit_id is null
              or exists (
                select 1 from public.supply_chain_locations l
                where l.id=d.distributor_location_id
                  and l.company_id=d.company_id and l.concern_id=d.concern_id
                  and l.org_unit_id is not null
                  and public.org_unit_is_descendant(l.org_unit_id,a.org_unit_id)
              )
            )
        )
      )
  );
$$;

create or replace function public.supply_chain_can_view_depot_inventory(p_depot_location_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.supply_chain_locations l
    where l.id=p_depot_location_id
      and l.location_type='depot'
      and public.supply_chain_has_active_concern_membership(auth.uid(),l.company_id,l.concern_id)
      and exists (
        select 1 from public.supply_chain_role_assignments a
        where a.user_id=auth.uid()
          and a.company_id=l.company_id and a.concern_id=l.concern_id
          and a.is_active and a.is_primary
          and (
            (a.role_key='depot' and a.location_id=l.id)
            or a.role_key in ('admin_department','distribution_manager')
          )
      )
  );
$$;

create or replace function public.supply_chain_has_active_primary_assignment(
  p_user_id uuid, p_company_id uuid, p_concern_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_user_id is not null
    and public.supply_chain_has_active_concern_membership(p_user_id,p_company_id,p_concern_id)
    and exists (
      select 1 from public.supply_chain_role_assignments a
      where a.user_id=p_user_id
        and a.company_id=p_company_id
        and a.concern_id=p_concern_id
        and a.is_active and a.is_primary
    );
$$;

revoke all on function public.supply_chain_has_active_primary_assignment(uuid,uuid,uuid) from public, anon;
grant execute on function public.supply_chain_has_active_primary_assignment(uuid,uuid,uuid) to authenticated, service_role;

drop policy if exists "supply chain users read active locations" on public.supply_chain_locations;
create policy "supply chain users read active locations"
on public.supply_chain_locations for select to authenticated
using (
  is_active
  and public.supply_chain_has_active_primary_assignment(auth.uid(),company_id,concern_id)
);

-- Legacy mutation RPCs are intentionally disabled until Phase 31C replaces their
-- global-role authorization with explicit demand-tenant checks. Read-only UI remains.
revoke execute on function public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text)
  from public, anon, authenticated;
revoke execute on function public.supply_chain_demand_forward(uuid,uuid,text)
  from public, anon, authenticated;
revoke execute on function public.supply_chain_demand_rollback(uuid,uuid,text)
  from public, anon, authenticated;
revoke execute on function public.supply_chain_demand_edit(uuid,text,text,date,numeric,text,text,text,jsonb,text)
  from public, anon, authenticated;
revoke execute on function public.supply_chain_list_demand_recipients(uuid,text)
  from public, anon, authenticated;

revoke all on function public.supply_chain_has_active_concern_membership(uuid,uuid,uuid) from public, anon;
revoke all on function public.supply_chain_actor_role(uuid,uuid) from public, anon;
revoke all on function public.supply_chain_has_role(uuid,text,uuid,uuid) from public, anon;
grant execute on function public.supply_chain_has_active_concern_membership(uuid,uuid,uuid) to authenticated, service_role;
grant execute on function public.supply_chain_actor_role(uuid,uuid) to authenticated, service_role;
grant execute on function public.supply_chain_has_role(uuid,text,uuid,uuid) to authenticated, service_role;

commit;
