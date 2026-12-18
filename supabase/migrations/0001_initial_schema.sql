-- Self Monitoring Sheet initial schema
-- Apply to a fresh Supabase PostgreSQL project.
create extension if not exists pgcrypto;

create table if not exists public.org_units (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.org_units(id) on delete restrict,
  unit_type text not null check (unit_type in ('zone','region','asm_area','db_point','so')),
  code text not null,
  name text not null,
  is_active boolean not null default true,
  effective_from date not null default current_date,
  effective_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (unit_type, code),
  check (effective_to is null or effective_to >= effective_from),
  check (
    (unit_type = 'zone' and parent_id is null) or
    (unit_type <> 'zone' and parent_id is not null)
  )
);
create index if not exists org_units_parent_type_idx on public.org_units(parent_id, unit_type) where is_active;
create index if not exists org_units_name_search_idx on public.org_units using gin (to_tsvector('simple', name));
create index if not exists org_units_code_idx on public.org_units(code);

create or replace function public.validate_org_parent()
returns trigger language plpgsql as $$
declare parent_type text;
begin
  if new.parent_id is null then
    if new.unit_type <> 'zone' then raise exception 'Only Zone may be a root unit'; end if;
    return new;
  end if;
  select unit_type into parent_type from public.org_units where id = new.parent_id;
  if parent_type is null then raise exception 'Parent organization unit not found'; end if;
  if (new.unit_type = 'region' and parent_type <> 'zone')
     or (new.unit_type = 'asm_area' and parent_type <> 'region')
     or (new.unit_type = 'db_point' and parent_type <> 'asm_area')
     or (new.unit_type = 'so' and parent_type <> 'db_point') then
    raise exception 'Invalid parent type for %', new.unit_type;
  end if;
  if new.id is not null then
    if new.parent_id = new.id then raise exception 'A unit cannot parent itself'; end if;
    -- Prevent moving a node below one of its own descendants (hierarchy cycles).
    if exists (
      with recursive descendants(id) as (
        select new.id
        union all
        select child.id from public.org_units child
        join descendants d on child.parent_id = d.id
        where child.id <> new.id
      )
      select 1 from descendants where id = new.parent_id
    ) then
      raise exception 'Organization hierarchy cannot contain cycles';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_validate_org_parent on public.org_units;
create trigger trg_validate_org_parent before insert or update of parent_id, unit_type
on public.org_units for each row execute function public.validate_org_parent();

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  employee_code text unique,
  phone text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_scope_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.user_profiles(user_id) on delete cascade,
  role text not null check (role in ('so','asm','region_manager','zone_manager','national_admin','system_admin')),
  org_unit_id uuid references public.org_units(id) on delete restrict,
  is_primary boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (
    (role = 'system_admin' and org_unit_id is null) or
    (role <> 'system_admin' and org_unit_id is not null)
  )
);
create index if not exists user_scope_user_active_idx on public.user_scope_assignments(user_id, is_active);
create index if not exists user_scope_unit_role_idx on public.user_scope_assignments(org_unit_id, role) where is_active;

create table if not exists public.sku_items (
  id uuid primary key default gen_random_uuid(),
  sku_code text not null unique,
  sku_name text not null,
  category text,
  sub_category text,
  unit text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sku_items_name_idx on public.sku_items using gin (to_tsvector('simple', sku_name));

create table if not exists public.reporting_cycles (
  id uuid primary key default gen_random_uuid(),
  cycle_year integer not null,
  cycle_month integer not null check (cycle_month between 1 and 12),
  cycle_start date generated always as ((make_date(cycle_year, cycle_month, 1) - interval '1 month' + interval '24 days')::date) stored,
  cycle_end date generated always as ((make_date(cycle_year, cycle_month, 1) + interval '1 month - 1 day')::date) stored,
  created_at timestamptz not null default now(),
  unique (cycle_year, cycle_month)
);

create table if not exists public.monthly_targets (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.reporting_cycles(id) on delete restrict,
  so_unit_id uuid not null references public.org_units(id) on delete restrict,
  db_point_unit_id uuid references public.org_units(id) on delete restrict,
  area_unit_id uuid references public.org_units(id) on delete restrict,
  region_unit_id uuid references public.org_units(id) on delete restrict,
  zone_unit_id uuid references public.org_units(id) on delete restrict,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  target_qty numeric(18,3) not null default 0 check (target_qty >= 0),
  target_value numeric(18,2) not null default 0 check (target_value >= 0),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cycle_id, so_unit_id, sku_id)
);
create index if not exists monthly_targets_dbpoint_cycle_idx on public.monthly_targets(db_point_unit_id, cycle_id);
create index if not exists monthly_targets_so_cycle_idx on public.monthly_targets(so_unit_id, cycle_id);
create index if not exists monthly_targets_cycle_sku_idx on public.monthly_targets(cycle_id, sku_id);

create table if not exists public.work_calendar_days (
  id uuid primary key default gen_random_uuid(),
  so_unit_id uuid not null references public.org_units(id) on delete restrict,
  db_point_unit_id uuid references public.org_units(id) on delete restrict,
  area_unit_id uuid references public.org_units(id) on delete restrict,
  work_date date not null,
  day_status text not null default 'working_day' check (day_status in ('working_day','off_day')),
  note text,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  unique (so_unit_id, work_date)
);
create index if not exists work_calendar_dbpoint_date_idx on public.work_calendar_days(db_point_unit_id, work_date);
create index if not exists work_calendar_so_date_idx on public.work_calendar_days(so_unit_id, work_date);

create table if not exists public.daily_sales_entries (
  id uuid primary key default gen_random_uuid(),
  so_unit_id uuid not null references public.org_units(id) on delete restrict,
  sku_id uuid not null references public.sku_items(id) on delete restrict,
  sales_date date not null,
  sales_qty numeric(18,3) not null default 0 check (sales_qty >= 0),
  sales_value numeric(18,2) not null default 0 check (sales_value >= 0),
  ims_qty numeric(18,3) not null default 0 check (ims_qty >= 0),
  ims_value numeric(18,2) not null default 0 check (ims_value >= 0),
  zone_unit_id uuid references public.org_units(id) on delete restrict,
  region_unit_id uuid references public.org_units(id) on delete restrict,
  area_unit_id uuid references public.org_units(id) on delete restrict,
  db_point_unit_id uuid references public.org_units(id) on delete restrict,
  remarks text,
  entry_status text not null default 'draft' check (entry_status in ('draft','submitted','approved','returned','cancelled')),
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (so_unit_id, sku_id, sales_date)
);
create index if not exists daily_sales_so_date_idx on public.daily_sales_entries(so_unit_id, sales_date);
create index if not exists daily_sales_date_idx on public.daily_sales_entries(sales_date);
create index if not exists daily_sales_zone_date_idx on public.daily_sales_entries(zone_unit_id, sales_date);
create index if not exists daily_sales_region_date_idx on public.daily_sales_entries(region_unit_id, sales_date);
create index if not exists daily_sales_area_date_idx on public.daily_sales_entries(area_unit_id, sales_date);
create index if not exists daily_sales_dbpoint_date_idx on public.daily_sales_entries(db_point_unit_id, sales_date);
create index if not exists daily_sales_sku_date_idx on public.daily_sales_entries(sku_id, sales_date);

create table if not exists public.approval_events (
  id uuid primary key default gen_random_uuid(),
  record_table text not null,
  record_id uuid not null,
  action text not null check (action in ('submitted','approved','returned','cancelled','edited')),
  actor_user_id uuid references auth.users(id),
  note text,
  created_at timestamptz not null default now()
);
create index if not exists approval_events_record_idx on public.approval_events(record_table, record_id, created_at);

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users(id),
  entity_table text not null,
  entity_id text not null,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_entity_idx on public.audit_log(entity_table, entity_id, created_at desc);

-- Recursive scope helper. A scope assignment to any hierarchy node includes that node and descendants.
create or replace function public.org_unit_is_descendant(candidate_id uuid, ancestor_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with recursive tree(id) as (
    select ancestor_id
    union all
    select child.id from public.org_units child join tree parent on child.parent_id = parent.id
  )
  select exists(select 1 from tree where id = candidate_id);
$$;

create or replace function public.can_access_org_unit(target_unit_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.user_scope_assignments a
    where a.user_id = auth.uid()
      and a.is_active
      and (
        a.role = 'system_admin'
        or public.org_unit_is_descendant(target_unit_id, a.org_unit_id)
      )
  );
$$;

-- RLS policies: enable RLS now; policies are deliberately conservative.
alter table public.org_units enable row level security;
alter table public.user_profiles enable row level security;
alter table public.user_scope_assignments enable row level security;
alter table public.sku_items enable row level security;
alter table public.reporting_cycles enable row level security;
alter table public.monthly_targets enable row level security;
alter table public.work_calendar_days enable row level security;
alter table public.daily_sales_entries enable row level security;
alter table public.approval_events enable row level security;
alter table public.audit_log enable row level security;

create policy "active organization readable to authenticated users"
on public.org_units for select to authenticated using (is_active or public.can_access_org_unit(id));
create policy "users read own profile or system admin"
on public.user_profiles for select to authenticated
using (user_id = auth.uid() or exists(select 1 from public.user_scope_assignments a where a.user_id=auth.uid() and a.role='system_admin' and a.is_active));
create policy "users read own assignments"
on public.user_scope_assignments for select to authenticated using (user_id = auth.uid());
create policy "authenticated users read active sku"
on public.sku_items for select to authenticated using (is_active);
create policy "authenticated users read reporting cycles"
on public.reporting_cycles for select to authenticated using (true);
create policy "scoped target read"
on public.monthly_targets for select to authenticated using (public.can_access_org_unit(so_unit_id));
create policy "scoped calendar read"
on public.work_calendar_days for select to authenticated using (public.can_access_org_unit(so_unit_id));
create policy "scoped sales read"
on public.daily_sales_entries for select to authenticated using (public.can_access_org_unit(so_unit_id));
create policy "scoped approval event read"
on public.approval_events for select to authenticated
using (actor_user_id = auth.uid() or exists(select 1 from public.daily_sales_entries d where d.id = approval_events.record_id and public.can_access_org_unit(d.so_unit_id)));
create policy "system admins read audit log"
on public.audit_log for select to authenticated
using (exists(select 1 from public.user_scope_assignments a where a.user_id=auth.uid() and a.role in ('system_admin','national_admin') and a.is_active));

-- This initial migration intentionally does not grant client-side write policies.
-- Add narrowly scoped write/approval policies only after the approval workflow is specified and tested.
