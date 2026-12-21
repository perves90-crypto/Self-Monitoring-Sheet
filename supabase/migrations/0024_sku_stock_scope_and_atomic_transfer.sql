-- SKU & Stock hardening: SO hierarchy provisioning, DB-scoped import history,
-- and atomic two-sided stock transfers. Apply only after explicit database approval.

-- Provision a child SO org unit from Central Team Directory so SO scope assignments
-- can be resolved against their distributor DB Point.
create or replace function public.provision_team_directory_so_unit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  db_unit_id uuid;
  employee_code text := upper(btrim(coalesce(new.employee_id, '')));
begin
  if employee_code = '' or nullif(btrim(new.db_point), '') is null then
    return new;
  end if;

  select db.id into db_unit_id
  from public.org_units db
  join public.org_units area on area.id = db.parent_id and area.unit_type = 'asm_area'
  join public.org_units region on region.id = area.parent_id and region.unit_type = 'region'
  join public.org_units division on division.id = region.parent_id and division.unit_type = 'division'
  join public.org_units zone on zone.id = division.parent_id and zone.unit_type = 'zone'
  where db.unit_type = 'db_point' and db.is_active
    and upper(btrim(db.name)) = upper(btrim(new.db_point))
    and upper(btrim(area.name)) = upper(btrim(coalesce(new.area, '')))
    and upper(btrim(region.name)) = upper(btrim(coalesce(new.region, '')))
    and upper(btrim(division.name)) = upper(btrim(coalesce(new.division, '')))
    and upper(btrim(zone.name)) = upper(btrim(coalesce(new.zone, '')))
  order by db.code
  limit 1;

  if db_unit_id is not null then
    insert into public.org_units(unit_type, code, name, parent_id, is_active)
    values ('so', employee_code, employee_code, db_unit_id, true)
    on conflict (unit_type, code) do update
      set parent_id = excluded.parent_id, name = excluded.name,
          is_active = true, updated_at = now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_provision_team_directory_so_unit on public.team_directory;
create trigger trg_provision_team_directory_so_unit
after insert or update of employee_id, zone, division, region, area, db_point
on public.team_directory
for each row execute function public.provision_team_directory_so_unit();

-- Backfill child SO organization units for existing Central Team Directory rows.
update public.team_directory
set employee_id = employee_id
where nullif(btrim(employee_id), '') is not null
  and nullif(btrim(db_point), '') is not null;

-- Rebuild the read/write policy so Import History is never globally readable.
drop policy if exists "employees read central sku stock documents" on public.sku_stock_documents;
create policy "employees read central sku stock documents"
on public.sku_stock_documents for select to authenticated
using (
  (scope_db_code = '' and document_type in ('sku_master','sku_fields'))
  or (scope_db_code <> '' and public.sku_stock_can_access_db_code(scope_db_code))
);

drop policy if exists "authorized employees create central sku stock documents" on public.sku_stock_documents;
create policy "authorized employees create central sku stock documents"
on public.sku_stock_documents for insert to authenticated
with check (
  public.sku_stock_can_edit()
  and (
    (scope_db_code = '' and document_type in ('sku_master','sku_fields'))
    or (scope_db_code <> '' and public.sku_stock_can_access_db_code(scope_db_code))
  )
  and updated_by = auth.uid()
);

drop policy if exists "authorized employees update central sku stock documents" on public.sku_stock_documents;
create policy "authorized employees update central sku stock documents"
on public.sku_stock_documents for update to authenticated
using (
  public.sku_stock_can_edit()
  and (
    (scope_db_code = '' and document_type in ('sku_master','sku_fields'))
    or (scope_db_code <> '' and public.sku_stock_can_access_db_code(scope_db_code))
  )
)
with check (
  public.sku_stock_can_edit()
  and (
    (scope_db_code = '' and document_type in ('sku_master','sku_fields'))
    or (scope_db_code <> '' and public.sku_stock_can_access_db_code(scope_db_code))
  )
  and updated_by = auth.uid()
);

drop policy if exists "authorized employees delete central sku stock documents" on public.sku_stock_documents;
create policy "authorized employees delete central sku stock documents"
on public.sku_stock_documents for delete to authenticated
using (
  public.sku_stock_can_edit()
  and (
    (scope_db_code = '' and document_type in ('sku_master','sku_fields'))
    or (scope_db_code <> '' and public.sku_stock_can_access_db_code(scope_db_code))
  )
);

-- One RPC writes both transfer sides in one PostgreSQL transaction.
create or replace function public.sku_stock_save_transfer(p_transfer jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  transfer_id text := nullif(btrim(coalesce(p_transfer->>'id', '')), '');
  from_code text := upper(btrim(coalesce(p_transfer->>'fromDb', '')));
  to_code text := upper(btrim(coalesce(p_transfer->>'toDb', '')));
  actor uuid := auth.uid();
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if transfer_id is null or from_code = '' or to_code = '' or from_code = to_code then
    raise exception 'A valid transfer ID, source DB and destination DB are required';
  end if;
  if not public.sku_stock_can_edit() then
    raise exception 'SKU & Stock edit permission required';
  end if;
  if not public.sku_stock_can_access_db_code(from_code)
     or not public.sku_stock_can_access_db_code(to_code) then
    raise exception 'You must have access to both DB Points to complete this transfer';
  end if;

  insert into public.sku_stock_documents
    (document_type, document_key, scope_db_code, payload, updated_by, updated_at)
  values
    ('transfer_history', transfer_id || ':' || from_code, from_code, jsonb_build_array(p_transfer), actor, now()),
    ('transfer_history', transfer_id || ':' || to_code, to_code, jsonb_build_array(p_transfer), actor, now())
  on conflict (document_type, document_key, scope_db_code)
  do update set payload = excluded.payload, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.sku_stock_save_transfer(jsonb) from public, anon;
grant execute on function public.sku_stock_save_transfer(jsonb) to authenticated;

comment on function public.sku_stock_save_transfer(jsonb) is
  'Atomically stores a stock transfer in both source and destination DB scopes after validating access to both.';
