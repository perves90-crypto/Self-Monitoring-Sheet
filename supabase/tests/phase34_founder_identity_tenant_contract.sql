-- Phase 34: Founder identity and tenant-bound Depot Inventory authorization contract.
-- Synthetic PostgreSQL-only test. It does NOT connect to Supabase or execute production migrations.
-- The helper predicates below mirror the intended authorization contract in the Founder migrations.
\set ON_ERROR_STOP on

CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE TABLE public.user_profiles (
  user_id uuid PRIMARY KEY,
  phone text,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.user_concern_memberships (
  user_id uuid NOT NULL,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, company_id, concern_id)
);
CREATE TABLE public.supply_chain_locations (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  location_type text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.supply_chain_role_assignments (
  user_id uuid NOT NULL,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  role_key text NOT NULL,
  location_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  is_primary boolean NOT NULL DEFAULT true
);

-- Same three-factor identity gate as the production Founder identity migration:
-- immutable Auth UUID + verified mobile identity + active profile.
CREATE OR REPLACE FUNCTION public.is_founder_system_owner()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT auth.uid() = '97dce10f-3eea-4300-8d13-e849a5d9e3e0'::uuid
     AND EXISTS (
       SELECT 1 FROM public.user_profiles p
       WHERE p.user_id = auth.uid()
         AND p.phone = '01720333978'
         AND p.is_active
     );
$$;

CREATE OR REPLACE FUNCTION public.supply_chain_has_active_concern_membership(
  p_user_id uuid, p_company_id uuid, p_concern_id uuid
)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_concern_memberships m
    WHERE m.user_id = p_user_id
      AND m.company_id = p_company_id
      AND m.concern_id = p_concern_id
      AND m.is_active
  );
$$;

-- Mirrors the Depot Inventory read gate: Founder bypasses role assignment only,
-- never the active Company + Concern membership or target-depot type checks.
CREATE OR REPLACE FUNCTION public.supply_chain_can_view_depot_inventory(p_depot_location_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.supply_chain_locations l
      WHERE l.id = p_depot_location_id
        AND l.location_type = 'depot'
        AND public.supply_chain_has_active_concern_membership(auth.uid(), l.company_id, l.concern_id)
        AND (
          public.is_founder_system_owner()
          OR EXISTS (
            SELECT 1 FROM public.supply_chain_role_assignments a
            WHERE a.user_id = auth.uid()
              AND a.company_id = l.company_id
              AND a.concern_id = l.concern_id
              AND a.is_active AND a.is_primary
              AND (
                (a.role_key = 'depot' AND a.location_id = l.id)
                OR a.role_key IN ('admin_department', 'distribution_manager')
              )
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.is_founder_system_owner() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.supply_chain_has_active_concern_membership(uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.supply_chain_can_view_depot_inventory(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_founder_system_owner() TO authenticated;
GRANT EXECUTE ON FUNCTION public.supply_chain_has_active_concern_membership(uuid,uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.supply_chain_can_view_depot_inventory(uuid) TO authenticated;

INSERT INTO public.user_profiles(user_id, phone, is_active) VALUES
 ('97dce10f-3eea-4300-8d13-e849a5d9e3e0', '01720333978', true),
 ('11111111-1111-4111-8111-111111111111', '01720333978', true),
 ('22222222-2222-4222-8222-222222222222', '01999999999', true),
 ('33333333-3333-4333-8333-333333333333', '01720333978', false),
 ('44444444-4444-4444-8444-444444444444', '01888888888', true);

INSERT INTO public.user_concern_memberships(user_id,company_id,concern_id,is_active) VALUES
 ('97dce10f-3eea-4300-8d13-e849a5d9e3e0','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true),
 ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true),
 ('44444444-4444-4444-8444-444444444444','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);

INSERT INTO public.supply_chain_locations(id,company_id,concern_id,location_type,is_active) VALUES
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','depot',true),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','cccccccc-cccc-4ccc-8ccc-cccccccccccc','depot',true),
 ('ffffffff-ffff-4fff-8fff-ffffffffffff','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','distributor',true),
 ('99999999-9999-4999-8999-999999999999','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','depot',false);

INSERT INTO public.supply_chain_role_assignments(user_id,company_id,concern_id,role_key,location_id,is_active,is_primary) VALUES
 ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','system_admin',NULL,true,true),
 ('44444444-4444-4444-8444-444444444444','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','cccccccc-cccc-4ccc-8ccc-cccccccccccc','depot','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',true,true);

-- Founder is recognized only with all three identity factors.
SET request.jwt.claim.sub = '97dce10f-3eea-4300-8d13-e849a5d9e3e0';
DO $$ BEGIN
  IF NOT public.is_founder_system_owner() THEN RAISE EXCEPTION 'Verified Founder identity was rejected'; END IF;
  IF NOT public.supply_chain_can_view_depot_inventory('dddddddd-dddd-4ddd-8ddd-dddddddddddd') THEN
    RAISE EXCEPTION 'Founder could not read Depot inventory inside active Concern membership';
  END IF;
  IF public.supply_chain_can_view_depot_inventory('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee') THEN
    RAISE EXCEPTION 'Founder crossed into a Concern without active membership';
  END IF;
  IF public.supply_chain_can_view_depot_inventory('ffffffff-ffff-4fff-8fff-ffffffffffff') THEN
    RAISE EXCEPTION 'Founder was allowed to read a non-Depot location';
  END IF;
  IF public.supply_chain_can_view_depot_inventory('99999999-9999-4999-8999-999999999999') THEN
    RAISE EXCEPTION 'Founder was allowed to read an inactive Depot';
  END IF;
END $$;

-- A different system_admin account must not inherit Founder bypass.
SET request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
DO $$ BEGIN
  IF public.is_founder_system_owner() THEN RAISE EXCEPTION 'Other system_admin was incorrectly recognized as Founder'; END IF;
  IF public.supply_chain_can_view_depot_inventory('dddddddd-dddd-4ddd-8ddd-dddddddddddd') THEN
    RAISE EXCEPTION 'Other system_admin received Founder Depot bypass';
  END IF;
END $$;

-- Matching mobile without the immutable Founder Auth UUID is insufficient.
SET request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
UPDATE public.user_profiles SET phone='01720333978' WHERE user_id=auth.uid();
DO $$ BEGIN
  IF public.is_founder_system_owner() THEN RAISE EXCEPTION 'Mobile-only identity was accepted as Founder'; END IF;
END $$;

-- Correct Auth UUID with wrong phone or inactive profile is insufficient.
SET request.jwt.claim.sub = '97dce10f-3eea-4300-8d13-e849a5d9e3e0';
UPDATE public.user_profiles SET phone='01900000000' WHERE user_id=auth.uid();
DO $$ BEGIN
  IF public.is_founder_system_owner() THEN RAISE EXCEPTION 'Wrong Founder mobile was accepted'; END IF;
END $$;
UPDATE public.user_profiles SET phone='01720333978', is_active=false WHERE user_id=auth.uid();
DO $$ BEGIN
  IF public.is_founder_system_owner() THEN RAISE EXCEPTION 'Inactive Founder profile was accepted'; END IF;
END $$;

-- A normal Depot user keeps access only to their specifically assigned active Depot.
SET request.jwt.claim.sub = '44444444-4444-4444-8444-444444444444';
DO $$ BEGIN
  IF public.is_founder_system_owner() THEN RAISE EXCEPTION 'Ordinary Depot user received Founder identity'; END IF;
  IF NOT public.supply_chain_can_view_depot_inventory('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee') THEN
    RAISE EXCEPTION 'Normal Depot assignment lost its matching Depot access';
  END IF;
  IF public.supply_chain_can_view_depot_inventory('dddddddd-dddd-4ddd-8ddd-dddddddddddd') THEN
    RAISE EXCEPTION 'Normal Depot user accessed an unassigned Depot';
  END IF;
END $$;

\echo 'PASS: Phase 34 Founder identity and tenant-bound Depot Inventory authorization contract'
