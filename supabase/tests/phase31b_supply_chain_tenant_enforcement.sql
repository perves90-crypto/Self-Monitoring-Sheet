-- Phase 31B: execute the exact candidate migration against an isolated PostgreSQL 17 fixture.
-- No Supabase credentials or production data are used.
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
 id uuid primary key, company_id uuid not null references public.companies(id),
 is_active boolean not null, unique(id,company_id)
);
CREATE TABLE public.user_concern_memberships(
 user_id uuid not null, company_id uuid not null, concern_id uuid not null,
 is_active boolean not null,
 foreign key(concern_id,company_id) references public.concerns(id,company_id),
 primary key(user_id,concern_id)
);
CREATE TABLE public.org_units(id uuid primary key);
CREATE FUNCTION public.org_unit_is_descendant(uuid,uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT $1=$2 $$;

CREATE TABLE public.supply_chain_locations(
 id uuid primary key, location_type text not null check(location_type in ('distributor','depot','factory')),
 location_code text not null, location_name text not null, org_unit_id uuid,
 parent_location_id uuid, is_active boolean not null default true,
 created_at timestamptz default now(), updated_at timestamptz default now(),
 unique(location_type,location_code)
);
CREATE TABLE public.supply_chain_role_assignments(
 id uuid primary key, user_id uuid not null, role_key text not null
 check(role_key in ('primary','distributor','asm','rsm','admin_department','order_management','finance','distribution_manager','depot','factory')),
 org_unit_id uuid, location_id uuid references public.supply_chain_locations(id),
 is_primary boolean not null default false, is_active boolean not null default true,
 created_at timestamptz default now(),
 constraint supply_chain_role_assignments_check check(
   (role_key='distributor' and location_id is not null and org_unit_id is null)
   or (role_key='depot' and location_id is not null)
   or (role_key not in ('distributor','depot') and location_id is null)
 )
);
create unique index supply_chain_role_one_primary_idx
 on public.supply_chain_role_assignments(user_id) where is_active and is_primary;

CREATE TABLE public.supply_chain_demands(
 id uuid primary key, demand_number text unique, idempotency_key text,
 distributor_location_id uuid references public.supply_chain_locations(id),
 depot_location_id uuid references public.supply_chain_locations(id),
 submitted_by uuid, submitted_as_role text, assigned_role text, assigned_user_id uuid,
 workflow_status text, current_stage_rank smallint, bank_name text, bank_branch text,
 deposit_date date, deposit_amount numeric, deposit_reference text, deposit_proof_path text,
 remarks text, finance_verified_by uuid, finance_verified_at timestamptz,
 updated_at timestamptz default now()
);
CREATE TABLE public.supply_chain_demand_lines(id uuid primary key,demand_id uuid not null references public.supply_chain_demands(id));
CREATE TABLE public.supply_chain_demand_events(id uuid primary key,demand_id uuid not null references public.supply_chain_demands(id));
CREATE TABLE public.supply_chain_depot_inventory_batches(
 id uuid primary key,depot_location_id uuid not null references public.supply_chain_locations(id)
);
CREATE TABLE public.supply_chain_depot_inventory_ledger(
 id uuid primary key,depot_location_id uuid not null references public.supply_chain_locations(id)
);
ALTER TABLE public.supply_chain_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supply_chain_demands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supply_chain_demand_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supply_chain_demand_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supply_chain_depot_inventory_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supply_chain_depot_inventory_ledger ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.supply_chain_locations TO authenticated;
CREATE POLICY "supply chain users read active locations"
 ON public.supply_chain_locations FOR SELECT USING(is_active);
CREATE POLICY "authorized users read assigned demands"
 ON public.supply_chain_demands FOR SELECT USING(true);
CREATE POLICY "authorized users read demand lines"
 ON public.supply_chain_demand_lines FOR SELECT USING(true);
CREATE POLICY "authorized users read demand events"
 ON public.supply_chain_demand_events FOR SELECT USING(true);
CREATE POLICY "authorized roles read depot inventory batches"
 ON public.supply_chain_depot_inventory_batches FOR SELECT USING(true);
CREATE POLICY "authorized roles read depot inventory ledger"
 ON public.supply_chain_depot_inventory_ledger FOR SELECT USING(true);

CREATE FUNCTION public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN RETURN gen_random_uuid(); END $$;
CREATE FUNCTION public.supply_chain_demand_forward(uuid,uuid,text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN RETURN; END $$;
CREATE FUNCTION public.supply_chain_demand_rollback(uuid,uuid,text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN RETURN; END $$;
CREATE FUNCTION public.supply_chain_demand_edit(uuid,text,text,date,numeric,text,text,text,jsonb,text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN RETURN; END $$;
CREATE FUNCTION public.supply_chain_list_demand_recipients(uuid,text)
RETURNS TABLE(user_id uuid,display_name text,employee_code text,role_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT null::uuid,null::text,null::text,null::text WHERE false $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

\echo 'Applying the exact Phase 31B migration file'
\ir ../migrations/20261224211500_phase31b_supply_chain_tenant_enforcement.sql

-- Verify exact concern composite FKs, per-concern primary assignment, role/location type,
-- tenant-aware membership helper, and mutation RPC shutdown.
INSERT INTO public.companies VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
INSERT INTO public.concerns VALUES
 ('aaaaaaaa-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true),
 ('bbbbbbbb-0000-4000-8000-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true),
 ('cccccccc-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
INSERT INTO public.user_concern_memberships VALUES
 ('10000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001',true),
 ('10000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','cccccccc-0000-4000-8000-000000000001',true),
 ('20000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','bbbbbbbb-0000-4000-8000-000000000001',true);

INSERT INTO public.supply_chain_locations(id,location_type,location_code,location_name,company_id,concern_id)
VALUES
 ('a1000000-0000-4000-8000-000000000001','depot','A-D1','A Depot 1','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001'),
 ('a1000000-0000-4000-8000-000000000002','factory','A-F1','A Factory 1','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001'),
 ('a1000000-0000-4000-8000-000000000003','depot','A-D2','A Depot 2','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','cccccccc-0000-4000-8000-000000000001'),
 ('b1000000-0000-4000-8000-000000000001','depot','B-D1','B Depot 1','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','bbbbbbbb-0000-4000-8000-000000000001');
INSERT INTO public.supply_chain_role_assignments(id,user_id,role_key,location_id,company_id,concern_id,is_primary)
VALUES
 ('d1000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','depot','a1000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001',true),
 ('d1000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','depot','a1000000-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','cccccccc-0000-4000-8000-000000000001',true),
 ('d1000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000002','depot','b1000000-0000-4000-8000-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','bbbbbbbb-0000-4000-8000-000000000001',true);

DO $$
BEGIN
 IF NOT public.supply_chain_has_active_concern_membership('10000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001') THEN
   RAISE EXCEPTION 'Active membership incorrectly rejected';
 END IF;
 IF public.supply_chain_has_active_concern_membership('10000000-0000-4000-8000-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','bbbbbbbb-0000-4000-8000-000000000001') THEN
   RAISE EXCEPTION 'Cross-company membership unexpectedly accepted';
 END IF;
 IF public.supply_chain_has_active_concern_membership('10000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-0000-4000-8000-000000000001') THEN
   RAISE EXCEPTION 'Mismatched concern/company unexpectedly accepted';
 END IF;
 BEGIN
   INSERT INTO public.supply_chain_role_assignments(id,user_id,role_key,location_id,company_id,concern_id)
   VALUES ('d2000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','factory',
     'a1000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001');
   RAISE EXCEPTION 'Factory role accepted Depot location';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
 BEGIN
   INSERT INTO public.supply_chain_role_assignments(id,user_id,role_key,location_id,company_id,concern_id)
   VALUES ('d2000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','depot',
     'b1000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001');
   RAISE EXCEPTION 'Cross-tenant location assignment unexpectedly succeeded';
 EXCEPTION WHEN foreign_key_violation OR check_violation THEN NULL;
 END;
END $$;

-- A user may have one primary role in each concern, not one globally.
DO $$ BEGIN
 IF (SELECT count(*) FROM public.supply_chain_role_assignments WHERE user_id='10000000-0000-4000-8000-000000000001' AND is_primary AND is_active) <> 2 THEN
   RAISE EXCEPTION 'Per-concern primary role index failed';
 END IF;
END $$;

-- Ensure the old unaudited submit API is no longer executable by authenticated.
DO $$
BEGIN
 IF has_function_privilege('authenticated',
   'public.supply_chain_demand_submit(uuid,uuid,uuid,text,text,date,numeric,text,text,text,jsonb,text)','EXECUTE') THEN
   RAISE EXCEPTION 'Legacy tenant-unaware submit RPC remains executable';
 END IF;
END $$;

-- Trigger-only SECURITY DEFINER code must not be callable directly by clients.
DO $$ BEGIN
 IF has_function_privilege('authenticated','public.supply_chain_validate_role_location()','EXECUTE') THEN
   RAISE EXCEPTION 'Trigger-only role/location validator remains directly executable';
 END IF;
 IF NOT has_function_privilege('authenticated','public.supply_chain_has_active_primary_assignment(uuid,uuid,uuid)','EXECUTE') THEN
   RAISE EXCEPTION 'Tenant assignment policy helper is not executable by authenticated';
 END IF;
END $$;

-- Tenant-aware demand and depot inventory helpers require a live membership in exact tenant.
INSERT INTO public.supply_chain_demands(id,distributor_location_id,depot_location_id,submitted_by,assigned_user_id,assigned_role,
 company_id,concern_id)
VALUES ('e1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001',
 'a1000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',
 '10000000-0000-4000-8000-000000000001','depot',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-000000000001');
INSERT INTO public.supply_chain_depot_inventory_batches VALUES
 ('f1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001');
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
DO $$ BEGIN
 IF NOT public.supply_chain_can_view_demand('e1000000-0000-4000-8000-000000000001') THEN
   RAISE EXCEPTION 'Same-concern demand visibility failed';
 END IF;
 IF NOT public.supply_chain_can_view_depot_inventory('a1000000-0000-4000-8000-000000000001') THEN
   RAISE EXCEPTION 'Assigned depot inventory visibility failed';
 END IF;
 IF public.supply_chain_can_view_depot_inventory('b1000000-0000-4000-8000-000000000001') THEN
   RAISE EXCEPTION 'Cross-tenant depot inventory visibility leaked';
 END IF;
END $$;

-- Location read policy requires membership and an active Supply Chain assignment.
SET ROLE authenticated;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.supply_chain_locations) <> 3 THEN
   RAISE EXCEPTION 'Authenticated location policy failed to constrain active tenant locations';
 END IF;
END $$;
RESET ROLE;

\echo 'PASS: Phase 31B exact migration, tenant constraints, role/location validation, membership and RPC lockdown'
