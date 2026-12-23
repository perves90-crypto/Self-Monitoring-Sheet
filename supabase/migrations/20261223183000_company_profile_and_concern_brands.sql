-- Phase 25C: complete tenant company profile and Concern brand registry.
-- Additive migration. Does not create tenant records or alter employee access.

alter table public.companies
  add column if not exists working_days text,
  add column if not exists working_hours text;

create table if not exists public.concern_brands (
  id uuid primary key default gen_random_uuid(),
  concern_id uuid not null references public.concerns(id) on delete restrict,
  brand_name text not null check (length(btrim(brand_name)) between 2 and 120),
  is_primary boolean not null default false,
  is_active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint concern_brands_concern_name_key unique (concern_id, brand_name)
);
create index if not exists concern_brands_concern_active_idx
  on public.concern_brands(concern_id, is_active);

alter table public.concern_brands enable row level security;
drop policy if exists "concern members can read brands" on public.concern_brands;
create policy "concern members can read brands"
  on public.concern_brands for select to authenticated
  using (exists (
    select 1 from public.user_concern_memberships m
    where m.concern_id = concern_brands.concern_id
      and m.user_id = auth.uid() and m.is_active
  ));
revoke all on public.concern_brands from public, anon, authenticated;
grant select on public.concern_brands to authenticated;

drop function if exists public.create_company_with_initial_concern(uuid,text,text,text,text,text);
create or replace function public.create_company_with_initial_concern(
  p_actor_user_id uuid,
  p_company_name text,
  p_company_address text,
  p_company_phone text,
  p_company_email text,
  p_working_days text,
  p_working_hours text,
  p_concern_code text,
  p_concern_name text,
  p_brand_name text
)
returns table(company_id uuid, concern_id uuid, brand_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_company_id uuid;
  v_concern_id uuid;
  v_brand_id uuid;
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
     or length(btrim(coalesce(p_company_phone,''))) not between 5 and 100
     or length(btrim(coalesce(p_company_email,''))) not between 3 and 254
     or length(btrim(coalesce(p_working_days,''))) not between 3 and 120
     or length(btrim(coalesce(p_working_hours,''))) not between 3 and 120
     or length(btrim(coalesce(p_concern_code,''))) not between 2 and 32
     or length(btrim(coalesce(p_concern_name,''))) not between 2 and 160
     or length(btrim(coalesce(p_brand_name,''))) not between 2 and 120 then
    raise exception 'Please complete all required Company, Concern and Brand fields';
  end if;

  insert into public.companies(display_name,legal_name,address,phone,email,working_days,working_hours,created_by,updated_by)
  values(btrim(p_company_name),btrim(p_company_name),btrim(p_company_address),btrim(p_company_phone),
    lower(btrim(p_company_email)),btrim(p_working_days),btrim(p_working_hours),p_actor_user_id,p_actor_user_id)
  returning id into v_company_id;

  insert into public.concerns(company_id,concern_code,concern_name,created_by,updated_by)
  values(v_company_id,upper(btrim(p_concern_code)),btrim(p_concern_name),p_actor_user_id,p_actor_user_id)
  returning id into v_concern_id;

  insert into public.concern_brands(concern_id,brand_name,is_primary,created_by)
  values(v_concern_id,btrim(p_brand_name),true,p_actor_user_id)
  returning id into v_brand_id;

  insert into public.user_concern_memberships(user_id,company_id,concern_id,role_key,is_primary,is_active,created_by)
  values(p_actor_user_id,v_company_id,v_concern_id,'concern_admin',true,true,p_actor_user_id);

  return query select v_company_id,v_concern_id,v_brand_id;
end;
$$;
revoke all on function public.create_company_with_initial_concern(uuid,text,text,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.create_company_with_initial_concern(uuid,text,text,text,text,text,text,text,text,text) to service_role;

comment on table public.concern_brands is 'Brand names registered under a Concern; supports multiple brands per Concern.';
comment on column public.companies.working_days is 'Published weekly operating days and holiday exception note.';
comment on column public.companies.working_hours is 'Published office opening and closing hours.';
