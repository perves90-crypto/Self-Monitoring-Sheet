-- Phase 33: exact migration security and isolated atomic import smoke test.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_setting('server_version_num')::integer < 170000 THEN RAISE EXCEPTION 'PostgreSQL 17 required'; END IF;
END $$;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.companies(id uuid primary key,is_active boolean not null);
CREATE TABLE public.concerns(id uuid primary key,company_id uuid not null,is_active boolean not null,unique(id,company_id));
CREATE TABLE public.user_concern_memberships(user_id uuid not null,company_id uuid not null,concern_id uuid not null,is_active boolean not null,primary key(user_id,company_id,concern_id));
CREATE TABLE public.org_units(id uuid primary key,unit_type text not null,code text not null,name text not null,is_active boolean not null);
CREATE TABLE public.user_profiles(user_id uuid primary key,employee_code text,display_name text,is_active boolean not null);
CREATE TABLE public.supply_chain_locations(
 id uuid primary key default gen_random_uuid(),location_type text not null,location_code text not null,location_name text not null,
 org_unit_id uuid,parent_location_id uuid,is_active boolean not null default true,company_id uuid not null,concern_id uuid not null,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
CREATE TABLE public.supply_chain_role_assignments(
 id uuid primary key default gen_random_uuid(),user_id uuid not null,role_key text not null,org_unit_id uuid,location_id uuid,
 is_primary boolean not null default true,is_active boolean not null default true,company_id uuid not null,concern_id uuid not null,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
CREATE FUNCTION public.supply_chain_has_active_concern_membership(uuid,uuid,uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.user_concern_memberships m JOIN public.companies c ON c.id=m.company_id AND c.is_active
 JOIN public.concerns n ON n.id=m.concern_id AND n.company_id=m.company_id AND n.is_active
 WHERE m.user_id=$1 AND m.company_id=$2 AND m.concern_id=$3 AND m.is_active)
$$;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;

\i supabase/migrations/20261225050000_phase33_secure_supply_chain_master_import.sql

DO $$
DECLARE v_config text[];
BEGIN
 IF NOT has_function_privilege('authenticated','public.supply_chain_master_import_preflight(uuid,uuid,jsonb)','EXECUTE')
   OR has_function_privilege('anon','public.supply_chain_master_import_preflight(uuid,uuid,jsonb)','EXECUTE')
   OR EXISTS (SELECT 1 FROM pg_proc p, LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid='public.supply_chain_master_import_preflight(uuid,uuid,jsonb)'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE') THEN
   RAISE EXCEPTION 'Preflight RPC ACL incorrect';
 END IF;
 IF NOT has_function_privilege('authenticated','public.supply_chain_master_import_commit(uuid,uuid,jsonb,text)','EXECUTE')
   OR has_function_privilege('anon','public.supply_chain_master_import_commit(uuid,uuid,jsonb,text)','EXECUTE')
   OR EXISTS (SELECT 1 FROM pg_proc p, LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid='public.supply_chain_master_import_commit(uuid,uuid,jsonb,text)'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE') THEN
   RAISE EXCEPTION 'Commit RPC ACL incorrect';
 END IF;
 SELECT proconfig INTO v_config FROM pg_proc WHERE oid='public.supply_chain_master_import_commit(uuid,uuid,jsonb,text)'::regprocedure;
 IF v_config IS NULL OR NOT ('search_path=pg_catalog, public'=ANY(v_config)) THEN RAISE EXCEPTION 'Commit search_path not pinned'; END IF;
 IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.supply_chain_master_import_runs'::regclass) THEN RAISE EXCEPTION 'Import run RLS disabled'; END IF;
 IF has_table_privilege('authenticated','public.supply_chain_master_import_runs','SELECT') THEN RAISE EXCEPTION 'Import run table directly readable'; END IF;
END $$;

INSERT INTO public.companies VALUES('10000000-0000-0000-0000-000000000001',true);
INSERT INTO public.concerns VALUES('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',true);
INSERT INTO public.user_profiles VALUES
 ('30000000-0000-0000-0000-000000000001','ADMIN-1','Import Admin',true),
 ('30000000-0000-0000-0000-000000000002','EMP-1','Test Employee',true);
INSERT INTO public.user_concern_memberships VALUES
 ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',true),
 ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',true);
INSERT INTO public.org_units VALUES('40000000-0000-0000-0000-000000000001','area','AREA-1','Area One',true),
 ('40000000-0000-0000-0000-000000000002','db_point_area','DBPA-1','DB Point Area One',true);
INSERT INTO public.supply_chain_role_assignments(user_id,role_key,company_id,concern_id)
VALUES('30000000-0000-0000-0000-000000000001','admin_department','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001');

SET request.jwt.claim.sub='30000000-0000-0000-0000-000000000001';
DO $$
DECLARE v_payload jsonb; v_result jsonb; v_again jsonb;
BEGIN
 v_payload:=jsonb_build_object(
 'depots',jsonb_build_array(
  jsonb_build_object('code','DEP-JSR','name','Jashore Central Depot'),
  jsonb_build_object('code','DEP-MYM','name','Mymensingh Central Depot'),
  jsonb_build_object('code','DEP-CTG','name','Chittagong Central Depot'),
  jsonb_build_object('code','DEP-BOG','name','Bogura Central Depot'),
  jsonb_build_object('code','DEP-FAR','name','Faridpur Central Depot'),
  jsonb_build_object('code','DEP-RNG','name','Rangpur Central Depot'),
  jsonb_build_object('code','DEP-DHK','name','Dhaka Warehouse Central Depot')),
 'factories',jsonb_build_array(jsonb_build_object('code','FAC-1','name','Factory One')),
 'distributors',jsonb_build_array(jsonb_build_object('code','DB-1','name','Distributor One','depot_code','DEP-JSR','db_point_area','DB Point Area One','db_id','DBID-1','address','Address','mobile_number','01000000000','login_id','LOGIN-1')),
 'assignments',jsonb_build_array(jsonb_build_object('employee_id','EMP-1','role','asm','org_unit_type','area','org_unit_code','AREA-1','primary',true,'active',true)));
 v_result:=public.supply_chain_master_import_preflight('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',v_payload);
 IF NOT coalesce((v_result->>'valid')::boolean,false) THEN RAISE EXCEPTION 'Valid test payload rejected: %',v_result; END IF;
 v_result:=public.supply_chain_master_import_commit('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',v_payload,'phase33-test-key-0001');
 IF NOT coalesce((v_result->>'success')::boolean,false) THEN RAISE EXCEPTION 'Commit did not succeed: %',v_result; END IF;
 v_again:=public.supply_chain_master_import_commit('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',v_payload,'phase33-test-key-0001');
 IF v_again<>v_result THEN RAISE EXCEPTION 'Idempotent retry did not return original result'; END IF;
 IF (SELECT count(*) FROM public.supply_chain_locations WHERE company_id='10000000-0000-0000-0000-000000000001')<>9 THEN RAISE EXCEPTION 'Expected 7 depots, 1 factory, 1 distributor'; END IF;
 IF (SELECT parent_location_id FROM public.supply_chain_locations WHERE location_type='distributor' AND location_code='DB-1')
    IS DISTINCT FROM (SELECT id FROM public.supply_chain_locations WHERE location_type='depot' AND location_code='DEP-JSR') THEN
   RAISE EXCEPTION 'Distributor default Depot mapping incorrect';
 END IF;
END $$;
RESET request.jwt.claim.sub;
