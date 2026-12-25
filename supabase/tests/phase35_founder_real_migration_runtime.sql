-- Phase 35: execute the real Founder migrations on top of the real Phase 31C/31D/33 prerequisites.
-- Disposable PostgreSQL 17 only. No Production credentials or data are used.
\set ON_ERROR_STOP on

-- Reuse the Phase 31C integration fixture: it creates realistic tenant-aware demand RPCs
-- and applies the exact Phase 31C migration, including the 14-argument submit function.
\ir phase31c_tenant_bound_demand_rpcs.sql

-- Minimal Supabase Storage surface required by the exact Phase 31D migration.
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(
 id text primary key,name text not null,public boolean not null,
 file_size_limit bigint,allowed_mime_types text[]
);
CREATE TABLE storage.objects(
 id bigint generated always as identity primary key,bucket_id text not null,name text not null,owner_id uuid
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION storage.foldername(p_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog
AS $$ SELECT CASE WHEN position('/' in p_name)>0
 THEN string_to_array(regexp_replace(p_name,'/[^/]*$',''),'/') ELSE ARRAY[]::text[] END $$;
CREATE FUNCTION storage.filename(p_name text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog
AS $$ SELECT split_part(p_name,'/',array_length(string_to_array(p_name,'/'),1)) $$;
GRANT USAGE ON SCHEMA storage TO authenticated;
GRANT EXECUTE ON FUNCTION storage.foldername(text),storage.filename(text) TO authenticated;
GRANT SELECT,INSERT,DELETE ON storage.objects TO authenticated;
GRANT USAGE,SELECT ON SEQUENCE storage.objects_id_seq TO authenticated;

-- Bring the Phase 31C minimal fixture up to the exact Phase 31D/33/Founder prerequisites.
ALTER TABLE public.user_profiles
 ADD COLUMN phone text,
 ADD COLUMN is_active boolean NOT NULL DEFAULT true,
 ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.org_units
 ADD COLUMN unit_type text NOT NULL DEFAULT 'area',
 ADD COLUMN code text NOT NULL DEFAULT 'AREA-TEST',
 ADD COLUMN name text NOT NULL DEFAULT 'Test Area',
 ADD COLUMN is_active boolean NOT NULL DEFAULT true;
CREATE TABLE public.user_scope_assignments(
 id bigint generated always as identity primary key,
 user_id uuid not null,role text not null,is_active boolean not null default true,
 is_primary boolean not null default true
);

-- Phase 31B's demand-read helper is a prerequisite for Phase 31D's private proof policy.
-- Keep this fixture helper tenant-bound and fail-closed: only the assigned reviewer with
-- active Company/Concern membership can read a linked demand proof in this minimal harness.
CREATE FUNCTION public.supply_chain_can_view_demand(p_demand_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public
AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
   SELECT 1
   FROM public.supply_chain_demands d
   WHERE d.id=p_demand_id
     AND d.assigned_user_id=auth.uid()
     AND public.supply_chain_has_active_concern_membership(
       auth.uid(),d.company_id,d.concern_id
     )
 )
$$;
REVOKE ALL ON FUNCTION public.supply_chain_can_view_demand(uuid) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.supply_chain_can_view_demand(uuid) TO authenticated,service_role;

-- Apply exact Phase 31D frontend support migration against Phase 31C RPCs/tables.
\ir ../migrations/20261224235900_phase31d_supply_chain_frontend_support.sql

-- Apply exact Phase 33 import migration and retain its real dynamic role guard.
\ir ../migrations/20261225050000_phase33_secure_supply_chain_master_import.sql

-- Seed the exact Founder identity in the existing test Concern. Existing Phase 31C
-- fixtures use this Company/Concern and the Founder has no Supply Chain role assignment.
INSERT INTO public.user_profiles(user_id,employee_code,display_name,is_active,phone)
VALUES('97dce10f-3eea-4300-8d13-e849a5d9e3e0','3308329','Founder Runtime Fixture',true,NULL);
INSERT INTO public.user_concern_memberships(user_id,company_id,concern_id,is_active)
VALUES(
 '97dce10f-3eea-4300-8d13-e849a5d9e3e0',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
 'aaaaaaaa-0000-4000-8000-000000000001',true
);

-- Seed an unrelated system_admin-like account. It must not receive Founder bypass.
INSERT INTO public.user_profiles(user_id,employee_code,display_name,is_active,phone)
VALUES('97dce10f-3eea-4300-8d13-e849a5d9e3e1','SYS-ADMIN-OTHER','Other System Admin',true,NULL);
INSERT INTO public.user_concern_memberships(user_id,company_id,concern_id,is_active)
VALUES(
 '97dce10f-3eea-4300-8d13-e849a5d9e3e1',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
 'aaaaaaaa-0000-4000-8000-000000000001',true
);

-- Execute the exact three Founder migrations in production order.
\ir ../migrations/20261225120000_founder_system_owner_permissions.sql
\ir ../migrations/20261225150000_founder_supply_chain_workflow_access.sql
\ir ../migrations/20261225170000_founder_depot_inventory_read_access.sql

-- Verify immutable identity binding, tenant boundary, role separation and read-only inventory scope.
SELECT set_config('request.jwt.claim.sub','97dce10f-3eea-4300-8d13-e849a5d9e3e0',false);
DO $$
DECLARE v_depot uuid;
BEGIN
 IF NOT public.is_founder_system_owner() THEN
   RAISE EXCEPTION 'Exact active Founder identity was not recognized';
 END IF;
 IF (SELECT employee_code FROM public.user_profiles WHERE user_id=auth.uid())<>'3308329'
   OR (SELECT phone FROM public.user_profiles WHERE user_id=auth.uid())<>'01720333978' THEN
   RAISE EXCEPTION 'Founder migration changed or failed to bind the required identity';
 END IF;
 IF public.supply_chain_actor_role(
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001'
 )<>'system_owner' THEN
   RAISE EXCEPTION 'Founder did not receive tenant-bound System Owner actor role';
 END IF;
 IF NOT public.supply_chain_has_active_primary_assignment(
   auth.uid(),'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001'
 ) THEN
   RAISE EXCEPTION 'Founder tenant-bound primary-assignment bypass failed';
 END IF;
 SELECT id INTO v_depot FROM public.supply_chain_locations
 WHERE location_type='depot' AND company_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
   AND concern_id='aaaaaaaa-0000-4000-8000-000000000001' LIMIT 1;
 IF v_depot IS NULL OR NOT public.supply_chain_can_view_depot_inventory(v_depot) THEN
   RAISE EXCEPTION 'Founder cannot read a Depot in the active Concern';
 END IF;
 IF public.supply_chain_can_view_depot_inventory(
   (SELECT id FROM public.supply_chain_locations WHERE location_type='depot'
    AND concern_id='cccccccc-0000-4000-8000-000000000001' LIMIT 1)
 ) THEN
   RAISE EXCEPTION 'Founder read access leaked into a Concern without active membership';
 END IF;
END $$;

SELECT set_config('request.jwt.claim.sub','97dce10f-3eea-4300-8d13-e849a5d9e3e1',false);
DO $$ BEGIN
 IF public.is_founder_system_owner() THEN
   RAISE EXCEPTION 'Another active account was incorrectly granted Founder identity';
 END IF;
 IF public.supply_chain_actor_role(
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001'
 )='system_owner' THEN
   RAISE EXCEPTION 'Other account received Founder Supply Chain role';
 END IF;
END $$;

-- Confirm the dynamic patches were applied to real function definitions, not stubs.
DO $$
DECLARE v_submit text; v_preflight text; v_lookup text; v_recipients text;
BEGIN
 SELECT pg_get_functiondef('public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text,uuid,uuid)'::regprocedure) INTO v_submit;
 SELECT pg_get_functiondef('public.supply_chain_master_import_preflight(uuid,uuid,jsonb)'::regprocedure) INTO v_preflight;
 SELECT pg_get_functiondef('public.supply_chain_list_demand_entry_locations(uuid,uuid,text,uuid)'::regprocedure) INTO v_lookup;
 SELECT pg_get_functiondef('public.supply_chain_list_demand_recipients(uuid,text)'::regprocedure) INTO v_recipients;
 IF position('public.is_founder_system_owner()' in v_submit)=0
   OR position('public.is_founder_system_owner()' in v_preflight)=0
   OR position('public.is_founder_system_owner()' in v_lookup)=0
   OR position('public.is_founder_system_owner()' in v_recipients)=0 THEN
   RAISE EXCEPTION 'One or more Founder dynamic function patches were not applied';
 END IF;
 IF has_table_privilege('authenticated','public.supply_chain_master_import_runs','SELECT') THEN
   RAISE EXCEPTION 'Founder runtime test accidentally exposed import-run table directly';
 END IF;
END $$;

\echo 'PASS: Phase 35 executed the exact Founder identity, workflow and Depot read migrations after real Phase 31C/31D/33 prerequisites.'
