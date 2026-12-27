-- Minimal Supabase-compatible schema for isolated IMS migration and RLS tests.
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END
$roles$;

CREATE SCHEMA auth;
CREATE SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
GRANT USAGE ON SCHEMA extensions TO authenticated;
GRANT EXECUTE ON FUNCTION extensions.hmac(bytea,bytea,text) TO authenticated;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $auth$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$auth$;
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;

CREATE TABLE public.org_units (
  id uuid PRIMARY KEY,
  parent_id uuid REFERENCES public.org_units(id),
  unit_type text NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.user_scope_assignments (
  user_id uuid NOT NULL,
  role text NOT NULL,
  org_unit_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  is_primary boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.user_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id),
  is_active boolean NOT NULL DEFAULT true,
  display_name text NOT NULL DEFAULT '',
  employee_code text NOT NULL DEFAULT ''
);
CREATE TABLE public.role_permissions (
  role_key text PRIMARY KEY,
  panel_access text[],
  action_permissions jsonb
);
CREATE TABLE public.companies(id uuid PRIMARY KEY,is_active boolean NOT NULL DEFAULT true);
CREATE TABLE public.concerns(id uuid PRIMARY KEY,company_id uuid NOT NULL REFERENCES public.companies(id),is_active boolean NOT NULL DEFAULT true);
CREATE TABLE public.user_concern_memberships(
  user_id uuid NOT NULL REFERENCES auth.users(id),
  company_id uuid NOT NULL REFERENCES public.companies(id),
  concern_id uuid NOT NULL REFERENCES public.concerns(id),
  is_active boolean NOT NULL DEFAULT true
);

INSERT INTO auth.users(id) VALUES
('00000000-0000-0000-0000-000000000001'),
('00000000-0000-0000-0000-000000000002'),
('00000000-0000-0000-0000-000000000003'),
('00000000-0000-0000-0000-000000000004'),
('00000000-0000-0000-0000-000000000005'),
('00000000-0000-0000-0000-000000000006');
INSERT INTO public.user_profiles(user_id,is_active,display_name,employee_code)
SELECT id,true,'Test User','TEST-'||right(id::text,4) FROM auth.users;
INSERT INTO public.companies(id) VALUES ('60000000-0000-0000-0000-000000000001');
INSERT INTO public.concerns(id,company_id) VALUES ('70000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001');
INSERT INTO public.user_concern_memberships(user_id,company_id,concern_id)
VALUES ('00000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001');

GRANT SELECT ON public.user_scope_assignments, public.org_units, public.user_profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.org_unit_is_descendant(target_unit_id uuid, ancestor_unit_id uuid)
RETURNS boolean LANGUAGE sql STABLE
AS $desc$
  WITH RECURSIVE chain AS (
    SELECT id, parent_id FROM public.org_units WHERE id = target_unit_id
    UNION ALL
    SELECT parent.id, parent.parent_id
    FROM public.org_units parent JOIN chain child ON child.parent_id = parent.id
  )
  SELECT EXISTS (SELECT 1 FROM chain WHERE id = ancestor_unit_id)
$desc$;

CREATE OR REPLACE FUNCTION public.is_team_admin()
RETURNS boolean LANGUAGE sql STABLE
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.user_scope_assignments a WHERE a.user_id=auth.uid() AND a.is_active AND a.is_primary AND a.role='admin')
$fn$;
CREATE OR REPLACE FUNCTION public.is_global_admin()
RETURNS boolean LANGUAGE sql STABLE
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.user_scope_assignments a WHERE a.user_id=auth.uid() AND a.is_active AND a.role IN ('system_admin','national_admin'))
$fn$;
CREATE OR REPLACE FUNCTION public.can_access_org_unit(target_unit_id uuid)
RETURNS boolean LANGUAGE sql STABLE
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.user_scope_assignments a WHERE a.user_id=auth.uid() AND a.is_active AND
    (a.role IN ('system_admin','national_admin','admin','mis','it') OR public.org_unit_is_descendant(target_unit_id,a.org_unit_id)))
$fn$;
CREATE OR REPLACE FUNCTION public.sales_entry_actor_role()
RETURNS text LANGUAGE sql STABLE
AS $fn$
  SELECT CASE WHEN a.role='region_manager' THEN 'rsm' ELSE a.role END
  FROM public.user_scope_assignments a WHERE a.user_id=auth.uid() AND a.is_active AND a.is_primary LIMIT 1
$fn$;
CREATE OR REPLACE FUNCTION public.sales_entry_can_act_for_so(p_so_unit_id uuid)
RETURNS boolean LANGUAGE sql STABLE
AS $fn$ SELECT public.can_access_org_unit(p_so_unit_id) $fn$;
CREATE OR REPLACE FUNCTION public.has_role_panel_access(p_module text)
RETURNS boolean LANGUAGE sql STABLE
AS $fn$ SELECT true $fn$;
CREATE OR REPLACE FUNCTION public.has_role_permission(p_module text,p_action text)
RETURNS boolean LANGUAGE sql STABLE
AS $fn$ SELECT true $fn$;
CREATE OR REPLACE FUNCTION public.can_read_team_directory_row(p_employee_id text,p_zone text,p_division text,p_region text,p_area text)
RETURNS boolean LANGUAGE sql STABLE
AS $fn$ SELECT true $fn$;
CREATE OR REPLACE FUNCTION public.sku_stock_can_access_db_code(p_db_code text)
RETURNS boolean LANGUAGE sql STABLE
AS $fn$ SELECT true $fn$;
CREATE OR REPLACE FUNCTION public.supply_chain_has_active_concern_membership(p_user_id uuid,p_company_id uuid,p_concern_id uuid)
RETURNS boolean LANGUAGE sql STABLE
AS $fn$ SELECT true $fn$;
