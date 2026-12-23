-- Phase 24: tenant directory and per-Concern Common Password storage.
-- Additive: does not rewrite existing sales data or legacy global password rows.

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (length(btrim(display_name)) between 2 and 160),
  legal_name text,
  address text not null check (length(btrim(address)) between 5 and 500),
  phone text not null check (length(btrim(phone)) between 5 and 40),
  email text,
  website text,
  currency text not null default 'BDT',
  time_zone text not null default 'Asia/Dhaka',
  financial_year_start text not null default '07-01'
    check (financial_year_start ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  tax_id text,
  is_active boolean not null default true,
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.concerns (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  concern_code text not null,
  concern_name text not null check (length(btrim(concern_name)) between 2 and 160),
  address text,
  is_active boolean not null default true,
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint concerns_company_code_key unique (company_id, concern_code),
  constraint concerns_id_company_key unique (id, company_id)
);

create table if not exists public.user_concern_memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete restrict,
  concern_id uuid not null,
  role_key text not null check (role_key in ('platform_super_admin','company_admin','concern_admin','member')),
  is_primary boolean not null default false,
  is_active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint user_concern_memberships_concern_company_fk
    foreign key (concern_id, company_id) references public.concerns(id, company_id) on delete restrict,
  constraint user_concern_memberships_user_concern_key unique (user_id, concern_id)
);

create index if not exists user_concern_memberships_user_active_idx
  on public.user_concern_memberships(user_id, is_active, is_primary);
create index if not exists user_concern_memberships_concern_role_idx
  on public.user_concern_memberships(concern_id, role_key, is_active);

create table if not exists public.concern_common_passwords (
  concern_id uuid primary key references public.concerns(id) on delete restrict,
  password_salt text not null,
  password_hash text not null,
  password_fingerprint text not null unique,
  iterations integer not null default 310000 check (iterations >= 210000),
  password_version integer not null default 1 check (password_version > 0),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now()
);

create table if not exists public.concern_password_rotation_audit (
  id bigint generated always as identity primary key,
  concern_id uuid not null references public.concerns(id) on delete restrict,
  changed_by uuid not null references auth.users(id),
  password_version integer not null check (password_version > 0),
  changed_at timestamptz not null default now()
);
create index if not exists concern_password_rotation_audit_idx
  on public.concern_password_rotation_audit(concern_id, changed_at desc);

-- A keyed fingerprint permits global duplicate detection without storing plaintext
-- or a reusable unsalted password digest. The key is held by Supabase Vault.
do $$
begin
  if not exists (
    select 1 from vault.decrypted_secrets where name = 'sms_concern_password_fingerprint_key'
  ) then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'),
      'sms_concern_password_fingerprint_key',
      'HMAC key for global per-Concern Common Password uniqueness; do not expose to clients');
  end if;
end $$;

create or replace function public.concern_password_fingerprint(p_password text)
returns text
language plpgsql
security definer
set search_path = pg_catalog, extensions, vault
as $$
declare
  v_key text;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role is required';
  end if;
  if p_password is null or length(p_password) < 8 or length(p_password) > 128 then
    raise exception 'Common Password must contain 8–128 characters';
  end if;
  select decrypted_secret into v_key
  from vault.decrypted_secrets
  where name = 'sms_concern_password_fingerprint_key'
  limit 1;
  if v_key is null then raise exception 'Password fingerprint key is not configured'; end if;
  return encode(extensions.hmac(convert_to(p_password, 'UTF8'), convert_to(v_key, 'UTF8'), 'sha256'), 'hex');
end;
$$;
revoke all on function public.concern_password_fingerprint(text) from public, anon, authenticated;
grant execute on function public.concern_password_fingerprint(text) to service_role;

alter table public.companies enable row level security;
alter table public.concerns enable row level security;
alter table public.user_concern_memberships enable row level security;
alter table public.concern_common_passwords enable row level security;
alter table public.concern_password_rotation_audit enable row level security;

drop policy if exists "company members can read company" on public.companies;
create policy "company members can read company"
on public.companies for select to authenticated
using (exists (
  select 1 from public.user_concern_memberships m
  where m.company_id = companies.id and m.user_id = auth.uid() and m.is_active
));

drop policy if exists "concern members can read concern" on public.concerns;
create policy "concern members can read concern"
on public.concerns for select to authenticated
using (exists (
  select 1 from public.user_concern_memberships m
  where m.concern_id = concerns.id and m.user_id = auth.uid() and m.is_active
));

drop policy if exists "users can read own concern memberships" on public.user_concern_memberships;
create policy "users can read own concern memberships"
on public.user_concern_memberships for select to authenticated
using (user_id = auth.uid());

-- No client role can read or mutate password hashes, fingerprints, or audit rows.
revoke all on public.concern_common_passwords from public, anon, authenticated;
revoke all on public.concern_password_rotation_audit from public, anon, authenticated;
revoke all on public.companies from public, anon;
revoke all on public.concerns from public, anon;
revoke all on public.user_concern_memberships from public, anon;
grant select on public.companies, public.concerns, public.user_concern_memberships to authenticated;

comment on table public.companies is 'Tenant company directory; company defaults never replace Concern-specific security settings.';
comment on table public.concerns is 'Independent business concerns within a tenant company.';
comment on table public.concern_common_passwords is 'Server-only password hashes and keyed fingerprints; one unique password per Concern across all Companies.';
comment on table public.concern_password_rotation_audit is 'Safe metadata only; never stores password values, hashes, or fingerprints.';


create or replace function public.set_concern_common_password(
  p_concern_id uuid,
  p_password_salt text,
  p_password_hash text,
  p_password_fingerprint text,
  p_iterations integer,
  p_actor_user_id uuid
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_version integer;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role is required';
  end if;
  if p_actor_user_id is null or p_concern_id is null then
    raise exception 'Concern and authenticated actor are required';
  end if;
  if coalesce(length(p_password_salt),0) < 16
     or coalesce(length(p_password_hash),0) < 32
     or coalesce(length(p_password_fingerprint),0) <> 64
     or p_iterations < 210000 then
    raise exception 'Password security material is invalid';
  end if;
  if not exists (select 1 from public.concerns where id = p_concern_id and is_active) then
    raise exception 'Active Concern not found';
  end if;

  insert into public.concern_common_passwords(
    concern_id,password_salt,password_hash,password_fingerprint,iterations,
    password_version,updated_by,updated_at
  ) values (
    p_concern_id,p_password_salt,p_password_hash,p_password_fingerprint,p_iterations,
    1,p_actor_user_id,now()
  )
  on conflict (concern_id) do update set
    password_salt = excluded.password_salt,
    password_hash = excluded.password_hash,
    password_fingerprint = excluded.password_fingerprint,
    iterations = excluded.iterations,
    password_version = public.concern_common_passwords.password_version + 1,
    updated_by = excluded.updated_by,
    updated_at = now()
  returning password_version into v_version;

  insert into public.concern_password_rotation_audit(concern_id,changed_by,password_version)
  values(p_concern_id,p_actor_user_id,v_version);
  return v_version;
end;
$$;
revoke all on function public.set_concern_common_password(uuid,text,text,text,integer,uuid) from public, anon, authenticated;
grant execute on function public.set_concern_common_password(uuid,text,text,text,integer,uuid) to service_role;


-- Platform bootstrap: only an existing application Admin/System Admin may
-- create a tenant. The creator receives Concern Admin membership for the
-- initial Concern; no client can insert memberships directly.
create or replace function public.create_company_with_initial_concern(
  p_actor_user_id uuid,
  p_company_name text,
  p_company_address text,
  p_company_phone text,
  p_concern_code text,
  p_concern_name text
)
returns table(company_id uuid, concern_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_company_id uuid;
  v_concern_id uuid;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role is required';
  end if;
  if not exists (
    select 1 from public.user_scope_assignments usa
    where usa.user_id = p_actor_user_id
      and usa.is_active
      and usa.role in ('admin','system_admin','national_admin')
  ) then
    raise exception 'Only an authorized platform administrator can create a Company and Concern';
  end if;
  if length(btrim(coalesce(p_company_name,''))) not between 2 and 160
     or length(btrim(coalesce(p_company_address,''))) not between 5 and 500
     or length(btrim(coalesce(p_company_phone,''))) not between 5 and 40
     or length(btrim(coalesce(p_concern_code,''))) not between 2 and 32
     or length(btrim(coalesce(p_concern_name,''))) not between 2 and 160 then
    raise exception 'Please complete all required Company and Concern fields';
  end if;

  insert into public.companies(display_name,address,phone,created_by,updated_by)
  values(btrim(p_company_name),btrim(p_company_address),btrim(p_company_phone),p_actor_user_id,p_actor_user_id)
  returning id into v_company_id;

  insert into public.concerns(company_id,concern_code,concern_name,created_by,updated_by)
  values(v_company_id,upper(btrim(p_concern_code)),btrim(p_concern_name),p_actor_user_id,p_actor_user_id)
  returning id into v_concern_id;

  insert into public.user_concern_memberships(user_id,company_id,concern_id,role_key,is_primary,is_active,created_by)
  values(p_actor_user_id,v_company_id,v_concern_id,'concern_admin',true,true,p_actor_user_id);

  return query select v_company_id,v_concern_id;
end;
$$;
revoke all on function public.create_company_with_initial_concern(uuid,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.create_company_with_initial_concern(uuid,text,text,text,text,text) to service_role;
