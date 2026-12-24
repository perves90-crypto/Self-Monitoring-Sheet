-- Phase 31D: secure frontend support for Supply Chain demand entry and private proof documents.
-- No existing demand records are rewritten. UI remains gated until this migration is reviewed and applied.

begin;

create or replace function public.supply_chain_list_demand_entry_locations(
  p_company_id uuid,
  p_concern_id uuid,
  p_location_type text
) returns table(location_id uuid, location_name text, location_code text, location_type text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_assignment public.supply_chain_role_assignments%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_location_type not in ('distributor','depot') then
    raise exception 'Only Distributor and Depot locations are available for demand entry';
  end if;
  if not public.supply_chain_has_active_concern_membership(auth.uid(),p_company_id,p_concern_id) then
    raise exception 'Active membership in the selected Company and Concern is required';
  end if;

  select * into v_assignment
  from public.supply_chain_role_assignments a
  where a.user_id=auth.uid() and a.company_id=p_company_id and a.concern_id=p_concern_id
    and a.is_active and a.is_primary
  order by a.created_at desc limit 1;
  if not found or v_assignment.role_key not in ('primary','distributor') then
    raise exception 'Only Primary or Distributor can access demand entry locations';
  end if;

  return query
  select l.id,l.location_name,l.location_code,l.location_type
  from public.supply_chain_locations l
  where l.company_id=p_company_id and l.concern_id=p_concern_id
    and l.location_type=p_location_type and l.is_active
    and (
      p_location_type='depot'
      or (v_assignment.role_key='distributor' and l.id=v_assignment.location_id)
      or (v_assignment.role_key='primary' and (
        v_assignment.org_unit_id is null
        or (l.org_unit_id is not null
          and public.org_unit_is_descendant(l.org_unit_id,v_assignment.org_unit_id))
      ))
    )
  order by l.location_name,l.location_code;
end;
$$;

create or replace function public.supply_chain_list_initial_asm_recipients(
  p_company_id uuid,
  p_concern_id uuid,
  p_distributor_location_id uuid
) returns table(user_id uuid,display_name text,employee_code text,role_key text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_assignment public.supply_chain_role_assignments%rowtype;
  v_distributor public.supply_chain_locations%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.supply_chain_has_active_concern_membership(auth.uid(),p_company_id,p_concern_id) then
    raise exception 'Active membership in the selected Company and Concern is required';
  end if;

  select * into v_assignment
  from public.supply_chain_role_assignments a
  where a.user_id=auth.uid() and a.company_id=p_company_id and a.concern_id=p_concern_id
    and a.is_active and a.is_primary
  order by a.created_at desc limit 1;
  if not found or v_assignment.role_key not in ('primary','distributor') then
    raise exception 'Only Primary or Distributor can select an initial ASM';
  end if;

  select * into v_distributor
  from public.supply_chain_locations l
  where l.id=p_distributor_location_id and l.company_id=p_company_id
    and l.concern_id=p_concern_id and l.location_type='distributor' and l.is_active;
  if not found then raise exception 'Select a valid active Distributor in this Concern'; end if;

  if v_assignment.role_key='distributor' and v_assignment.location_id<>v_distributor.id then
    raise exception 'Distributor account can select an ASM only for its assigned Distributor Point';
  end if;
  if v_assignment.role_key='primary' and v_assignment.org_unit_id is not null
    and (v_distributor.org_unit_id is null
      or not public.org_unit_is_descendant(v_distributor.org_unit_id,v_assignment.org_unit_id)) then
    raise exception 'Selected Distributor is outside your assigned Primary scope';
  end if;

  return query
  select a.user_id,coalesce(p.display_name,'Employee'),p.employee_code,a.role_key
  from public.supply_chain_role_assignments a
  join public.user_concern_memberships m
    on m.user_id=a.user_id and m.company_id=p_company_id
    and m.concern_id=p_concern_id and m.is_active
  join public.companies c on c.id=m.company_id and c.is_active
  join public.concerns n on n.id=m.concern_id and n.company_id=m.company_id and n.is_active
  left join public.user_profiles p on p.user_id=a.user_id
  where a.company_id=p_company_id and a.concern_id=p_concern_id
    and a.role_key='asm' and a.is_active and a.is_primary
    and (a.org_unit_id is null or (v_distributor.org_unit_id is not null
      and public.org_unit_is_descendant(v_distributor.org_unit_id,a.org_unit_id)))
  order by p.display_name,a.user_id;
end;
$$;

create or replace function public.supply_chain_can_upload_demand_proof(
  p_company_id uuid,
  p_concern_id uuid,
  p_distributor_location_id uuid,
  p_file_owner uuid
) returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null
    and p_file_owner=auth.uid()
    and public.supply_chain_has_active_concern_membership(auth.uid(),p_company_id,p_concern_id)
    and exists (
      select 1
      from public.supply_chain_role_assignments a
      join public.supply_chain_locations l
        on l.id=p_distributor_location_id and l.company_id=a.company_id
        and l.concern_id=a.concern_id and l.location_type='distributor' and l.is_active
      where a.user_id=auth.uid() and a.company_id=p_company_id and a.concern_id=p_concern_id
        and a.is_active and a.is_primary
        and (
          (a.role_key='distributor' and a.location_id=l.id)
          or (a.role_key='primary' and (
            a.org_unit_id is null
            or (l.org_unit_id is not null and public.org_unit_is_descendant(l.org_unit_id,a.org_unit_id))
          ))
        )
    );
$$;

-- The proof bucket is private. A path is tenant/distributor/uploader scoped:
-- company_id/concern_id/distributor_location_id/uploader_user_id/random-file.ext
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values (
  'supply-chain-deposit-proofs',
  'supply-chain-deposit-proofs',
  false,
  10485760,
  array['application/pdf','image/jpeg','image/png']::text[]
)
on conflict (id) do update
set name=excluded.name,
    public=false,
    file_size_limit=excluded.file_size_limit,
    allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "Supply Chain submitters upload scoped deposit proofs" on storage.objects;
create policy "Supply Chain submitters upload scoped deposit proofs"
on storage.objects for insert to authenticated
with check (
  bucket_id='supply-chain-deposit-proofs'
  and array_length(storage.foldername(name),1)=4
  and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  and (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
  and (storage.foldername(name))[3] ~* '^[0-9a-f-]{36}$'
  and (storage.foldername(name))[4]=auth.uid()::text
  and storage.filename(name) ~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
  and public.supply_chain_can_upload_demand_proof(
    ((storage.foldername(name))[1])::uuid,
    ((storage.foldername(name))[2])::uuid,
    ((storage.foldername(name))[3])::uuid,
    ((storage.foldername(name))[4])::uuid
  )
);

drop policy if exists "Supply Chain authorized users read linked deposit proofs" on storage.objects;
create policy "Supply Chain authorized users read linked deposit proofs"
on storage.objects for select to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and (
    (
      (
        array_length(storage.foldername(name),1)=4
        and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}
  )
);

drop policy if exists "Supply Chain owners delete unlinked deposit proofs" on storage.objects;
create policy "Supply Chain owners delete unlinked deposit proofs"
on storage.objects for delete to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and array_length(storage.foldername(name),1)=4
  and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

        and (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}
  )
);

drop policy if exists "Supply Chain owners delete unlinked deposit proofs" on storage.objects;
create policy "Supply Chain owners delete unlinked deposit proofs"
on storage.objects for delete to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and (storage.foldername(name))[4]=auth.uid()::text
  and not exists (
    select 1 from public.supply_chain_demands d
    where d.deposit_proof_path=name
  )
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

        and (storage.foldername(name))[3] ~* '^[0-9a-f-]{36}
  )
);

drop policy if exists "Supply Chain owners delete unlinked deposit proofs" on storage.objects;
create policy "Supply Chain owners delete unlinked deposit proofs"
on storage.objects for delete to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and (storage.foldername(name))[4]=auth.uid()::text
  and not exists (
    select 1 from public.supply_chain_demands d
    where d.deposit_proof_path=name
  )
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

        and (storage.foldername(name))[4]=auth.uid()::text
        and public.supply_chain_can_upload_demand_proof(
          ((storage.foldername(name))[1])::uuid,
          ((storage.foldername(name))[2])::uuid,
          ((storage.foldername(name))[3])::uuid,
          ((storage.foldername(name))[4])::uuid
        )
      )
      or exists (
        select 1 from public.supply_chain_demands d
        where d.deposit_proof_path=name
          and public.supply_chain_can_view_demand(d.id)
      )
    )
  )
);

drop policy if exists "Supply Chain owners delete unlinked deposit proofs" on storage.objects;
create policy "Supply Chain owners delete unlinked deposit proofs"
on storage.objects for delete to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and (storage.foldername(name))[4]=auth.uid()::text
  and not exists (
    select 1 from public.supply_chain_demands d
    where d.deposit_proof_path=name
  )
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

  and (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

        and (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}
  )
);

drop policy if exists "Supply Chain owners delete unlinked deposit proofs" on storage.objects;
create policy "Supply Chain owners delete unlinked deposit proofs"
on storage.objects for delete to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and (storage.foldername(name))[4]=auth.uid()::text
  and not exists (
    select 1 from public.supply_chain_demands d
    where d.deposit_proof_path=name
  )
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

        and (storage.foldername(name))[3] ~* '^[0-9a-f-]{36}
  )
);

drop policy if exists "Supply Chain owners delete unlinked deposit proofs" on storage.objects;
create policy "Supply Chain owners delete unlinked deposit proofs"
on storage.objects for delete to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and (storage.foldername(name))[4]=auth.uid()::text
  and not exists (
    select 1 from public.supply_chain_demands d
    where d.deposit_proof_path=name
  )
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

        and (storage.foldername(name))[4]=auth.uid()::text
        and public.supply_chain_can_upload_demand_proof(
          ((storage.foldername(name))[1])::uuid,
          ((storage.foldername(name))[2])::uuid,
          ((storage.foldername(name))[3])::uuid,
          ((storage.foldername(name))[4])::uuid
        )
      )
      or exists (
        select 1 from public.supply_chain_demands d
        where d.deposit_proof_path=name
          and public.supply_chain_can_view_demand(d.id)
      )
    )
  )
);

drop policy if exists "Supply Chain owners delete unlinked deposit proofs" on storage.objects;
create policy "Supply Chain owners delete unlinked deposit proofs"
on storage.objects for delete to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and (storage.foldername(name))[4]=auth.uid()::text
  and not exists (
    select 1 from public.supply_chain_demands d
    where d.deposit_proof_path=name
  )
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

  and (storage.foldername(name))[3] ~* '^[0-9a-f-]{36}
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

        and (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}
  )
);

drop policy if exists "Supply Chain owners delete unlinked deposit proofs" on storage.objects;
create policy "Supply Chain owners delete unlinked deposit proofs"
on storage.objects for delete to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and (storage.foldername(name))[4]=auth.uid()::text
  and not exists (
    select 1 from public.supply_chain_demands d
    where d.deposit_proof_path=name
  )
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

        and (storage.foldername(name))[3] ~* '^[0-9a-f-]{36}
  )
);

drop policy if exists "Supply Chain owners delete unlinked deposit proofs" on storage.objects;
create policy "Supply Chain owners delete unlinked deposit proofs"
on storage.objects for delete to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and (storage.foldername(name))[4]=auth.uid()::text
  and not exists (
    select 1 from public.supply_chain_demands d
    where d.deposit_proof_path=name
  )
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

        and (storage.foldername(name))[4]=auth.uid()::text
        and public.supply_chain_can_upload_demand_proof(
          ((storage.foldername(name))[1])::uuid,
          ((storage.foldername(name))[2])::uuid,
          ((storage.foldername(name))[3])::uuid,
          ((storage.foldername(name))[4])::uuid
        )
      )
      or exists (
        select 1 from public.supply_chain_demands d
        where d.deposit_proof_path=name
          and public.supply_chain_can_view_demand(d.id)
      )
    )
  )
);

drop policy if exists "Supply Chain owners delete unlinked deposit proofs" on storage.objects;
create policy "Supply Chain owners delete unlinked deposit proofs"
on storage.objects for delete to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and (storage.foldername(name))[4]=auth.uid()::text
  and not exists (
    select 1 from public.supply_chain_demands d
    where d.deposit_proof_path=name
  )
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

  and (storage.foldername(name))[4]=auth.uid()::text
  and public.supply_chain_can_upload_demand_proof(
    ((storage.foldername(name))[1])::uuid,
    ((storage.foldername(name))[2])::uuid,
    ((storage.foldername(name))[3])::uuid,
    ((storage.foldername(name))[4])::uuid
  )
  and not exists (
    select 1 from public.supply_chain_demands d
    where d.deposit_proof_path=name
  )
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

        and (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}
  )
);

drop policy if exists "Supply Chain owners delete unlinked deposit proofs" on storage.objects;
create policy "Supply Chain owners delete unlinked deposit proofs"
on storage.objects for delete to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and (storage.foldername(name))[4]=auth.uid()::text
  and not exists (
    select 1 from public.supply_chain_demands d
    where d.deposit_proof_path=name
  )
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

        and (storage.foldername(name))[3] ~* '^[0-9a-f-]{36}
  )
);

drop policy if exists "Supply Chain owners delete unlinked deposit proofs" on storage.objects;
create policy "Supply Chain owners delete unlinked deposit proofs"
on storage.objects for delete to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and (storage.foldername(name))[4]=auth.uid()::text
  and not exists (
    select 1 from public.supply_chain_demands d
    where d.deposit_proof_path=name
  )
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;

        and (storage.foldername(name))[4]=auth.uid()::text
        and public.supply_chain_can_upload_demand_proof(
          ((storage.foldername(name))[1])::uuid,
          ((storage.foldername(name))[2])::uuid,
          ((storage.foldername(name))[3])::uuid,
          ((storage.foldername(name))[4])::uuid
        )
      )
      or exists (
        select 1 from public.supply_chain_demands d
        where d.deposit_proof_path=name
          and public.supply_chain_can_view_demand(d.id)
      )
    )
  )
);

drop policy if exists "Supply Chain owners delete unlinked deposit proofs" on storage.objects;
create policy "Supply Chain owners delete unlinked deposit proofs"
on storage.objects for delete to authenticated
using (
  bucket_id='supply-chain-deposit-proofs'
  and (storage.foldername(name))[4]=auth.uid()::text
  and not exists (
    select 1 from public.supply_chain_demands d
    where d.deposit_proof_path=name
  )
);

create or replace function public.supply_chain_validate_demand_proof_path()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_parts text[];
begin
  if tg_op='UPDATE' and new.deposit_proof_path is not distinct from old.deposit_proof_path then
    return new;
  end if;

  if auth.uid() is null then raise exception 'Authenticated proof upload is required'; end if;
  if nullif(btrim(coalesce(new.deposit_proof_path,'')),'') is null then
    raise exception 'A private bank deposit proof document is required';
  end if;

  v_parts:=storage.foldername(new.deposit_proof_path);
  if array_length(v_parts,1)<>4
    or v_parts[1]<>new.company_id::text
    or v_parts[2]<>new.concern_id::text
    or v_parts[3]<>new.distributor_location_id::text
    or v_parts[4]<>auth.uid()::text
    or storage.filename(new.deposit_proof_path) !~* '^[0-9a-f-]{36}[.](pdf|png|jpe?g)$'
    or not public.supply_chain_can_upload_demand_proof(
      new.company_id,new.concern_id,new.distributor_location_id,auth.uid()
    )
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id='supply-chain-deposit-proofs' and o.name=new.deposit_proof_path
    ) then
    raise exception 'Deposit proof must be uploaded to the private tenant-scoped Supply Chain bucket';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_supply_chain_validate_demand_proof_path on public.supply_chain_demands;
create trigger trg_supply_chain_validate_demand_proof_path
before insert or update of deposit_proof_path,company_id,concern_id,distributor_location_id
on public.supply_chain_demands
for each row execute function public.supply_chain_validate_demand_proof_path();

revoke all on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) from public,anon;
revoke all on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) from public,anon;
revoke all on function public.supply_chain_validate_demand_proof_path() from public,anon,authenticated;
grant execute on function public.supply_chain_list_demand_entry_locations(uuid,uuid,text) to authenticated,service_role;
grant execute on function public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid) to authenticated,service_role;
grant execute on function public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid) to authenticated,service_role;

commit;
