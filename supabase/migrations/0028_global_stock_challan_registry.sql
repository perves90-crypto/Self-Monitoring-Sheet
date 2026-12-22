-- Global challan registry and atomic distributor/SO stock receipt entry.
-- Apply only after explicit database-owner approval and a verified backup.

-- A Distributor login is scoped to exactly one existing DB Point.
alter table public.user_scope_assignments
  drop constraint if exists user_scope_assignments_role_check;
alter table public.user_scope_assignments
  add constraint user_scope_assignments_role_check
  check (role in ('so','distributor','asm','rsm','zone_manager','national_admin','system_admin','admin','division_manager','mis','it'));

alter table public.user_scope_assignments
  drop constraint if exists user_scope_assignments_scope_check;
alter table public.user_scope_assignments
  add constraint user_scope_assignments_scope_check
  check (
    (role in ('system_admin','national_admin','admin','mis','it') and org_unit_id is null)
    or (role not in ('system_admin','national_admin','admin','mis','it') and org_unit_id is not null)
  );

create or replace function public.validate_user_scope_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  assigned_unit_type text;
  expected_unit_type text;
begin
  if new.role in ('system_admin','national_admin','admin','mis','it') then
    if new.org_unit_id is not null then
      raise exception 'Global roles must not have an organization unit';
    end if;
    return new;
  end if;

  expected_unit_type := case new.role
    when 'so' then 'so'
    when 'distributor' then 'db_point'
    when 'asm' then 'asm_area'
    when 'rsm' then 'region'
    when 'division_manager' then 'division'
    when 'zone_manager' then 'zone'
    else null
  end;

  select unit_type into assigned_unit_type
  from public.org_units
  where id = new.org_unit_id and is_active;

  if expected_unit_type is null or assigned_unit_type is distinct from expected_unit_type then
    raise exception 'Role % must be assigned to an active % organization unit',
      new.role, expected_unit_type;
  end if;
  return new;
end;
$$;

-- Include Distributor in the Admin-managed permission matrix.
alter table public.role_permissions
  drop constraint if exists role_permissions_role_key_check;
alter table public.role_permissions
  add constraint role_permissions_role_key_check
  check (role_key in (
    'sales_officer','distributor','asm','rsm','zone_manager','division_manager',
    'national_admin','system_admin','mis'
  ));

-- Server-side permission defaults: a Distributor may only submit stock challans.
create or replace function public.has_role_permission(
  p_module text,
  p_action text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  actor_role text;
  role_key text;
  saved_value text;
begin
  if auth.uid() is null then return false; end if;
  if public.is_team_admin() then return true; end if;

  actor_role := public.sales_entry_actor_role();
  role_key := case actor_role when 'so' then 'sales_officer' else actor_role end;
  if role_key is null then return false; end if;

  select rp.action_permissions #>> array[p_module, p_action]
    into saved_value
  from public.role_permissions rp
  where rp.role_key = role_key;

  if saved_value in ('true','false') then return saved_value = 'true'; end if;

  return case
    when role_key = 'distributor' then
      p_module = 'Lifting Entry' and p_action = 'create'
    when role_key = 'sales_officer' then
      (p_module = 'Daily Sales Report' and p_action in ('create','edit','delete','export','download'))
      or (p_module = 'Lifting Entry' and p_action in ('create','edit'))
      or (p_module in ('Reports','Self Monitoring Analysis') and p_action in ('export','download'))
      or (p_module = 'Settings' and p_action = 'edit')
    when role_key in ('asm','rsm','zone_manager','division_manager') then
      (p_module = 'Daily Sales Report' and p_action in ('create','edit','approve','return','export','download'))
      or (p_module = 'Work Calendar' and p_action = 'edit')
      or (p_module = 'Target & Achievement' and p_action in ('create','edit'))
      or (p_module = 'SKU & Stock' and p_action = 'edit')
      or (p_module = 'Lifting Entry' and p_action in ('create','edit'))
      or (p_module = 'Team Management' and p_action in ('create','edit'))
      or (p_module in ('Reports','Self Monitoring Analysis') and p_action in ('export','download'))
      or (p_module = 'Settings' and p_action = 'edit')
    when role_key in ('national_admin','mis') then
      p_module in ('Reports','Self Monitoring Analysis') and p_action in ('export','download')
    when role_key = 'system_admin' then
      (p_module = 'Team Management' and p_action in ('create','edit','delete'))
      or (p_module = 'Audit Trail' and p_action in ('export','download'))
      or (p_module = 'Settings' and p_action = 'edit')
    else false
  end;
end;
$$;

create table if not exists public.sku_stock_challans (
  id uuid primary key default gen_random_uuid(),
  challan_number text not null,
  challan_number_normalized text not null,
  db_code text not null,
  sales_officer_id text,
  submitted_by uuid not null references auth.users(id) on delete restrict,
  submitted_by_name text not null,
  submitter_role text not null check (submitter_role in ('so','distributor')),
  submitted_at timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now(),
  constraint sku_stock_challans_number_normalized_nonempty check (challan_number_normalized <> '')
);

create unique index if not exists sku_stock_challans_global_number_uidx
  on public.sku_stock_challans(challan_number_normalized);
create index if not exists sku_stock_challans_db_date_idx
  on public.sku_stock_challans(db_code, submitted_at desc);
create index if not exists sku_stock_challans_submitter_idx
  on public.sku_stock_challans(submitted_by, submitted_at desc);

create table if not exists public.sku_stock_challan_items (
  id uuid primary key default gen_random_uuid(),
  challan_id uuid not null references public.sku_stock_challans(id) on delete restrict,
  sku_code text not null references public.sku_items(sku_code) on update cascade on delete restrict,
  quantity numeric(18,3) not null check (quantity > 0),
  line_value numeric(18,2) not null default 0 check (line_value >= 0),
  created_at timestamptz not null default now(),
  constraint sku_stock_challan_items_one_sku unique (challan_id, sku_code)
);

alter table public.sku_stock_challans enable row level security;
alter table public.sku_stock_challan_items enable row level security;

drop policy if exists "users read accessible stock challans" on public.sku_stock_challans;
create policy "users read accessible stock challans"
on public.sku_stock_challans for select to authenticated
using (public.sku_stock_can_access_db_code(db_code));

drop policy if exists "users read accessible stock challan items" on public.sku_stock_challan_items;
create policy "users read accessible stock challan items"
on public.sku_stock_challan_items for select to authenticated
using (
  exists (
    select 1 from public.sku_stock_challans c
    where c.id = challan_id
      and public.sku_stock_can_access_db_code(c.db_code)
  )
);

revoke all on public.sku_stock_challans from anon, authenticated;
revoke all on public.sku_stock_challan_items from anon, authenticated;
grant select on public.sku_stock_challans, public.sku_stock_challan_items to authenticated;

-- Return only duplicate metadata globally; never expose another DB's stock or line items.
create or replace function public.sku_stock_check_challan(p_challan_number text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  normalized_number text;
  found_row record;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  normalized_number := upper(regexp_replace(btrim(coalesce(p_challan_number,'')), '\s+', ' ', 'g'));
  if normalized_number = '' then raise exception 'Challan Number is required'; end if;

  select c.challan_number, c.submitted_at, c.submitted_by_name, c.submitter_role
    into found_row
  from public.sku_stock_challans c
  where c.challan_number_normalized = normalized_number
  limit 1;

  if found_row.challan_number is null then
    return jsonb_build_object('status','available');
  end if;

  return jsonb_build_object(
    'status','duplicate',
    'challan_number',found_row.challan_number,
    'submitted_at',found_row.submitted_at,
    'submitted_by_name',found_row.submitted_by_name,
    'submitter_role',found_row.submitter_role
  );
end;
$$;

-- Load the authenticated user's stock-entry scope from the authoritative hierarchy.
create or replace function public.sku_stock_get_entry_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  actor_role text;
  assigned_unit public.org_units%rowtype;
  db_unit public.org_units%rowtype;
  so_code text;
  so_rows jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;

  select a.role, u
    into actor_role, assigned_unit
  from public.user_scope_assignments a
  join public.org_units u on u.id = a.org_unit_id
  where a.user_id = auth.uid() and a.is_active and a.is_primary
  limit 1;

  if actor_role not in ('so','distributor') then
    raise exception 'Only a Sales Officer or assigned Distributor may submit stock challans';
  end if;

  if actor_role = 'so' then
    if assigned_unit.unit_type <> 'so' then raise exception 'Invalid Sales Officer assignment'; end if;
    so_code := assigned_unit.code;
    select * into db_unit from public.org_units where id = assigned_unit.parent_id and unit_type = 'db_point' and is_active;
  else
    if assigned_unit.unit_type <> 'db_point' then raise exception 'Invalid Distributor assignment'; end if;
    select * into db_unit from public.org_units where id = assigned_unit.id and is_active;
    select coalesce(jsonb_agg(jsonb_build_object('employee_id', so.code, 'name', so.name) order by so.code), '[]'::jsonb)
      into so_rows
    from public.org_units so
    where so.unit_type = 'so' and so.parent_id = db_unit.id and so.is_active;
  end if;

  if db_unit.id is null then raise exception 'Assigned Distributor Point is inactive or missing'; end if;

  return jsonb_build_object(
    'role', actor_role,
    'db_code', db_unit.code,
    'db_name', db_unit.name,
    'sales_officer_id', so_code,
    'sales_officers', coalesce(so_rows,'[]'::jsonb)
  );
end;
$$;

-- Register a challan and update the DB stock snapshot in the same transaction.
-- The unique index is the final concurrency guard: simultaneous duplicate submits cannot both commit.
create or replace function public.sku_stock_submit_challan(
  p_challan_number text,
  p_sales_officer_id text,
  p_items jsonb,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  actor_name text;
  assigned_unit public.org_units%rowtype;
  db_unit public.org_units%rowtype;
  so_code text;
  normalized_number text;
  challan_id uuid;
  duplicate_row record;
  current_snapshot jsonb := '[]'::jsonb;
  next_snapshot jsonb := '[]'::jsonb;
  item jsonb;
  sku_code_value text;
  quantity_value numeric;
  value_value numeric;
  existing_found boolean;
  source_value text;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if not public.has_role_permission('Lifting Entry','create') then
    raise exception 'Permission denied: Lifting Entry / Create';
  end if;

  normalized_number := upper(regexp_replace(btrim(coalesce(p_challan_number,'')), '\s+', ' ', 'g'));
  if normalized_number = '' or length(normalized_number) > 100 then
    raise exception 'Enter a valid Challan Number (maximum 100 characters)';
  end if;

  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 200 then
    raise exception 'Add between 1 and 200 valid SKU lines';
  end if;

  select a.role, u.*
    into actor_role, assigned_unit
  from public.user_scope_assignments a
  join public.org_units u on u.id = a.org_unit_id
  where a.user_id = actor and a.is_active and a.is_primary
  limit 1;

  if actor_role not in ('so','distributor') then
    raise exception 'Only a Sales Officer or assigned Distributor may submit stock challans';
  end if;

  if actor_role = 'so' then
    if assigned_unit.unit_type <> 'so' then raise exception 'Invalid Sales Officer assignment'; end if;
    so_code := assigned_unit.code;
    select * into db_unit from public.org_units where id = assigned_unit.parent_id and unit_type = 'db_point' and is_active;
  else
    if assigned_unit.unit_type <> 'db_point' then raise exception 'Invalid Distributor assignment'; end if;
    select * into db_unit from public.org_units where id = assigned_unit.id and is_active;
    so_code := nullif(btrim(coalesce(p_sales_officer_id,'')),'');
    if so_code is not null and not exists (
      select 1 from public.org_units so
      where so.unit_type='so' and so.code=so_code and so.parent_id=db_unit.id and so.is_active
    ) then
      raise exception 'Selected Sales Officer is not assigned to this Distributor Point';
    end if;
  end if;

  if db_unit.id is null then raise exception 'Assigned Distributor Point is inactive or missing'; end if;
  select display_name into actor_name from public.user_profiles where user_id = actor;
  if nullif(btrim(actor_name),'') is null then actor_name := 'Unknown User'; end if;
  source_value := case actor_role when 'distributor' then 'Distributor Entry' else 'Sales Officer Entry' end;

  if exists (
    select 1 from jsonb_array_elements(p_items) x(value)
    where jsonb_typeof(x.value) is distinct from 'object'
       or nullif(btrim(coalesce(x.value->>'sku_code','')),'') is null
       or coalesce((x.value->>'quantity') ~ '^[0-9]+([.][0-9]+)?$',false) = false
       or case when coalesce((x.value->>'quantity') ~ '^[0-9]+([.][0-9]+)?
  ) then
    raise exception 'Each SKU line requires a valid SKU Code and quantity greater than zero';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) x(value)
    group by upper(btrim(x.value->>'sku_code'))
    having count(*) > 1
  ) then
    raise exception 'A challan cannot contain the same SKU more than once';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) x(value)
    left join public.sku_items s on s.sku_code = upper(btrim(x.value->>'sku_code')) and s.is_active
    where s.sku_code is null
  ) then
    raise exception 'One or more SKU Codes are not active in the central SKU Master';
  end if;

  insert into public.sku_stock_challans(
    challan_number, challan_number_normalized, db_code, sales_officer_id,
    submitted_by, submitted_by_name, submitter_role, note
  )
  values (
    btrim(p_challan_number), normalized_number, db_unit.code, so_code,
    actor, actor_name, actor_role, nullif(btrim(coalesce(p_note,'')),'')
  )
  on conflict (challan_number_normalized) do nothing
  returning id into challan_id;

  if challan_id is null then
    select c.challan_number, c.submitted_at, c.submitted_by_name, c.submitter_role
      into duplicate_row
    from public.sku_stock_challans c
    where c.challan_number_normalized = normalized_number
    limit 1;
    return jsonb_build_object(
      'status','duplicate',
      'challan_number',duplicate_row.challan_number,
      'submitted_at',duplicate_row.submitted_at,
      'submitted_by_name',duplicate_row.submitted_by_name,
      'submitter_role',duplicate_row.submitter_role
    );
  end if;

  for item in select value from jsonb_array_elements(p_items)
  loop
    sku_code_value := upper(btrim(item->>'sku_code'));
    quantity_value := (item->>'quantity')::numeric;
    value_value := coalesce(nullif(item->>'line_value','')::numeric, 0);

    insert into public.sku_stock_challan_items(challan_id, sku_code, quantity, line_value)
    values (challan_id, sku_code_value, quantity_value, value_value);

    select payload into current_snapshot
    from public.sku_stock_documents
    where document_type='db_stock'
      and document_key=upper(btrim(db_unit.code))
      and scope_db_code=upper(btrim(db_unit.code))
    for update;

    if current_snapshot is null then current_snapshot := '[]'::jsonb; end if;
    if jsonb_typeof(current_snapshot) is distinct from 'array' then
      raise exception 'Central DB stock snapshot is invalid; no challan was committed';
    end if;

    select exists (
      select 1 from jsonb_array_elements(current_snapshot) row_data
      where upper(btrim(coalesce(row_data->>'skuCode',''))) = sku_code_value
    ) into existing_found;

    if existing_found then
      select coalesce(jsonb_agg(
        case when upper(btrim(coalesce(row_data->>'skuCode',''))) = sku_code_value then
          row_data || jsonb_build_object(
            'quantity', coalesce(nullif(row_data->>'quantity','')::numeric,0) + quantity_value,
            'liftingQty', coalesce(nullif(row_data->>'liftingQty','')::numeric,0) + quantity_value,
            'liftingValue', coalesce(nullif(row_data->>'liftingValue','')::numeric,0) + value_value,
            'stockValue', coalesce(nullif(row_data->>'stockValue','')::numeric,0) + value_value,
            'updatedAt', now()::text,
            'source', source_value
          )
        else row_data end
      ), '[]'::jsonb)
      into next_snapshot
      from jsonb_array_elements(current_snapshot) row_data;
    else
      next_snapshot := current_snapshot || jsonb_build_array(jsonb_build_object(
        'dbCode', upper(btrim(db_unit.code)),
        'skuCode', sku_code_value,
        'openingQty', 0,
        'liftingQty', quantity_value,
        'liftingValue', value_value,
        'stockValue', value_value,
        'transferInQty', 0,
        'transferOutQty', 0,
        'salesOutQty', 0,
        'quantity', quantity_value,
        'updatedAt', now()::text,
        'source', source_value
      ));
    end if;

    insert into public.sku_stock_documents(
      document_type, document_key, scope_db_code, payload, updated_by, updated_at
    )
    values ('db_stock', upper(btrim(db_unit.code)), upper(btrim(db_unit.code)), next_snapshot, actor, now())
    on conflict (document_type, document_key, scope_db_code)
    do update set payload=excluded.payload, updated_by=excluded.updated_by, updated_at=excluded.updated_at;

    current_snapshot := next_snapshot;
  end loop;

  return jsonb_build_object(
    'status','submitted',
    'challan_id',challan_id,
    'challan_number',btrim(p_challan_number),
    'submitted_at',now(),
    'submitted_by_name',actor_name,
    'submitter_role',actor_role,
    'db_code',db_unit.code
  );
end;
$$;

revoke all on function public.sku_stock_check_challan(text) from public, anon;
revoke all on function public.sku_stock_get_entry_context() from public, anon;
revoke all on function public.sku_stock_submit_challan(text,text,jsonb,text) from public, anon;
grant execute on function public.sku_stock_check_challan(text) to authenticated;
grant execute on function public.sku_stock_get_entry_context() to authenticated;
grant execute on function public.sku_stock_submit_challan(text,text,jsonb,text) to authenticated;

comment on table public.sku_stock_challans is
  'Global unique challan registry for Distributor and Sales Officer stock receipts. A challan and its stock update commit atomically.';
comment on function public.sku_stock_submit_challan(text,text,jsonb,text) is
  'Atomically registers a globally unique challan, records its SKU lines and updates the assigned DB Point stock snapshot. Concurrent duplicate submissions are rejected by a database unique index.';
,false) then (x.value->>'quantity')::numeric <= 0 else true end
  ) then
    raise exception 'Each SKU line requires a valid SKU Code and quantity greater than zero';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) x(value)
    group by upper(btrim(x.value->>'sku_code'))
    having count(*) > 1
  ) then
    raise exception 'A challan cannot contain the same SKU more than once';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) x(value)
    left join public.sku_items s on s.sku_code = upper(btrim(x.value->>'sku_code')) and s.is_active
    where s.sku_code is null
  ) then
    raise exception 'One or more SKU Codes are not active in the central SKU Master';
  end if;

  insert into public.sku_stock_challans(
    challan_number, challan_number_normalized, db_code, sales_officer_id,
    submitted_by, submitted_by_name, submitter_role, note
  )
  values (
    btrim(p_challan_number), normalized_number, db_unit.code, so_code,
    actor, actor_name, actor_role, nullif(btrim(coalesce(p_note,'')),'')
  )
  on conflict (challan_number_normalized) do nothing
  returning id into challan_id;

  if challan_id is null then
    select c.challan_number, c.submitted_at, c.submitted_by_name, c.submitter_role
      into duplicate_row
    from public.sku_stock_challans c
    where c.challan_number_normalized = normalized_number
    limit 1;
    return jsonb_build_object(
      'status','duplicate',
      'challan_number',duplicate_row.challan_number,
      'submitted_at',duplicate_row.submitted_at,
      'submitted_by_name',duplicate_row.submitted_by_name,
      'submitter_role',duplicate_row.submitter_role
    );
  end if;

  for item in select value from jsonb_array_elements(p_items)
  loop
    sku_code_value := upper(btrim(item->>'sku_code'));
    quantity_value := (item->>'quantity')::numeric;

    insert into public.sku_stock_challan_items(challan_id, sku_code, quantity)
    values (challan_id, sku_code_value, quantity_value);

    select payload into current_snapshot
    from public.sku_stock_documents
    where document_type='db_stock'
      and document_key=upper(btrim(db_unit.code))
      and scope_db_code=upper(btrim(db_unit.code))
    for update;

    if current_snapshot is null then current_snapshot := '[]'::jsonb; end if;
    if jsonb_typeof(current_snapshot) is distinct from 'array' then
      raise exception 'Central DB stock snapshot is invalid; no challan was committed';
    end if;

    select exists (
      select 1 from jsonb_array_elements(current_snapshot) row_data
      where upper(btrim(coalesce(row_data->>'skuCode',''))) = sku_code_value
    ) into existing_found;

    if existing_found then
      select coalesce(jsonb_agg(
        case when upper(btrim(coalesce(row_data->>'skuCode',''))) = sku_code_value then
          row_data || jsonb_build_object(
            'quantity', coalesce(nullif(row_data->>'quantity','')::numeric,0) + quantity_value,
            'liftingQty', coalesce(nullif(row_data->>'liftingQty','')::numeric,0) + quantity_value,
            'updatedAt', now()::text,
            'source', source_value
          )
        else row_data end
      ), '[]'::jsonb)
      into next_snapshot
      from jsonb_array_elements(current_snapshot) row_data;
    else
      next_snapshot := current_snapshot || jsonb_build_array(jsonb_build_object(
        'dbCode', upper(btrim(db_unit.code)),
        'skuCode', sku_code_value,
        'openingQty', 0,
        'liftingQty', quantity_value,
        'transferInQty', 0,
        'transferOutQty', 0,
        'salesOutQty', 0,
        'quantity', quantity_value,
        'updatedAt', now()::text,
        'source', source_value
      ));
    end if;

    insert into public.sku_stock_documents(
      document_type, document_key, scope_db_code, payload, updated_by, updated_at
    )
    values ('db_stock', upper(btrim(db_unit.code)), upper(btrim(db_unit.code)), next_snapshot, actor, now())
    on conflict (document_type, document_key, scope_db_code)
    do update set payload=excluded.payload, updated_by=excluded.updated_by, updated_at=excluded.updated_at;

    current_snapshot := next_snapshot;
  end loop;

  return jsonb_build_object(
    'status','submitted',
    'challan_id',challan_id,
    'challan_number',btrim(p_challan_number),
    'submitted_at',now(),
    'submitted_by_name',actor_name,
    'submitter_role',actor_role,
    'db_code',db_unit.code
  );
end;
$$;

revoke all on function public.sku_stock_check_challan(text) from public, anon;
revoke all on function public.sku_stock_get_entry_context() from public, anon;
revoke all on function public.sku_stock_submit_challan(text,text,jsonb,text) from public, anon;
grant execute on function public.sku_stock_check_challan(text) to authenticated;
grant execute on function public.sku_stock_get_entry_context() to authenticated;
grant execute on function public.sku_stock_submit_challan(text,text,jsonb,text) to authenticated;

comment on table public.sku_stock_challans is
  'Global unique challan registry for Distributor and Sales Officer stock receipts. A challan and its stock update commit atomically.';
comment on function public.sku_stock_submit_challan(text,text,jsonb,text) is
  'Atomically registers a globally unique challan, records its SKU lines and updates the assigned DB Point stock snapshot. Concurrent duplicate submissions are rejected by a database unique index.';
