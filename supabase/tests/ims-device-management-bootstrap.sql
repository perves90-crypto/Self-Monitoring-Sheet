-- Minimal Supabase-compatible schema for isolated IMS migration tests.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;

CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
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
  is_primary boolean NOT NULL DEFAULT true
);

GRANT SELECT ON public.user_scope_assignments, public.org_units TO authenticated;

CREATE OR REPLACE FUNCTION public.org_unit_is_descendant(target_unit_id uuid, ancestor_unit_id uuid)
RETURNS boolean LANGUAGE sql STABLE
AS $$
  WITH RECURSIVE chain AS (
    SELECT id, parent_id FROM public.org_units WHERE id = target_unit_id
    UNION ALL
    SELECT parent.id, parent.parent_id
    FROM public.org_units parent JOIN chain child ON child.parent_id = parent.id
  )
  SELECT EXISTS (SELECT 1 FROM chain WHERE id = ancestor_unit_id);
$$;
