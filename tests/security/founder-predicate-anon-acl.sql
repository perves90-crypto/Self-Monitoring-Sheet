-- Disposable PostgreSQL ACL contract test.
-- Mirrors the current Production grants and applies the proposed one-role revoke.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_founder_system_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$ SELECT false $$;

REVOKE ALL ON FUNCTION public.is_founder_system_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_founder_system_owner() TO anon, authenticated, service_role;

-- Proposed minimal remediation: remove only anonymous EXECUTE.
REVOKE EXECUTE ON FUNCTION public.is_founder_system_owner() FROM anon;

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.is_founder_system_owner()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anon still has EXECUTE';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.is_founder_system_owner()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: authenticated EXECUTE was not preserved';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.is_founder_system_owner()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: service_role EXECUTE was not preserved';
  END IF;
  IF NOT has_function_privilege('postgres', 'public.is_founder_system_owner()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: owner EXECUTE was not preserved';
  END IF;
END
$$;

SELECT 'PASS: anon EXECUTE revoked; authenticated, service_role and owner EXECUTE preserved' AS result;
