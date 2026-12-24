-- Phase 31D: disposable PostgreSQL 17 test for tenant-scoped entry options and private proof storage.
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_setting('server_version_num')::integer < 170000 THEN
    RAISE EXCEPTION 'PostgreSQL 17 required';
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;

CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;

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

CREATE TABLE public.companies(id uuid primary key,is_active boolean not null);
CREATE TABLE public.concerns(id uuid primary key,company_id uuid not null,is_active boolean not null,unique(id,company_id));
CREATE TABLE public.user_concern_memberships(
  user_id uuid not null,company_id uuid not null,concern_id uuid not null,is_active boolean not null,
  primary key(user_id,concern_id),foreign key(concern_id,company_id) references public.concerns(id,company_id)
);
CREATE TABLE public.org_units(id uuid primary key);
CREATE FUNCTION public.org_unit_is_descendant(uuid,uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT $1=$2 $$;
CREATE TABLE public.user_profiles(user_id uuid primary key,display_name text,employee_code text);
CREATE TABLE public.supply_chain_locations(
  id uuid primary key,location_type text not null,location_code text not null,location_name text not null,
  org_unit_id uuid,parent_location_id uuid,is_active boolean not null,
  company_id uuid not null,concern_id uuid not null
);
CREATE TABLE public.supply_chain_role_assignments(
  id uuid primary key,user_id uuid not null,role_key text not null,org_unit_id uuid,location_id uuid,
  company_id uuid not null,concern_id uuid not null,is_primary boolean not null,is_active boolean not null,
  created_at timestamptz not null default now()
);
CREATE TABLE public.supply_chain_demands(
  id uuid primary key,company_id uuid not null,concern_id uuid not null,
  distributor_location_id uuid not null,depot_location_id uuid,
  submitted_by uuid not null,assigned_user_id uuid not null,
  deposit_proof_path text,bank_name text not null default '',bank_branch text not null default '',
  deposit_date date not null default current_date,deposit_amount numeric not null default 1,
  deposit_reference text not null default '',remarks text not null default ''
);
GRANT SELECT ON public.supply_chain_demands TO authenticated;

CREATE OR REPLACE FUNCTION public.supply_chain_has_active_concern_membership(
  p_user_id uuid,p_company_id uuid,p_concern_id uuid
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.user_concern_memberships m
    JOIN public.companies c ON c.id=m.company_id AND c.is_active
    JOIN public.concerns n ON n.id=m.concern_id AND n.company_id=m.company_id AND n.is_active
    WHERE m.user_id=p_user_id AND m.company_id=p_company_id
      AND m.concern_id=p_concern_id AND m.is_active
  );
$$;
CREATE OR REPLACE FUNCTION public.supply_chain_can_view_demand(p_demand_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT EXISTS(SELECT 1 FROM public.supply_chain_demands d
    WHERE d.id=p_demand_id
      AND public.supply_chain_has_active_concern_membership(auth.uid(),d.company_id,d.concern_id)
      AND (d.submitted_by=auth.uid() OR d.assigned_user_id=auth.uid()));
$$;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;

-- Apply the exact Phase 31D migration under test.
\i supabase/migrations/20261224235900_phase31d_supply_chain_frontend_support.sql

DO $$
DECLARE v_definer boolean; v_config text[];
BEGIN
  IF NOT has_function_privilege('authenticated','public.supply_chain_list_demand_entry_locations(uuid,uuid,text,uuid)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role must execute the tenant-scoped entry lookup RPCs';
  END IF;
  IF has_function_privilege('anon','public.supply_chain_list_demand_entry_locations(uuid,uuid,text,uuid)','EXECUTE')
    OR has_function_privilege('anon','public.supply_chain_list_initial_asm_recipients(uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.supply_chain_validate_demand_proof_path()','EXECUTE')
    OR has_function_privilege('authenticated','public.supply_chain_validate_demand_default_depot()','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous callers or clients must not execute restricted proof/lookup functions';
  END IF;
  SELECT prosecdef,proconfig INTO v_definer,v_config
  FROM pg_proc WHERE oid='public.supply_chain_can_upload_demand_proof(uuid,uuid,uuid,uuid)'::regprocedure;
  IF NOT v_definer OR NOT (v_config @> ARRAY['search_path=pg_catalog, public']) THEN
    RAISE EXCEPTION 'Proof authorization helper must be SECURITY DEFINER with a fixed search_path';
  END IF;
  SELECT prosecdef,proconfig INTO v_definer,v_config
  FROM pg_proc WHERE oid='public.supply_chain_validate_demand_default_depot()'::regprocedure;
  IF NOT v_definer OR NOT (v_config @> ARRAY['search_path=pg_catalog, public']) THEN
    RAISE EXCEPTION 'Default Depot trigger must be SECURITY DEFINER with a fixed search_path';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid='public.supply_chain_demands'::regclass
      AND tgname='trg_supply_chain_validate_demand_default_depot'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Default Depot enforcement trigger must be installed';
  END IF;
END $$;

INSERT INTO public.companies VALUES
('11111111-1111-4111-8111-111111111111',true),
('77777777-7777-4777-8777-777777777777',true);
INSERT INTO public.concerns VALUES
('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111',true),
('88888888-8888-4888-8888-888888888888','77777777-7777-4777-8777-777777777777',true);
INSERT INTO public.user_concern_memberships VALUES
('55555555-5555-4555-8555-555555555555','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',true),
('66666666-6666-4666-8666-666666666666','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',true),
('99999999-9999-4999-8999-999999999998','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',true);
INSERT INTO public.supply_chain_locations VALUES
('33333333-3333-4333-8333-333333333333','distributor','DB-01','Test Distributor',null,'44444444-4444-4444-8444-444444444444',true,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'),
('44444444-4444-4444-8444-444444444444','depot','DEP-01','Test Depot',null,null,true,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'),
('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','distributor','DB-02','Other Distributor',null,'55555555-5555-4555-8555-555555555556',true,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'),
('55555555-5555-4555-8555-555555555556','depot','DEP-02','Other Depot',null,null,true,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222');
INSERT INTO public.supply_chain_role_assignments VALUES
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','55555555-5555-4555-8555-555555555555','primary',null,null,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',true,true,now()),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','66666666-6666-4666-8666-666666666666','asm',null,null,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',true,true,now()),
('cccccccc-cccc-4ccc-8ccc-cccccccccccc','99999999-9999-4999-8999-999999999998','distributor',null,'33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',true,true,now());
INSERT INTO public.user_profiles VALUES
('66666666-6666-4666-8666-666666666666','Test ASM','ASM-01');

SELECT set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',false);
DO $$
DECLARE v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.supply_chain_list_demand_entry_locations(
    '11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','distributor',null
  );
  IF v_count<>2 THEN RAISE EXCEPTION 'Primary should see all authorized Distributor options in its Concern'; END IF;
  SELECT count(*) INTO v_count FROM public.supply_chain_list_demand_entry_locations(
    '11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','depot',
    '33333333-3333-4333-8333-333333333333'
  );
  IF v_count<>1 THEN RAISE EXCEPTION 'Primary should see active same-Concern Depot options'; END IF;
  SELECT count(*) INTO v_count FROM public.supply_chain_list_initial_asm_recipients(
    '11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-8333-333333333333'
  );
  IF v_count<>1 THEN RAISE EXCEPTION 'Initial ASM lookup should return the active same-Concern ASM'; END IF;
  IF public.supply_chain_can_upload_demand_proof(
    '11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-8333-333333333333','55555555-5555-4555-8555-555555555555'
  ) IS NOT TRUE THEN RAISE EXCEPTION 'Authorized primary proof upload should pass'; END IF;
  IF public.supply_chain_can_upload_demand_proof(
    '77777777-7777-4777-8777-777777777777','88888888-8888-4888-8888-888888888888',
    '33333333-3333-4333-8333-333333333333','55555555-5555-4555-8555-555555555555'
  ) THEN RAISE EXCEPTION 'Cross-Concern proof upload must be denied'; END IF;
END $$;

-- Distributor users can select only their own Distributor Point, even when other
-- active Distributor locations exist in the same Concern.
SELECT set_config('request.jwt.claim.sub','99999999-9999-4999-8999-999999999998',false);
DO $$
DECLARE v_count integer; v_location uuid;
BEGIN
  SELECT count(*),(array_agg(location_id))[1] INTO v_count,v_location
  FROM public.supply_chain_list_demand_entry_locations(
    '11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','distributor',null
  );
  IF v_count<>1 OR v_location<>'33333333-3333-4333-8333-333333333333'::uuid THEN
    RAISE EXCEPTION 'Distributor must receive only its assigned Distributor Point';
  END IF;
  IF public.supply_chain_can_upload_demand_proof(
    '11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','99999999-9999-4999-8999-999999999998'
  ) THEN RAISE EXCEPTION 'Distributor must not upload proof for another Distributor Point'; END IF;
  SELECT count(*),(array_agg(location_id))[1] INTO v_count,v_location
  FROM public.supply_chain_list_demand_entry_locations(
    '11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','depot',
    '33333333-3333-4333-8333-333333333333'
  );
  IF v_count<>1 OR v_location<>'44444444-4444-4444-8444-444444444444'::uuid THEN
    RAISE EXCEPTION 'Distributor must receive only its assigned default Depot';
  END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',false);

-- Exercise Storage RLS for an authorized upload.
SET ROLE authenticated;
INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES(
  'supply-chain-deposit-proofs',
  '11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333/55555555-5555-4555-8555-555555555555/99999999-9999-4999-8999-999999999999.pdf',
  '55555555-5555-4555-8555-555555555555'
);
RESET ROLE;

INSERT INTO public.supply_chain_demands(
  id,company_id,concern_id,distributor_location_id,depot_location_id,submitted_by,assigned_user_id,deposit_proof_path
) VALUES(
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  '11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444',
  '55555555-5555-4555-8555-555555555555','66666666-6666-4666-8666-666666666666',
  '11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333/55555555-5555-4555-8555-555555555555/99999999-9999-4999-8999-999999999999.pdf'
);

DO $$
BEGIN
  BEGIN
    INSERT INTO public.supply_chain_demands(
      id,company_id,concern_id,distributor_location_id,depot_location_id,
      submitted_by,assigned_user_id,deposit_proof_path
    ) VALUES(
      'dddddddd-dddd-4ddd-8ddd-dddddddddddf',
      '11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333','55555555-5555-4555-8555-555555555556',
      '55555555-5555-4555-8555-555555555555','66666666-6666-4666-8666-666666666666',
      '11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333/55555555-5555-4555-8555-555555555555/99999999-9999-4999-8999-999999999999.pdf'
    );
    RAISE EXCEPTION 'Expected non-default Depot demand to be rejected';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='Expected non-default Depot demand to be rejected' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    INSERT INTO public.supply_chain_demands(
      id,company_id,concern_id,distributor_location_id,depot_location_id,
      submitted_by,assigned_user_id,deposit_proof_path
    ) VALUES(
      'dddddddd-dddd-4ddd-8ddd-ddddddddddde',
      '11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444',
      '55555555-5555-4555-8555-555555555555','66666666-6666-4666-8666-666666666666',
      '11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/55555555-5555-4555-8555-555555555555/99999999-9999-4999-8999-999999999999.pdf'
    );
    RAISE EXCEPTION 'Expected mismatched Distributor proof path to be rejected';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='Expected mismatched Distributor proof path to be rejected' THEN RAISE; END IF;
  END;
END $$;

SELECT set_config('request.jwt.claim.sub','66666666-6666-4666-8666-666666666666',false);
SET ROLE authenticated;
DO $$
DECLARE v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM storage.objects WHERE bucket_id='supply-chain-deposit-proofs';
  IF v_count<>1 THEN RAISE EXCEPTION 'Assigned ASM should be able to read linked proof'; END IF;
END $$;
RESET ROLE;

-- Revoked membership must remove the former uploader's access to their own proof.
UPDATE public.user_concern_memberships
SET is_active=false
WHERE user_id='55555555-5555-4555-8555-555555555555'
  AND concern_id='22222222-2222-4222-8222-222222222222';
SELECT set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',false);
SET ROLE authenticated;
DO $$
DECLARE v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM storage.objects WHERE bucket_id='supply-chain-deposit-proofs';
  IF v_count<>0 THEN RAISE EXCEPTION 'Inactive former uploader must not retain proof access'; END IF;
  DELETE FROM storage.objects WHERE bucket_id='supply-chain-deposit-proofs';
  IF FOUND THEN RAISE EXCEPTION 'Former uploader must not delete proof objects after membership revocation'; END IF;
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','77777777-7777-4777-8777-777777777777',false);
SET ROLE authenticated;
DO $$
DECLARE v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM storage.objects WHERE bucket_id='supply-chain-deposit-proofs';
  IF v_count<>0 THEN RAISE EXCEPTION 'Cross-Concern user must not read proof objects'; END IF;
END $$;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT public FROM storage.buckets WHERE id='supply-chain-deposit-proofs') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Deposit proof bucket must remain private';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
      AND policyname IN (
        'Supply Chain submitters upload scoped deposit proofs',
        'Supply Chain authorized users read linked deposit proofs',
        'Supply Chain owners delete unlinked deposit proofs'
      ))<>3 THEN
    RAISE EXCEPTION 'All three scoped Storage policies must be installed';
  END IF;
END $$;

\echo 'Phase 31D Supply Chain frontend support and private proof storage: PASS'
