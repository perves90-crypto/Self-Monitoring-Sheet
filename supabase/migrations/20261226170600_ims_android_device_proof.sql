-- Bind an approved installation to an Android Keystore-held HMAC secret.
create table if not exists private.ims_device_secrets (
  device_id uuid primary key references public.ims_device_registry(id) on delete restrict,
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  secret bytea not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table private.ims_device_secrets enable row level security;
revoke all on private.ims_device_secrets from public, anon, authenticated;
grant all on private.ims_device_secrets to service_role;

create or replace function private.ims_device_proof_valid(
  p_owner_user_id uuid,
  p_installation_id uuid,
  p_timestamp_ms bigint,
  p_signature text
) returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $ims$
declare
  v_secret bytea;
  v_expected text;
  v_now_ms bigint;
begin
  if p_owner_user_id is null or p_installation_id is null or p_timestamp_ms is null
     or p_signature is null or p_signature !~* '^[0-9a-f]{64}$' then
    return false;
  end if;
  v_now_ms := floor(extract(epoch from statement_timestamp()) * 1000)::bigint;
  if abs(v_now_ms - p_timestamp_ms) > 120000 then return false; end if;
  select s.secret into v_secret
  from private.ims_device_secrets s
  join public.ims_device_registry d on d.id=s.device_id
  where s.owner_user_id=p_owner_user_id
    and d.owner_user_id=p_owner_user_id
    and d.installation_id=p_installation_id
    and d.installation_type='native_android'
    and d.status='approved_active'
    and s.revoked_at is null;
  if v_secret is null then return false; end if;
  v_expected := encode(
    extensions.hmac(
      convert_to(p_installation_id::text || ':' || p_timestamp_ms::text,'UTF8'),
      v_secret,
      'sha256'
    ),
    'hex'
  );
  return lower(p_signature)=lower(v_expected);
end;
$ims$;
revoke all on function private.ims_device_proof_valid(uuid,uuid,bigint,text) from public, anon, authenticated;

create or replace function public.ims_store_device_secret(
  p_device_id uuid,
  p_owner_user_id uuid,
  p_secret_hex text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $ims$
declare
  v_secret bytea;
  v_existing bytea;
  v_status text;
  v_revoked_at timestamptz;
begin
  if p_secret_hex is null or length(p_secret_hex) <> 64 or p_secret_hex !~* '^[0-9a-f]+$' then
    raise exception 'Device proof secret must be 32 bytes encoded as hexadecimal.';
  end if;
  select d.status into v_status
  from public.ims_device_registry d
  where d.id=p_device_id and d.owner_user_id=p_owner_user_id
    and d.installation_type='native_android';
  if not found then raise exception 'Native device registration was not found for this owner.'; end if;
  v_secret := decode(p_secret_hex,'hex');
  select s.secret,s.revoked_at into v_existing,v_revoked_at
  from private.ims_device_secrets s where s.device_id=p_device_id;
  if found and v_revoked_at is null then
    if v_existing=v_secret then return true; end if;
    raise exception 'An existing device proof key cannot be replaced from another installation.';
  end if;
  if v_status not in ('pending_asm_review','pending_rsm_decision','pending_division_manager','pending_admin_exception') then
    raise exception 'A new proof key can only be enrolled while device registration is pending.';
  end if;
  insert into private.ims_device_secrets(device_id,owner_user_id,secret,created_at,revoked_at)
  values(p_device_id,p_owner_user_id,v_secret,now(),null)
  on conflict(device_id) do update
    set owner_user_id=excluded.owner_user_id,secret=excluded.secret,created_at=now(),revoked_at=null;
  return true;
end;
$ims$;
revoke all on function public.ims_store_device_secret(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.ims_store_device_secret(uuid,uuid,text) to service_role;

create or replace function public.ims_verify_device_proof(
  p_owner_user_id uuid,
  p_installation_id uuid,
  p_timestamp_ms bigint,
  p_signature text
) returns boolean
language sql
stable
security definer
set search_path = ''
as $ims$
  select private.ims_device_proof_valid(p_owner_user_id,p_installation_id,p_timestamp_ms,p_signature);
$ims$;
revoke all on function public.ims_verify_device_proof(uuid,uuid,bigint,text) from public, anon, authenticated;
grant execute on function public.ims_verify_device_proof(uuid,uuid,bigint,text) to service_role;

create or replace function private.ims_revoke_device_secret_on_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $ims$
begin
  if new.status in ('revoked','rejected','inactive') and old.status is distinct from new.status then
    update private.ims_device_secrets set revoked_at=coalesce(revoked_at,now()) where device_id=new.id;
    update public.ims_device_alert_credentials set revoked_at=coalesce(revoked_at,now()) where device_id=new.id;
  end if;
  return new;
end;
$ims$;
revoke all on function private.ims_revoke_device_secret_on_status_change() from public, anon, authenticated;
drop trigger if exists ims_revoke_device_secret_after_status_change on public.ims_device_registry;
create trigger ims_revoke_device_secret_after_status_change
after update of status on public.ims_device_registry
for each row execute function private.ims_revoke_device_secret_on_status_change();

create or replace function private.ims_current_device_is_authorized()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $ims$
declare
  v_headers text;
  v_installation_id text;
  v_timestamp_text text;
  v_timestamp bigint;
  v_signature text;
  v_client_info text;
  v_proof text[];
  v_requires_device boolean;
begin
  if (select auth.uid()) is null then return false; end if;

  select exists (
    select 1 from public.user_scope_assignments a
    where a.user_id=(select auth.uid()) and a.is_active and a.is_primary
      and a.role in ('so','sales_officer','asm','rsm','region_manager')
  ) into v_requires_device;
  if not v_requires_device then return true; end if;

  v_headers := current_setting('request.headers',true);
  if v_headers is null or btrim(v_headers)='' then return false; end if;
  begin
    v_client_info := coalesce((v_headers::jsonb)->>'x-client-info','');
    v_proof := regexp_match(v_client_info,'ims-device-proof=([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})[.]([0-9]{13})[.]([0-9a-f]{64})','i');
    if v_proof is null then return false; end if;
    v_installation_id := v_proof[1];
    v_timestamp_text := v_proof[2];
    v_signature := v_proof[3];
    if v_timestamp_text !~ '^[0-9]{13}
  exception when others then
    return false;
  end;
  if v_installation_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;

  return exists (
    select 1
    from public.ims_device_registry d
    join public.user_scope_assignments a
      on a.user_id=d.owner_user_id
     and a.org_unit_id=d.org_unit_id
     and a.is_active
     and a.is_primary
     and (
       (d.role_snapshot='so' and a.role in ('so','sales_officer'))
       or (d.role_snapshot='asm' and a.role='asm')
       or (d.role_snapshot='rsm' and a.role in ('rsm','region_manager'))
     )
    join public.user_profiles p on p.user_id=d.owner_user_id and p.is_active
    where d.owner_user_id=(select auth.uid())
      and d.installation_id=v_installation_id::uuid
      and d.installation_type='native_android'
      and d.status='approved_active'
      and private.ims_device_proof_valid(d.owner_user_id,d.installation_id,v_timestamp,v_signature)
  );
end;
$ims$;
revoke all on function private.ims_current_device_is_authorized() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.ims_current_device_is_authorized() to authenticated;

create or replace function public.ims_current_device_access_status()
returns boolean
language sql
stable
security definer
set search_path = ''
as $ims$
  select private.ims_current_device_is_authorized();
$ims$;
revoke all on function public.ims_current_device_access_status() from public, anon;
grant execute on function public.ims_current_device_access_status() to authenticated;
 then return false; end if;
    v_timestamp := v_timestamp_text::bigint;
  exception when others then
    return false;
  end;
  if v_installation_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;

  return exists (
    select 1
    from public.ims_device_registry d
    join public.user_scope_assignments a
      on a.user_id=d.owner_user_id
     and a.org_unit_id=d.org_unit_id
     and a.is_active
     and a.is_primary
     and (
       (d.role_snapshot='so' and a.role in ('so','sales_officer'))
       or (d.role_snapshot='asm' and a.role='asm')
       or (d.role_snapshot='rsm' and a.role in ('rsm','region_manager'))
     )
    join public.user_profiles p on p.user_id=d.owner_user_id and p.is_active
    where d.owner_user_id=(select auth.uid())
      and d.installation_id=v_installation_id::uuid
      and d.installation_type='native_android'
      and d.status='approved_active'
      and private.ims_device_proof_valid(d.owner_user_id,d.installation_id,v_timestamp,v_signature)
  );
end;
$ims$;
revoke all on function private.ims_current_device_is_authorized() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.ims_current_device_is_authorized() to authenticated;

create or replace function public.ims_current_device_access_status()
returns boolean
language sql
stable
security definer
set search_path = ''
as $ims$
  select private.ims_current_device_is_authorized();
$ims$;
revoke all on function public.ims_current_device_access_status() from public, anon;
grant execute on function public.ims_current_device_access_status() to authenticated;
 then
    raise exception 'Device proof secret must be 32 bytes encoded as hexadecimal.';
  end if;
  select d.status into v_status
  from public.ims_device_registry d
  where d.id=p_device_id and d.owner_user_id=p_owner_user_id
    and d.installation_type='native_android';
  if not found then raise exception 'Native device registration was not found for this owner.'; end if;
  v_secret := decode(p_secret_hex,'hex');
  select s.secret,s.revoked_at into v_existing,v_revoked_at
  from private.ims_device_secrets s where s.device_id=p_device_id;
  if found and v_revoked_at is null then
    if v_existing=v_secret then return true; end if;
    raise exception 'An existing device proof key cannot be replaced from another installation.';
  end if;
  if v_status not in ('pending_asm_review','pending_rsm_decision','pending_division_manager','pending_admin_exception') then
    raise exception 'A new proof key can only be enrolled while device registration is pending.';
  end if;
  insert into private.ims_device_secrets(device_id,owner_user_id,secret,created_at,revoked_at)
  values(p_device_id,p_owner_user_id,v_secret,now(),null)
  on conflict(device_id) do update
    set owner_user_id=excluded.owner_user_id,secret=excluded.secret,created_at=now(),revoked_at=null;
  return true;
end;
$ims$;
revoke all on function public.ims_store_device_secret(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.ims_store_device_secret(uuid,uuid,text) to service_role;

create or replace function public.ims_verify_device_proof(
  p_owner_user_id uuid,
  p_installation_id uuid,
  p_timestamp_ms bigint,
  p_signature text
) returns boolean
language sql
stable
security definer
set search_path = ''
as $ims$
  select private.ims_device_proof_valid(p_owner_user_id,p_installation_id,p_timestamp_ms,p_signature);
$ims$;
revoke all on function public.ims_verify_device_proof(uuid,uuid,bigint,text) from public, anon, authenticated;
grant execute on function public.ims_verify_device_proof(uuid,uuid,bigint,text) to service_role;

create or replace function private.ims_revoke_device_secret_on_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $ims$
begin
  if new.status in ('revoked','rejected','inactive') and old.status is distinct from new.status then
    update private.ims_device_secrets set revoked_at=coalesce(revoked_at,now()) where device_id=new.id;
  end if;
  return new;
end;
$ims$;
revoke all on function private.ims_revoke_device_secret_on_status_change() from public, anon, authenticated;
drop trigger if exists ims_revoke_device_secret_after_status_change on public.ims_device_registry;
create trigger ims_revoke_device_secret_after_status_change
after update of status on public.ims_device_registry
for each row execute function private.ims_revoke_device_secret_on_status_change();

create or replace function private.ims_current_device_is_authorized()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $ims$
declare
  v_headers text;
  v_installation_id text;
  v_timestamp_text text;
  v_timestamp bigint;
  v_signature text;
  v_client_info text;
  v_proof text[];
  v_requires_device boolean;
begin
  if (select auth.uid()) is null then return false; end if;

  select exists (
    select 1 from public.user_scope_assignments a
    where a.user_id=(select auth.uid()) and a.is_active and a.is_primary
      and a.role in ('so','sales_officer','asm','rsm','region_manager')
  ) into v_requires_device;
  if not v_requires_device then return true; end if;

  v_headers := current_setting('request.headers',true);
  if v_headers is null or btrim(v_headers)='' then return false; end if;
  begin
    v_client_info := coalesce((v_headers::jsonb)->>'x-client-info','');
    v_proof := regexp_match(v_client_info,'ims-device-proof=([0-9a-f-]{36})[.]([0-9]{13})[.]([0-9a-f]{64})','i');
    if v_proof is null then return false; end if;
    v_installation_id := v_proof[1];
    v_timestamp_text := v_proof[2];
    v_signature := v_proof[3];
    if v_timestamp_text !~ '^[0-9]{13}
  exception when others then
    return false;
  end;
  if v_installation_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;

  return exists (
    select 1
    from public.ims_device_registry d
    join public.user_scope_assignments a
      on a.user_id=d.owner_user_id
     and a.org_unit_id=d.org_unit_id
     and a.is_active
     and a.is_primary
     and (
       (d.role_snapshot='so' and a.role in ('so','sales_officer'))
       or (d.role_snapshot='asm' and a.role='asm')
       or (d.role_snapshot='rsm' and a.role in ('rsm','region_manager'))
     )
    join public.user_profiles p on p.user_id=d.owner_user_id and p.is_active
    where d.owner_user_id=(select auth.uid())
      and d.installation_id=v_installation_id::uuid
      and d.installation_type='native_android'
      and d.status='approved_active'
      and private.ims_device_proof_valid(d.owner_user_id,d.installation_id,v_timestamp,v_signature)
  );
end;
$ims$;
revoke all on function private.ims_current_device_is_authorized() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.ims_current_device_is_authorized() to authenticated;

create or replace function public.ims_current_device_access_status()
returns boolean
language sql
stable
security definer
set search_path = ''
as $ims$
  select private.ims_current_device_is_authorized();
$ims$;
revoke all on function public.ims_current_device_access_status() from public, anon;
grant execute on function public.ims_current_device_access_status() to authenticated;
 then return false; end if;
    v_timestamp := v_timestamp_text::bigint;
  exception when others then
    return false;
  end;
  if v_installation_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;

  return exists (
    select 1
    from public.ims_device_registry d
    join public.user_scope_assignments a
      on a.user_id=d.owner_user_id
     and a.org_unit_id=d.org_unit_id
     and a.is_active
     and a.is_primary
     and (
       (d.role_snapshot='so' and a.role in ('so','sales_officer'))
       or (d.role_snapshot='asm' and a.role='asm')
       or (d.role_snapshot='rsm' and a.role in ('rsm','region_manager'))
     )
    join public.user_profiles p on p.user_id=d.owner_user_id and p.is_active
    where d.owner_user_id=(select auth.uid())
      and d.installation_id=v_installation_id::uuid
      and d.installation_type='native_android'
      and d.status='approved_active'
      and private.ims_device_proof_valid(d.owner_user_id,d.installation_id,v_timestamp,v_signature)
  );
end;
$ims$;
revoke all on function private.ims_current_device_is_authorized() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.ims_current_device_is_authorized() to authenticated;

create or replace function public.ims_current_device_access_status()
returns boolean
language sql
stable
security definer
set search_path = ''
as $ims$
  select private.ims_current_device_is_authorized();
$ims$;
revoke all on function public.ims_current_device_access_status() from public, anon;
grant execute on function public.ims_current_device_access_status() to authenticated;
