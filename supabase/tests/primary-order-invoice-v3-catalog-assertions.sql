-- PRIMARY ORDER / INVOICE V3 — POST-APPLY CATALOG ASSERTIONS
-- Run ONLY after applying the exact V3 draft to a disposable PostgreSQL database.
-- Read-only: this script performs catalog SELECTs and raises an exception on failure.
-- It does not create fixtures, alter data, or modify schema.
-- Expected V3 blob SHA at authoring time: c8dfc9dc0bf8adc7bb2d138aea85261d7072e7e9

do $$
declare
  expected_tables text[] := array[
    'primary_orders','primary_order_idempotency','primary_order_lines',
    'primary_order_events','primary_invoices','primary_invoice_lines',
    'primary_invoice_events'
  ];
  expected_functions text[] := array[
    'primary_document_event_immutable','primary_order_snapshot_guard',
    'primary_invoice_snapshot_guard','primary_document_line_immutable',
    'primary_invoice_status_freeze','primary_order_idempotency_guard'
  ];
  expected_triggers text[] := array[
    'trg_primary_order_events_immutable','trg_primary_invoice_events_immutable',
    'trg_primary_order_snapshot_guard','trg_primary_invoice_snapshot_guard',
    'trg_primary_order_lines_immutable','trg_primary_invoice_lines_immutable',
    'trg_primary_invoice_status_freeze','trg_primary_order_idempotency_guard'
  ];
  expected_constraints text[] := array[
    'primary_orders_concern_company_fk','primary_orders_concern_number_uq',
    'primary_orders_composite_identity_uq','primary_orders_location_identity_uq',
    'primary_orders_submitter_identity_uq','primary_orders_vat_provenance_ck',
    'primary_orders_id_company_concern_uq',
    'primary_order_idempotency_concern_company_fk','primary_order_idempotency_identity_uq',
    'primary_order_idempotency_result_fk','primary_order_idempotency_state_ck',
    'primary_order_lines_order_fk','primary_order_lines_order_sku_uq',
    'primary_order_lines_composite_identity_uq','primary_order_events_order_fk',
    'primary_invoices_concern_company_fk','primary_invoices_order_tenant_distributor_fk',
    'primary_invoices_concern_number_uq','primary_invoices_composite_identity_uq',
    'primary_invoices_order_location_identity_uq','primary_invoices_approval_consistency_ck',
    'primary_invoices_vat_provenance_ck','primary_invoice_lines_invoice_fk',
    'primary_invoice_lines_order_line_fk','primary_invoice_lines_invoice_sku_uq',
    'primary_invoice_events_invoice_fk'
  ];
  missing text[];
  t text;
  role_name text;
begin
  select array_agg(x) into missing
  from unnest(expected_tables) x
  where to_regclass('public.' || x) is null;
  if missing is not null then
    raise exception 'Missing Primary tables: %', missing;
  end if;

  if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname = any(expected_tables) and c.relkind='r') <> 7 then
    raise exception 'Expected exactly seven ordinary Primary tables';
  end if;

  select array_agg(c.relname) into missing
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname = any(expected_tables)
    and (c.relrowsecurity is not true);
  if missing is not null then raise exception 'RLS not enabled: %', missing; end if;

  select array_agg(x) into missing
  from unnest(expected_functions) x
  where to_regprocedure('public.' || x || '()') is null;
  if missing is not null then raise exception 'Missing trigger functions: %', missing; end if;

  select array_agg(x) into missing
  from unnest(expected_triggers) x
  where not exists (
    select 1 from pg_trigger tr
    join pg_class c on c.oid=tr.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and tr.tgname=x and not tr.tgisinternal
  );
  if missing is not null then raise exception 'Missing expected triggers: %', missing; end if;

  select array_agg(x) into missing
  from unnest(expected_constraints) x
  where not exists (
    select 1 from pg_constraint con
    join pg_class c on c.oid=con.conrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and con.conname=x
  );
  if missing is not null then raise exception 'Missing expected constraints: %', missing; end if;

  -- No PUBLIC table privileges may be present on these Primary tables.
  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    where n.nspname='public' and c.relname = any(expected_tables)
      and a.grantee=0
  ) then
    raise exception 'PUBLIC has table privileges on a Primary table';
  end if;

  -- Supabase roles may not exist in vanilla PostgreSQL; test them only when present.
  foreach role_name in array array['anon','authenticated'] loop
    if exists (select 1 from pg_roles where rolname=role_name) then
      if exists (
        select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname = any(expected_tables)
          and (
            has_table_privilege(role_name, c.oid, 'SELECT')
            or has_table_privilege(role_name, c.oid, 'INSERT')
            or has_table_privilege(role_name, c.oid, 'UPDATE')
            or has_table_privilege(role_name, c.oid, 'DELETE')
          )
      ) then raise exception 'Role % has direct table privileges on Primary tables', role_name; end if;
    end if;
  end loop;

  -- Ensure all six trigger functions are not executable by PUBLIC/anon/authenticated.
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where n.nspname='public' and p.proname = any(expected_functions)
      and a.grantee=0 and a.privilege_type='EXECUTE'
  ) then raise exception 'PUBLIC can execute a Primary trigger function'; end if;

  foreach role_name in array array['anon','authenticated'] loop
    if exists (select 1 from pg_roles where rolname=role_name) then
      if exists (
        select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname = any(expected_functions)
          and has_function_privilege(role_name, p.oid, 'EXECUTE')
      ) then raise exception 'Role % can execute a Primary trigger function', role_name; end if;
    end if;
  end loop;

  raise notice 'PASS: Primary V3 catalog, RLS, expected constraints/triggers and direct privilege assertions';
end
$$;
