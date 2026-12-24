-- Phase 33 catalog/security regression tests. Run after the migration in the disposable PostgreSQL harness.
do $$
declare
  v_def text;
begin
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='supply_chain_locations' and column_name='metadata' and is_nullable='NO') then
    raise exception 'Phase33: location metadata column missing or nullable';
  end if;
  if not exists(select 1 from pg_indexes where schemaname='public' and indexname='supply_chain_locations_tenant_type_code_uidx') then
    raise exception 'Phase33: tenant location code uniqueness index missing';
  end if;
  if not exists(select 1 from pg_class where oid='public.supply_chain_master_import_runs'::regclass and relrowsecurity) then
    raise exception 'Phase33: import run table RLS is not enabled';
  end if;
  if has_table_privilege('authenticated','public.supply_chain_master_import_runs','SELECT')
     or has_table_privilege('authenticated','public.supply_chain_master_import_runs','INSERT')
     or has_table_privilege('anon','public.supply_chain_master_import_runs','SELECT') then
    raise exception 'Phase33: import run table is directly accessible';
  end if;
  if not has_function_privilege('authenticated','public.supply_chain_master_import_preflight(uuid,uuid,jsonb)','EXECUTE')
     or has_function_privilege('anon','public.supply_chain_master_import_preflight(uuid,uuid,jsonb)','EXECUTE')
     or has_function_privilege('public','public.supply_chain_master_import_preflight(uuid,uuid,jsonb)','EXECUTE') then
    raise exception 'Phase33: preflight RPC ACL mismatch';
  end if;
  if not has_function_privilege('authenticated','public.supply_chain_master_import_commit(uuid,uuid,jsonb,text)','EXECUTE')
     or has_function_privilege('anon','public.supply_chain_master_import_commit(uuid,uuid,jsonb,text)','EXECUTE')
     or has_function_privilege('public','public.supply_chain_master_import_commit(uuid,uuid,jsonb,text)','EXECUTE') then
    raise exception 'Phase33: commit RPC ACL mismatch';
  end if;
  select proconfig::text into v_def from pg_proc where oid='public.supply_chain_master_import_commit(uuid,uuid,jsonb,text)'::regprocedure;
  if v_def is null or position('search_path=pg_catalog, public' in v_def)=0 then
    raise exception 'Phase33: commit RPC search_path is not pinned';
  end if;
  select proconfig::text into v_def from pg_proc where oid='public.supply_chain_master_import_preflight(uuid,uuid,jsonb)'::regprocedure;
  if v_def is null or position('search_path=pg_catalog, public' in v_def)=0 then
    raise exception 'Phase33: preflight RPC search_path is not pinned';
  end if;
end
$$;
