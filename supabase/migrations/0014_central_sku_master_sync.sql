-- Secure, idempotent synchronization of the Admin-maintained local SKU catalogue
-- into the shared SKU master used by the server-side Order & IMS Entry workflow.

create or replace function public.sales_entry_admin_sync_skus(p_skus jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  item jsonb;
  sku_code_value text;
  sku_name_value text;
  synced_count integer := 0;
begin
  if not public.sales_entry_is_admin() then
    raise exception 'Admin permission required to sync the Central SKU Master';
  end if;

  if jsonb_typeof(p_skus) is distinct from 'array' then
    raise exception 'SKU payload must be a JSON array';
  end if;

  if jsonb_array_length(p_skus) = 0 then
    raise exception 'No SKU records were supplied';
  end if;

  for item in select value from jsonb_array_elements(p_skus)
  loop
    sku_code_value := upper(trim(coalesce(item->>'sku_code', '')));
    sku_name_value := trim(coalesce(item->>'sku_name', ''));

    if sku_code_value = '' or sku_name_value = '' then
      raise exception 'Every SKU must include both SKU Code and SKU Name';
    end if;

    insert into public.sku_items (
      sku_code, sku_name, category, sub_category, unit, is_active, updated_at
    )
    values (
      sku_code_value,
      sku_name_value,
      nullif(trim(coalesce(item->>'category', '')), ''),
      nullif(trim(coalesce(item->>'sub_category', '')), ''),
      coalesce(nullif(trim(coalesce(item->>'unit', '')), ''), 'Carton'),
      coalesce((item->>'is_active')::boolean, true),
      now()
    )
    on conflict (sku_code) do update
      set sku_name = excluded.sku_name,
          category = excluded.category,
          sub_category = excluded.sub_category,
          unit = excluded.unit,
          is_active = excluded.is_active,
          updated_at = now();

    synced_count := synced_count + 1;
  end loop;

  return synced_count;
end;
$$;

revoke all on function public.sales_entry_admin_sync_skus(jsonb) from public, anon;
grant execute on function public.sales_entry_admin_sync_skus(jsonb) to authenticated;
