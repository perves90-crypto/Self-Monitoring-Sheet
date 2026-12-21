-- Commit source stock, destination stock and transfer history in one transaction.
-- This closes the gap where the client previously wrote stock balances and history separately.
create or replace function public.sku_stock_commit_transfer(
  p_transfer jsonb,
  p_source_stock jsonb,
  p_destination_stock jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  transfer_id text := nullif(btrim(coalesce(p_transfer->>'id', '')), '');
  from_code text := upper(btrim(coalesce(p_transfer->>'fromDb', '')));
  to_code text := upper(btrim(coalesce(p_transfer->>'toDb', '')));
begin
  if actor is null then
    raise exception 'Authentication required';
  end if;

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

  if jsonb_typeof(p_source_stock) is distinct from 'array'
     or jsonb_typeof(p_destination_stock) is distinct from 'array' then
    raise exception 'Both source and destination stock snapshots must be JSON arrays';
  end if;

  if jsonb_array_length(p_source_stock) = 0 or jsonb_array_length(p_destination_stock) = 0 then
    raise exception 'Source and destination stock snapshots must not be empty';
  end if;

  -- A DB stock snapshot must contain one object per SKU. Reject malformed rows
  -- and duplicate SKU codes before replacing either DB document.
  if exists (
    select 1
    from jsonb_array_elements(p_source_stock) as source_rows(row_data)
    where jsonb_typeof(source_rows.row_data) is distinct from 'object'
  ) or exists (
    select 1
    from jsonb_array_elements(p_destination_stock) as destination_rows(row_data)
    where jsonb_typeof(destination_rows.row_data) is distinct from 'object'
  ) then
    raise exception 'Stock snapshots may contain only JSON objects';
  end if;

  if exists (
    select upper(btrim(coalesce(source_rows.row_data->>'skuCode', '')))
    from jsonb_array_elements(p_source_stock) as source_rows(row_data)
    group by upper(btrim(coalesce(source_rows.row_data->>'skuCode', '')))
    having count(*) > 1
  ) or exists (
    select upper(btrim(coalesce(destination_rows.row_data->>'skuCode', '')))
    from jsonb_array_elements(p_destination_stock) as destination_rows(row_data)
    group by upper(btrim(coalesce(destination_rows.row_data->>'skuCode', '')))
    having count(*) > 1
  ) then
    raise exception 'A stock snapshot cannot contain duplicate SKU codes';
  end if;

  -- Validate both snapshots consistently. Negative numeric quantities are allowed
  -- because they can represent valid existing reconciliation balances.
  if exists (
    select 1
    from jsonb_array_elements(p_source_stock) as source_rows(row_data)
    where upper(btrim(coalesce(source_rows.row_data->>'dbCode', ''))) <> from_code
       or nullif(btrim(coalesce(source_rows.row_data->>'skuCode', '')), '') is null
       or jsonb_typeof(source_rows.row_data->'quantity') not in ('number', 'string')
       or coalesce((source_rows.row_data->>'quantity') ~ '^-?[0-9]+([.][0-9]+)?
  ) or exists (
    select 1
    from jsonb_array_elements(p_destination_stock) as destination_rows(row_data)
    where upper(btrim(coalesce(destination_rows.row_data->>'dbCode', ''))) <> to_code
       or nullif(btrim(coalesce(destination_rows.row_data->>'skuCode', '')), '') is null
       or jsonb_typeof(destination_rows.row_data->'quantity') not in ('number', 'string')
       or coalesce((destination_rows.row_data->>'quantity') ~ '^-?[0-9]+([.][0-9]+)?
  ) then
    raise exception 'Stock snapshot contains an invalid DB code, SKU code or quantity';
  end if;

  insert into public.sku_stock_documents
    (document_type, document_key, scope_db_code, payload, updated_by, updated_at)
  values
    ('db_stock', from_code, from_code, p_source_stock, actor, now()),
    ('db_stock', to_code, to_code, p_destination_stock, actor, now()),
    ('transfer_history', transfer_id || ':' || from_code, from_code, jsonb_build_array(p_transfer), actor, now()),
    ('transfer_history', transfer_id || ':' || to_code, to_code, jsonb_build_array(p_transfer), actor, now())
  on conflict (document_type, document_key, scope_db_code)
  do update set
    payload = excluded.payload,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.sku_stock_commit_transfer(jsonb,jsonb,jsonb) from public, anon;
grant execute on function public.sku_stock_commit_transfer(jsonb,jsonb,jsonb) to authenticated;

comment on function public.sku_stock_commit_transfer(jsonb,jsonb,jsonb) is
  'Atomically commits both DB stock balances and both scoped transfer-history records after validating editor permission and access to both DB Points.';
, false) = false
  ) or exists (
    select 1
    from jsonb_array_elements(p_destination_stock) as row_data
    where upper(btrim(coalesce(row_data->>'dbCode', ''))) <> to_code
       or nullif(btrim(coalesce(row_data->>'skuCode', '')), '') is null
       or jsonb_typeof(row_data->'quantity') not in ('number', 'string')
       or coalesce((row_data->>'quantity') ~ '^-?[0-9]+([.][0-9]+)?$', false) = false
  ) then
    raise exception 'Stock snapshot contains an invalid DB code, SKU code or quantity';
  end if;

  insert into public.sku_stock_documents
    (document_type, document_key, scope_db_code, payload, updated_by, updated_at)
  values
    ('db_stock', from_code, from_code, p_source_stock, actor, now()),
    ('db_stock', to_code, to_code, p_destination_stock, actor, now()),
    ('transfer_history', transfer_id || ':' || from_code, from_code, jsonb_build_array(p_transfer), actor, now()),
    ('transfer_history', transfer_id || ':' || to_code, to_code, jsonb_build_array(p_transfer), actor, now())
  on conflict (document_type, document_key, scope_db_code)
  do update set
    payload = excluded.payload,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.sku_stock_commit_transfer(jsonb,jsonb,jsonb) from public, anon;
grant execute on function public.sku_stock_commit_transfer(jsonb,jsonb,jsonb) to authenticated;

comment on function public.sku_stock_commit_transfer(jsonb,jsonb,jsonb) is
  'Atomically commits both DB stock balances and both scoped transfer-history records after validating editor permission and access to both DB Points.';
, false) = false
  ) then
    raise exception 'Stock snapshot contains an invalid DB code, SKU code or quantity';
  end if;

  insert into public.sku_stock_documents
    (document_type, document_key, scope_db_code, payload, updated_by, updated_at)
  values
    ('db_stock', from_code, from_code, p_source_stock, actor, now()),
    ('db_stock', to_code, to_code, p_destination_stock, actor, now()),
    ('transfer_history', transfer_id || ':' || from_code, from_code, jsonb_build_array(p_transfer), actor, now()),
    ('transfer_history', transfer_id || ':' || to_code, to_code, jsonb_build_array(p_transfer), actor, now())
  on conflict (document_type, document_key, scope_db_code)
  do update set
    payload = excluded.payload,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.sku_stock_commit_transfer(jsonb,jsonb,jsonb) from public, anon;
grant execute on function public.sku_stock_commit_transfer(jsonb,jsonb,jsonb) to authenticated;

comment on function public.sku_stock_commit_transfer(jsonb,jsonb,jsonb) is
  'Atomically commits both DB stock balances and both scoped transfer-history records after validating editor permission and access to both DB Points.';
, false) = false
  ) or exists (
    select 1
    from jsonb_array_elements(p_destination_stock) as row_data
    where upper(btrim(coalesce(row_data->>'dbCode', ''))) <> to_code
       or nullif(btrim(coalesce(row_data->>'skuCode', '')), '') is null
       or jsonb_typeof(row_data->'quantity') not in ('number', 'string')
       or coalesce((row_data->>'quantity') ~ '^-?[0-9]+([.][0-9]+)?$', false) = false
  ) then
    raise exception 'Stock snapshot contains an invalid DB code, SKU code or quantity';
  end if;

  insert into public.sku_stock_documents
    (document_type, document_key, scope_db_code, payload, updated_by, updated_at)
  values
    ('db_stock', from_code, from_code, p_source_stock, actor, now()),
    ('db_stock', to_code, to_code, p_destination_stock, actor, now()),
    ('transfer_history', transfer_id || ':' || from_code, from_code, jsonb_build_array(p_transfer), actor, now()),
    ('transfer_history', transfer_id || ':' || to_code, to_code, jsonb_build_array(p_transfer), actor, now())
  on conflict (document_type, document_key, scope_db_code)
  do update set
    payload = excluded.payload,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.sku_stock_commit_transfer(jsonb,jsonb,jsonb) from public, anon;
grant execute on function public.sku_stock_commit_transfer(jsonb,jsonb,jsonb) to authenticated;

comment on function public.sku_stock_commit_transfer(jsonb,jsonb,jsonb) is
  'Atomically commits both DB stock balances and both scoped transfer-history records after validating editor permission and access to both DB Points.';
