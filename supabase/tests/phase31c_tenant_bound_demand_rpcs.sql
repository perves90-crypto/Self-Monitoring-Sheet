-- Phase 31C: disposable PostgreSQL 17 integration harness.
-- Executes the exact migration file; no production credentials or data are used.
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

CREATE TABLE public.companies(id uuid primary key,is_active boolean not null);
CREATE TABLE public.concerns(
  id uuid primary key,company_id uuid not null references public.companies(id),
  is_active boolean not null,unique(id,company_id)
);
CREATE TABLE public.user_concern_memberships(
  user_id uuid not null,company_id uuid not null,concern_id uuid not null,is_active boolean not null,
  foreign key(concern_id,company_id) references public.concerns(id,company_id),
  primary key(user_id,concern_id)
);
CREATE TABLE public.org_units(id uuid primary key);
CREATE FUNCTION public.org_unit_is_descendant(uuid,uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT $1=$2 $$;
CREATE TABLE public.user_profiles(user_id uuid primary key,display_name text,employee_code text);
CREATE TABLE public.sku_items(id uuid primary key,is_active boolean not null);
CREATE TABLE public.audit_log(
  id bigint generated always as identity primary key,actor_user_id uuid,entity_table text,
  entity_id text,action text,old_data jsonb,new_data jsonb
);
CREATE SEQUENCE public.supply_chain_demand_number_seq;

CREATE TABLE public.supply_chain_locations(
  id uuid primary key,location_type text not null check(location_type in ('distributor','depot','factory')),
  location_code text not null,location_name text not null,org_unit_id uuid,
  parent_location_id uuid,is_active boolean not null default true,
  company_id uuid not null,concern_id uuid not null,
  created_at timestamptz default now(),updated_at timestamptz default now(),
  unique(location_type,location_code),
  unique(company_id,concern_id,id),
  foreign key(concern_id,company_id) references public.concerns(id,company_id)
);
CREATE TABLE public.supply_chain_role_assignments(
  id uuid primary key,user_id uuid not null,role_key text not null,
  org_unit_id uuid,location_id uuid,company_id uuid not null,concern_id uuid not null,
  is_primary boolean not null default true,is_active boolean not null default true,
  created_at timestamptz default now(),
  foreign key(concern_id,company_id) references public.concerns(id,company_id),
  foreign key(company_id,concern_id,location_id)
    references public.supply_chain_locations(company_id,concern_id,id),
  check (
    (role_key='distributor' and location_id is not null and org_unit_id is null)
    or (role_key in ('depot','factory') and location_id is not null and org_unit_id is null)
    or (role_key not in ('distributor','depot','factory') and location_id is null)
  )
);
CREATE UNIQUE INDEX supply_chain_role_one_primary_per_concern_uidx
  ON public.supply_chain_role_assignments(user_id,company_id,concern_id)
  WHERE is_active and is_primary;

CREATE TABLE public.supply_chain_demands(
  id uuid primary key default gen_random_uuid(),company_id uuid not null,concern_id uuid not null,
  demand_number text not null unique,idempotency_key text not null,
  distributor_location_id uuid not null,depot_location_id uuid,
  submitted_by uuid not null,submitted_as_role text not null,
  assigned_role text not null,assigned_user_id uuid not null,
  workflow_status text not null,current_stage_rank smallint not null,
  bank_name text not null,bank_branch text not null,deposit_date date not null,
  deposit_amount numeric(18,2) not null,deposit_reference text not null,
  deposit_proof_path text,remarks text not null default '',
  finance_verified_by uuid,finance_verified_at timestamptz,
  created_at timestamptz default now(),updated_at timestamptz default now(),
  unique(submitted_by,idempotency_key),
  foreign key(concern_id,company_id) references public.concerns(id,company_id),
  foreign key(company_id,concern_id,distributor_location_id)
    references public.supply_chain_locations(company_id,concern_id,id),
  foreign key(company_id,concern_id,depot_location_id)
    references public.supply_chain_locations(company_id,concern_id,id)
);
CREATE TABLE public.supply_chain_demand_lines(
  id uuid primary key default gen_random_uuid(),demand_id uuid not null references public.supply_chain_demands(id),
  sku_id uuid not null references public.sku_items(id),requested_cartons numeric(18,3) not null,
  line_remarks text not null default '',created_at timestamptz default now(),unique(demand_id,sku_id)
);
CREATE TABLE public.supply_chain_demand_events(
  id uuid primary key default gen_random_uuid(),demand_id uuid not null,
  action text not null,actor_user_id uuid not null,actor_role text not null,
  from_status text,to_status text not null,from_assignee uuid,to_assignee uuid,
  reason text not null default '',before_data jsonb,after_data jsonb,created_at timestamptz default now()
);

-- Phase 31B tenant helpers and legacy signatures, with Phase 31B ACL state.
CREATE FUNCTION public.supply_chain_has_active_concern_membership(uuid,uuid,uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT $1 IS NOT NULL AND EXISTS(
   SELECT 1 FROM public.companies c JOIN public.concerns n ON n.company_id=c.id
   JOIN public.user_concern_memberships m ON m.company_id=c.id AND m.concern_id=n.id
   WHERE c.id=$2 AND c.is_active AND n.id=$3 AND n.is_active AND m.user_id=$1 AND m.is_active
 )
$$;
CREATE FUNCTION public.supply_chain_actor_role(uuid,uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT a.role_key FROM public.supply_chain_role_assignments a
 WHERE a.user_id=auth.uid() AND a.company_id=$1 AND a.concern_id=$2
   AND a.is_active AND a.is_primary
   AND public.supply_chain_has_active_concern_membership(auth.uid(),$1,$2)
 ORDER BY a.created_at DESC LIMIT 1
$$;
CREATE FUNCTION public.supply_chain_has_role(uuid,text,uuid,uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT public.supply_chain_has_active_concern_membership($1,$3,$4) AND EXISTS(
   SELECT 1 FROM public.supply_chain_role_assignments a WHERE a.user_id=$1 AND a.role_key=$2
   AND a.company_id=$3 AND a.concern_id=$4 AND a.is_active AND a.is_primary
 )
$$;
CREATE FUNCTION public.supply_chain_actor_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$ SELECT 'legacy'::text $$;
CREATE FUNCTION public.supply_chain_has_role(uuid,text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$ SELECT false $$;
CREATE FUNCTION public.supply_chain_write_event(
 uuid,text,text,text,text,uuid,uuid,text,jsonb,jsonb
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 INSERT INTO public.supply_chain_demand_events(demand_id,action,actor_user_id,actor_role,
   from_status,to_status,from_assignee,to_assignee,reason,before_data,after_data)
 VALUES($1,$2,auth.uid(),$3,$4,$5,$6,$7,coalesce($8,''),$9,$10);
 INSERT INTO public.audit_log(actor_user_id,entity_table,entity_id,action,old_data,new_data)
 VALUES(auth.uid(),'supply_chain_demands',$1::text,$2,$9,jsonb_build_object('reason',coalesce($8,''),'after',$10));
END $$;

CREATE FUNCTION public.supply_chain_demand_submit(
 uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN RETURN gen_random_uuid(); END $$;
REVOKE ALL ON FUNCTION public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text)
  FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text)
  TO authenticated;

CREATE FUNCTION public.supply_chain_demand_edit(uuid,text,text,date,numeric,text,text,text,jsonb,text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN RETURN; END $$;
CREATE FUNCTION public.supply_chain_demand_forward(uuid,uuid,text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN RETURN; END $$;
CREATE FUNCTION public.supply_chain_demand_rollback(uuid,uuid,text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN RETURN; END $$;
CREATE FUNCTION public.supply_chain_list_demand_recipients(uuid,text)
RETURNS TABLE(user_id uuid,display_name text,employee_code text,role_key text)
LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$ SELECT null::uuid,null::text,null::text,null::text WHERE false $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

\echo 'Applying exact Phase 31C migration'
\ir ../migrations/20261224223000_phase31c_tenant_bound_demand_rpcs.sql

INSERT INTO public.companies VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
INSERT INTO public.concerns VALUES
 ('aaaaaaaa-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true),
 ('aaaaaaaa-0000-4000-8000-000000000002','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true),
 ('bbbbbbbb-0000-4000-8000-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
INSERT INTO public.user_concern_memberships VALUES
 ('10000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001',true),
 ('10000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000002',true),
 ('10000000-0000-4000-8000-000000000002','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001',true),
 ('10000000-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001',true),
 ('10000000-0000-4000-8000-000000000004','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000002',true),
 ('10000000-0000-4000-8000-000000000005','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000002',true),
 ('20000000-0000-4000-8000-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','bbbbbbbb-0000-4000-8000-000000000001',true);
INSERT INTO public.user_profiles VALUES
 ('10000000-0000-4000-8000-000000000001','Submitter','SUB1'),
 ('10000000-0000-4000-8000-000000000002','ASM One','ASM1'),
 ('10000000-0000-4000-8000-000000000003','RSM One','RSM1'),
 ('10000000-0000-4000-8000-000000000004','RSM Other Concern','RSM2'),
 ('10000000-0000-4000-8000-000000000005','ASM Other Concern','ASM2');
INSERT INTO public.sku_items VALUES ('90000000-0000-4000-8000-000000000001',true);
INSERT INTO public.supply_chain_locations(id,location_type,location_code,location_name,company_id,concern_id)
VALUES
 ('a1000000-0000-4000-8000-000000000001','distributor','A-D1','Distributor A1','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001'),
 ('a1000000-0000-4000-8000-000000000002','depot','A-P1','Depot A1','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001'),
 ('a2000000-0000-4000-8000-000000000001','distributor','A-D2','Distributor A2','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000002'),
 ('a2000000-0000-4000-8000-000000000002','depot','A-P2','Depot A2','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000002'),
 ('b1000000-0000-4000-8000-000000000001','distributor','B-D1','Distributor B1','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','bbbbbbbb-0000-4000-8000-000000000001'),
 ('b1000000-0000-4000-8000-000000000002','depot','B-P1','Depot B1','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','bbbbbbbb-0000-4000-8000-000000000001');
INSERT INTO public.supply_chain_role_assignments(id,user_id,role_key,company_id,concern_id,location_id)
VALUES
 ('d1000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','primary','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001',null),
 ('d1000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','primary','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000002',null),
 ('d1000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','asm','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001',null),
 ('d1000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000003','rsm','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001',null),
 ('d1000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000004','rsm','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000002',null),
 ('d1000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000005','asm','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000002',null);

-- Submit with explicit tenant, then verify exact tenant stamping and event/audit atomicity.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
SELECT public.supply_chain_demand_submit(
 'a1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002',
 '10000000-0000-4000-8000-000000000002','Bank A','Dhaka','2026-12-24',1000,'TX-A',null,'test',
 '[{"sku_id":"90000000-0000-4000-8000-000000000001","requested_cartons":2}]'::jsonb,'idem-a1',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001'
) AS demand_id \gset
CREATE TEMP TABLE phase31c_test_state(demand_id uuid);
INSERT INTO phase31c_test_state VALUES (:'demand_id');

DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.supply_chain_demands WHERE id=(SELECT demand_id FROM phase31c_test_state)
   AND company_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
   AND concern_id='aaaaaaaa-0000-4000-8000-000000000001') THEN
   RAISE EXCEPTION 'Submit did not persist the explicit tenant pair';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.supply_chain_demand_events WHERE demand_id=(SELECT demand_id FROM phase31c_test_state) AND action='submitted')
   OR NOT EXISTS(SELECT 1 FROM public.audit_log WHERE entity_id=(SELECT demand_id FROM phase31c_test_state)::text AND action='submitted') THEN
   RAISE EXCEPTION 'Submit did not atomically write event and audit history';
 END IF;
END $$;

-- Same user has a second membership; same tenant demand context still determines recipients.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
DO $$
DECLARE v_count integer;
BEGIN
 SELECT count(*) INTO v_count FROM public.supply_chain_list_demand_recipients(
   (SELECT demand_id FROM phase31c_test_state),'rsm'
 );
 IF v_count<>1 OR NOT EXISTS(
   SELECT 1 FROM public.supply_chain_list_demand_recipients((SELECT demand_id FROM phase31c_test_state),'rsm')
   WHERE user_id='10000000-0000-4000-8000-000000000003'
 ) THEN
   RAISE EXCEPTION 'Recipient list leaked or omitted same-Concern recipient';
 END IF;
 IF EXISTS(
   SELECT 1 FROM public.supply_chain_list_demand_recipients((SELECT demand_id FROM phase31c_test_state),'rsm')
   WHERE user_id='10000000-0000-4000-8000-000000000004'
 ) THEN RAISE EXCEPTION 'Recipient list leaked another Concern'; END IF;
END $$;

-- Cross-Concern ASM cannot submit a demand using another Concern's Distributor or Depot.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
DO $$
DECLARE v_rejected boolean:=false;
BEGIN
 BEGIN
   PERFORM public.supply_chain_demand_submit(
    'a2000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000005','Bank A','Dhaka','2026-12-24',1000,'TX-X',null,'test',
    '[{"sku_id":"90000000-0000-4000-8000-000000000001","requested_cartons":1}]'::jsonb,'idem-cross',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001'
   );
 EXCEPTION WHEN OTHERS THEN v_rejected:=true; END;
 IF NOT v_rejected THEN RAISE EXCEPTION 'Cross-Concern location submission unexpectedly succeeded'; END IF;
 IF EXISTS(SELECT 1 FROM public.supply_chain_demands WHERE idempotency_key='idem-cross') THEN
   RAISE EXCEPTION 'Rejected cross-Concern submit left a demand row';
 END IF;
END $$;

-- ASM forwards only to same-Concern RSM; another Concern's same-role recipient is rejected.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
DO $$
DECLARE v_rejected boolean:=false;
BEGIN
 BEGIN
   PERFORM public.supply_chain_demand_forward((SELECT demand_id FROM phase31c_test_state),'10000000-0000-4000-8000-000000000004','forward');
 EXCEPTION WHEN OTHERS THEN v_rejected:=true; END;
 IF NOT v_rejected THEN RAISE EXCEPTION 'Cross-Concern forward recipient unexpectedly accepted'; END IF;
END $$;
SELECT public.supply_chain_demand_forward(:'demand_id','10000000-0000-4000-8000-000000000003','valid forward');

-- RSM rejects a same-role rollback recipient in another Concern, then rolls back to its own ASM.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000003';
DO $$
DECLARE v_rejected boolean:=false;
BEGIN
 BEGIN
   PERFORM public.supply_chain_demand_rollback((SELECT demand_id FROM phase31c_test_state),'10000000-0000-4000-8000-000000000005','cross concern');
 EXCEPTION WHEN OTHERS THEN v_rejected:=true; END;
 IF NOT v_rejected THEN RAISE EXCEPTION 'Cross-Concern rollback recipient unexpectedly accepted'; END IF;
END $$;
SELECT public.supply_chain_demand_rollback(:'demand_id','10000000-0000-4000-8000-000000000002','return for correction');
-- Correct assigned ASM edits; event + audit are written and finance verification is reset.
UPDATE public.supply_chain_demands SET finance_verified_by='10000000-0000-4000-8000-000000000003',finance_verified_at=now() WHERE id=(SELECT demand_id FROM phase31c_test_state);
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
SELECT public.supply_chain_demand_edit(:'demand_id','Bank A2','Dhaka','2026-12-24',1200,'TX-A2',null,
 'edited','[{"sku_id":"90000000-0000-4000-8000-000000000001","requested_cartons":3}]'::jsonb,'corrected bank details');
DO $$ BEGIN
 IF (SELECT count(*) FROM public.supply_chain_demand_lines WHERE demand_id=(SELECT demand_id FROM phase31c_test_state))<>1 THEN
   RAISE EXCEPTION 'Demand line edit failed';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.supply_chain_demand_events WHERE demand_id=(SELECT demand_id FROM phase31c_test_state) AND action='edited')
   OR NOT EXISTS(SELECT 1 FROM public.audit_log WHERE entity_id=(SELECT demand_id FROM phase31c_test_state)::text AND action='edited') THEN
   RAISE EXCEPTION 'Edit did not write event and audit history';
 END IF;
 IF EXISTS(SELECT 1 FROM public.supply_chain_demands WHERE id=(SELECT demand_id FROM phase31c_test_state) AND (finance_verified_by IS NOT NULL OR finance_verified_at IS NOT NULL)) THEN
   RAISE EXCEPTION 'Edit did not reset Finance verification';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.supply_chain_demand_events WHERE demand_id=(SELECT demand_id FROM phase31c_test_state) AND action='edited' AND before_data IS NOT NULL AND after_data IS NOT NULL) THEN
   RAISE EXCEPTION 'Edit event did not retain before/after snapshots';
 END IF;
END $$;

-- Another-Concern actor cannot edit the demand, even though they hold the same workflow role.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000005';
DO $$
DECLARE v_rejected boolean:=false;
BEGIN
 BEGIN
   PERFORM public.supply_chain_demand_edit((SELECT demand_id FROM phase31c_test_state),'X','X','2026-12-24',1,'X',null,'X',
     '[{"sku_id":"90000000-0000-4000-8000-000000000001","requested_cartons":1}]'::jsonb,'unauthorized');
 EXCEPTION WHEN OTHERS THEN v_rejected:=true; END;
 IF NOT v_rejected THEN RAISE EXCEPTION 'Cross-Concern edit unexpectedly succeeded'; END IF;
END $$;

-- Legacy tenant-unaware submit remains disabled; secure submit overload is executable.
DO $$ BEGIN
 IF has_function_privilege('authenticated',
   'public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text)','EXECUTE') THEN
   RAISE EXCEPTION 'Legacy tenant-unaware submit remains executable';
 END IF;
 IF NOT has_function_privilege('authenticated',
   'public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text,uuid,uuid)','EXECUTE') THEN
   RAISE EXCEPTION 'Tenant-explicit submit is not executable';
 END IF;
 IF has_function_privilege('authenticated','public.supply_chain_has_active_concern_membership(uuid,uuid,uuid)','EXECUTE') THEN
   RAISE EXCEPTION 'Internal membership predicate is directly executable by authenticated';
 END IF;
END $$;

\echo 'PASS: Phase 31C tenant-bound submit/edit/forward/rollback/recipient RPCs'
