-- Phase 30D: isolated SECURITY DEFINER/trigger ACL regression contract.
-- Disposable PostgreSQL only. These are minimal contract fixtures, not production
-- function bodies and never connect to Supabase or use production credentials.
\set ON_ERROR_STOP on

SELECT current_setting('server_version_num')::integer >= 140000 AS supported_pg \gset
\if :supported_pg
  \echo 'Supported PostgreSQL version confirmed'
\else
  \quit 1
\endif

CREATE ROLE p30_anon NOLOGIN;
CREATE ROLE p30_authenticated NOLOGIN;
CREATE ROLE p30_service_role NOLOGIN;

-- Minimal tables matching the production trigger attachment points.
CREATE TABLE public.team_directory(id integer PRIMARY KEY, employee_id text, zone text, division text, region text, area text, db_point text);
CREATE TABLE public.daily_sales_entries(id integer PRIMARY KEY, so_unit_id uuid, entry_status text);
CREATE TABLE public.work_calendar_days(id integer PRIMARY KEY, so_unit_id uuid);
CREATE TABLE public.sales_entry_reports(id integer PRIMARY KEY);
CREATE TABLE public.user_scope_assignments(id integer PRIMARY KEY, role text, org_unit_id uuid, is_active boolean);
CREATE TABLE public.org_units(id integer PRIMARY KEY, parent_id integer, unit_type text);

-- Seven trigger/event-trigger functions: deliberately harmless fixture bodies.
CREATE FUNCTION public.audit_team_directory_change() RETURNS trigger LANGUAGE plpgsql AS $p30$
BEGIN
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$p30$;
CREATE FUNCTION public.fill_sales_hierarchy_snapshot() RETURNS trigger LANGUAGE plpgsql AS $p30$
BEGIN RETURN NEW; END
$p30$;
CREATE FUNCTION public.provision_team_directory_so_unit() RETURNS trigger LANGUAGE plpgsql AS $p30$
BEGIN RETURN NEW; END
$p30$;
CREATE FUNCTION public.sales_entry_snapshot_hierarchy() RETURNS trigger LANGUAGE plpgsql AS $p30$
BEGIN RETURN NEW; END
$p30$;
CREATE FUNCTION public.sync_team_directory_hierarchy() RETURNS trigger LANGUAGE plpgsql AS $p30$
BEGIN RETURN NEW; END
$p30$;
CREATE FUNCTION public.validate_user_scope_assignment() RETURNS trigger LANGUAGE plpgsql AS $p30$
BEGIN RETURN NEW; END
$p30$;
CREATE FUNCTION public.rls_auto_enable() RETURNS event_trigger LANGUAGE plpgsql AS $p30$
DECLARE command record;
BEGIN
  FOR command IN SELECT * FROM pg_event_trigger_ddl_commands() LOOP
    IF command.object_type = 'table' AND command.schema_name = 'public' THEN
      EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', command.object_identity);
    END IF;
  END LOOP;
END
$p30$;

-- Four authorization helpers remain callable by p30_authenticated clients while
-- PUBLIC and p30_anon lose access. Fixture return values are intentionally simple.
CREATE FUNCTION public.can_access_org_unit(uuid) RETURNS boolean LANGUAGE sql STABLE AS $p30$
  SELECT true
$p30$;
CREATE FUNCTION public.is_global_admin() RETURNS boolean LANGUAGE sql STABLE AS $p30$
  SELECT false
$p30$;
CREATE FUNCTION public.is_team_admin() RETURNS boolean LANGUAGE sql STABLE AS $p30$
  SELECT false
$p30$;
CREATE FUNCTION public.org_unit_is_descendant(uuid,uuid) RETURNS boolean LANGUAGE sql STABLE AS $p30$
  SELECT true
$p30$;

-- Attach the six ordinary trigger functions.
CREATE TRIGGER trg_audit_team_directory
AFTER INSERT OR UPDATE OR DELETE ON public.team_directory
FOR EACH ROW EXECUTE FUNCTION public.audit_team_directory_change();
CREATE TRIGGER trg_sales_hierarchy_snapshot
BEFORE INSERT OR UPDATE OF so_unit_id, entry_status ON public.daily_sales_entries
FOR EACH ROW EXECUTE FUNCTION public.fill_sales_hierarchy_snapshot();
CREATE TRIGGER trg_calendar_hierarchy_snapshot
BEFORE INSERT OR UPDATE OF so_unit_id ON public.work_calendar_days
FOR EACH ROW EXECUTE FUNCTION public.fill_sales_hierarchy_snapshot();
CREATE TRIGGER trg_provision_team_directory_so_unit
AFTER INSERT OR UPDATE OF employee_id, zone, division, region, area, db_point ON public.team_directory
FOR EACH ROW EXECUTE FUNCTION public.provision_team_directory_so_unit();
CREATE TRIGGER trg_sales_entry_snapshot_hierarchy
BEFORE INSERT ON public.sales_entry_reports
FOR EACH ROW EXECUTE FUNCTION public.sales_entry_snapshot_hierarchy();
CREATE TRIGGER trg_sync_team_directory_hierarchy
BEFORE INSERT OR UPDATE OF zone, division, region, area, db_point ON public.team_directory
FOR EACH ROW EXECUTE FUNCTION public.sync_team_directory_hierarchy();
CREATE TRIGGER trg_validate_user_scope_assignment
BEFORE INSERT OR UPDATE OF role, org_unit_id, is_active ON public.user_scope_assignments
FOR EACH ROW EXECUTE FUNCTION public.validate_user_scope_assignment();

CREATE EVENT TRIGGER ensure_rls
ON ddl_command_end
WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
EXECUTE FUNCTION public.rls_auto_enable();

-- Apply the proposed ACL policy in this disposable database only.
REVOKE ALL ON FUNCTION public.audit_team_directory_change() FROM PUBLIC, p30_anon, p30_authenticated;
REVOKE ALL ON FUNCTION public.fill_sales_hierarchy_snapshot() FROM PUBLIC, p30_anon, p30_authenticated;
REVOKE ALL ON FUNCTION public.provision_team_directory_so_unit() FROM PUBLIC, p30_anon, p30_authenticated;
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, p30_anon, p30_authenticated;
REVOKE ALL ON FUNCTION public.sales_entry_snapshot_hierarchy() FROM PUBLIC, p30_anon, p30_authenticated;
REVOKE ALL ON FUNCTION public.sync_team_directory_hierarchy() FROM PUBLIC, p30_anon, p30_authenticated;
REVOKE ALL ON FUNCTION public.validate_user_scope_assignment() FROM PUBLIC, p30_anon, p30_authenticated;

REVOKE ALL ON FUNCTION public.can_access_org_unit(uuid) FROM PUBLIC, p30_anon;
REVOKE ALL ON FUNCTION public.is_global_admin() FROM PUBLIC, p30_anon;
REVOKE ALL ON FUNCTION public.is_team_admin() FROM PUBLIC, p30_anon;
REVOKE ALL ON FUNCTION public.org_unit_is_descendant(uuid,uuid) FROM PUBLIC, p30_anon;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO p30_service_role;
GRANT EXECUTE ON FUNCTION public.can_access_org_unit(uuid) TO p30_authenticated;
GRANT EXECUTE ON FUNCTION public.is_global_admin() TO p30_authenticated;
GRANT EXECUTE ON FUNCTION public.is_team_admin() TO p30_authenticated;
GRANT EXECUTE ON FUNCTION public.org_unit_is_descendant(uuid,uuid) TO p30_authenticated;

-- ACL assertions for all 11 functions.
DO $p30$
DECLARE f regprocedure;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.audit_team_directory_change()'::regprocedure,
    'public.fill_sales_hierarchy_snapshot()'::regprocedure,
    'public.provision_team_directory_so_unit()'::regprocedure,
    'public.rls_auto_enable()'::regprocedure,
    'public.sales_entry_snapshot_hierarchy()'::regprocedure,
    'public.sync_team_directory_hierarchy()'::regprocedure,
    'public.validate_user_scope_assignment()'::regprocedure
  ] LOOP
    IF has_function_privilege('p30_anon', f, 'EXECUTE')
       OR has_function_privilege('p30_authenticated', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'Trigger-only function remains client-executable: %', f;
    END IF;
    IF NOT has_function_privilege('p30_service_role', f, 'EXECUTE')
       OR NOT has_function_privilege('postgres', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'Owner/service execution was not retained: %', f;
    END IF;
  END LOOP;

  FOREACH f IN ARRAY ARRAY[
    'public.can_access_org_unit(uuid)'::regprocedure,
    'public.is_global_admin()'::regprocedure,
    'public.is_team_admin()'::regprocedure,
    'public.org_unit_is_descendant(uuid,uuid)'::regprocedure
  ] LOOP
    IF has_function_privilege('p30_anon', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'Authorization helper remains p30_anon-executable: %', f;
    END IF;
    IF NOT has_function_privilege('p30_authenticated', f, 'EXECUTE')
       OR NOT has_function_privilege('p30_service_role', f, 'EXECUTE')
       OR NOT has_function_privilege('postgres', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'Authorization helper required execution grant missing: %', f;
    END IF;
  END LOOP;
END
$p30$;

-- Trigger execution must still work even though client roles cannot call
-- the trigger functions directly. DML grants are limited to this fixture.
GRANT USAGE ON SCHEMA public TO p30_authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.team_directory TO p30_authenticated;
GRANT INSERT, UPDATE ON public.daily_sales_entries, public.work_calendar_days,
  public.sales_entry_reports, public.user_scope_assignments TO p30_authenticated;
GRANT CREATE ON SCHEMA public TO p30_authenticated;

SET ROLE p30_authenticated;
DO $p30$
BEGIN
  BEGIN
    PERFORM public.audit_team_directory_change();
    RAISE EXCEPTION 'Direct trigger-function call unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: p30_authenticated direct trigger-function call denied';
  WHEN feature_not_supported THEN
    RAISE NOTICE 'PASS: trigger function cannot be directly invoked';
  END;
END
$p30$;
INSERT INTO public.team_directory VALUES (1,'E-1','WEST','KHULNA','JASHORE','JASHORE','DB-1');
UPDATE public.team_directory SET area='JHENAIDAH' WHERE id=1;
INSERT INTO public.daily_sales_entries VALUES (1,NULL,'draft');
INSERT INTO public.work_calendar_days VALUES (1,NULL);
INSERT INTO public.sales_entry_reports VALUES (1);
INSERT INTO public.user_scope_assignments VALUES (1,'so',NULL,true);
RESET ROLE;

-- Event trigger runs during DDL after client EXECUTE was revoked.
CREATE TABLE public.p30_event_trigger_probe(id integer);
DO $p30$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.p30_event_trigger_probe'::regclass) THEN
    RAISE EXCEPTION 'Event trigger did not enable RLS on newly created table';
  END IF;
END
$p30$;

-- Authenticated can still call the four helper functions used by RLS/RPCs.
SET ROLE p30_authenticated;
DO $p30$
BEGIN
  PERFORM public.can_access_org_unit(NULL);
  PERFORM public.is_global_admin();
  PERFORM public.is_team_admin();
  PERFORM public.org_unit_is_descendant(NULL,NULL);
END
$p30$;
RESET ROLE;

\echo 'PASS: Phase 30D 11-function ACL, trigger invocation, event-trigger, and helper compatibility contract'
