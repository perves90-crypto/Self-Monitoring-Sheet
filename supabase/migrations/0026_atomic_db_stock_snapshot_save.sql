-- Save every DB-wise stock snapshot from one import/lifting/reconciliation update
-- in a single PostgreSQL transaction. Negative balances remain valid.
create or replace function public.sku_stock_save_db_stock(p_rows jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  db_code_value text;
  scoped_rows jsonb;
begin
  if actor is null then
    raise exception 'Authentication required';
  end if;

  if not public.sku_stock_can_edit() then
    raise exception 'SKU & Stock edit permission required';
  end if;

  if jsonb_typeof(p_rows) is distinct from 'array'
     or jsonb_array_length(p_rows) = 0 then
    raise exception 'DB stock payload must be a non-empty JSON array';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_rows) as supplied(row_data)
    where jsonb_typeof(supplied.row_data) is distinct from 'object'
  ) then
    raise exception 'DB stock rows must be JSON objects';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_rows) as supplied(row_data)
    where nullif(btrim(coalesce(supplied.row_data->>'dbCode', '')), '') is null
       or nullif(btrim(coalesce(supplied.row_data->>'skuCode', '')), '') is null
       or jsonb_typeof(supplied.row_data->'quantity') not in ('number', 'string')
       or coalesce((supplied.row_data->>'quantity') ~ '^-?[0-9]+([.][0-9]+)?$', false) = false
  ) then
    raise exception 'Every DB stock row requires a DB Code, SKU Code and valid numeric quantity';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_rows) as supplied(row_data)
    group by upper(btrim(supplied.row_data->>'dbCode')),
             upper(btrim(supplied.row_data->>'skuCode'))
    having count(*) > 1
  ) then
    raise exception 'A DB stock snapshot cannot contain duplicate DB Code and SKU Code pairs';
  end if;

  for db_code_value in
    select distinct upper(btrim(supplied.row_data->>'dbCode'))
    from jsonb_array_elements(p_rows) as supplied(row_data)
    order by 1
  loop
    if not public.sku_stock_can_access_db_code(db_code_value) then
      raise exception 'You do not have access to DB Point %', db_code_value;
    end if;

    select jsonb_agg(supplied.row_data order by upper(btrim(supplied.row_data->>'skuCode')))
      into scoped_rows
    from jsonb_array_elements(p_rows) as supplied(row_data)
    where upper(btrim(supplied.row_data->>'dbCode')) = db_code_value;

    insert into public.sku_stock_documents
      (document_type, document_key, scope_db_code, payload, updated_by, updated_at)
    values
      ('db_stock', db_code_value, db_code_value, scoped_rows, actor, now())
    on conflict (document_type, document_key, scope_db_code)
    do update set
      payload = excluded.payload,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at;
  end loop;
end;
$$;

revoke all on function public.sku_stock_save_db_stock(jsonb) from public, anon;
grant execute on function public.sku_stock_save_db_stock(jsonb) to authenticated;

comment on function public.sku_stock_save_db_stock(jsonb) is
  'Atomically replaces all supplied DB-scoped stock snapshots after validating editor permission, DB access, row shape, unique SKU keys and numeric balances. Negative balances are intentionally allowed.';
