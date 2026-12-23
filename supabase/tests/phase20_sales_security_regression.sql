-- Phase 20: isolated regression contracts derived from Phase 19 live catalog facts.
-- Synthetic PostgreSQL 17 fixture only. Never connects to Supabase or imports production rows.
\set ON_ERROR_STOP on
SELECT current_setting('server_version_num')::integer >= 170000 AS pg17 \gset
\if :pg17
  \echo 'PostgreSQL 17+ confirmed'
\else
  \quit 1
\endif

CREATE ROLE p20_anon NOLOGIN;
CREATE ROLE p20_authenticated NOLOGIN;
CREATE ROLE p20_service_role NOLOGIN;
CREATE SCHEMA phase20;

CREATE TABLE phase20.company_memberships (
  user_id uuid NOT NULL, company_id uuid NOT NULL, is_active boolean NOT NULL DEFAULT true,
  PRIMARY KEY(user_id,company_id)
);
CREATE TABLE phase20.daily_sales_entries (id integer PRIMARY KEY, company_id uuid NOT NULL, so_unit_id uuid NOT NULL, payload text NOT NULL);
CREATE TABLE phase20.sales_work_calendar (id integer PRIMARY KEY, company_id uuid NOT NULL, day_date date NOT NULL, is_working_day boolean NOT NULL);
CREATE TABLE phase20.work_calendar_days (id integer PRIMARY KEY, company_id uuid NOT NULL, so_unit_id uuid NOT NULL, day_date date NOT NULL);
CREATE TABLE phase20.audit_log (id integer PRIMARY KEY, company_id uuid NOT NULL, event_text text NOT NULL);
CREATE TABLE phase20.audit_trigger_probe (id integer PRIMARY KEY, event_text text NOT NULL);

INSERT INTO phase20.company_memberships VALUES
 ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true),
 ('22222222-2222-4222-8222-222222222222','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
INSERT INTO phase20.daily_sales_entries VALUES
 (1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000001','A sales'),
 (2,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b0000000-0000-4000-8000-000000000001','B sales');
INSERT INTO phase20.sales_work_calendar VALUES
 (1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','2026-12-23',true),
 (2,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','2026-12-23',false);
INSERT INTO phase20.work_calendar_days VALUES
 (1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000001','2026-12-23'),
 (2,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b0000000-0000-4000-8000-000000000001','2026-12-23');
INSERT INTO phase20.audit_log VALUES
 (1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','A audit event'),
 (2,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','B audit event');

CREATE FUNCTION phase20.current_user_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$ SELECT NULLIF(pg_catalog.current_setting('request.jwt.claim.sub',true),'')::uuid $$;

CREATE FUNCTION phase20.can_access_company(p_company uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, phase20
AS $$
 SELECT EXISTS (SELECT 1 FROM phase20.company_memberships m
 WHERE m.user_id=phase20.current_user_id() AND m.company_id=p_company AND m.is_active)
$$;
REVOKE ALL ON FUNCTION phase20.can_access_company(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION phase20.can_access_company(uuid) TO p20_authenticated;

CREATE FUNCTION phase20.audit_probe_trigger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, phase20
AS $$
BEGIN
 INSERT INTO phase20.audit_trigger_probe(id,event_text) VALUES (NEW.id,NEW.event_text);
 RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION phase20.audit_probe_trigger() FROM PUBLIC;
CREATE TRIGGER audit_probe_after_insert AFTER INSERT ON phase20.audit_log
FOR EACH ROW EXECUTE FUNCTION phase20.audit_probe_trigger();

DO $$
BEGIN
 IF NOT (SELECT prosecdef AND proconfig @> ARRAY['search_path=pg_catalog, phase20']
   FROM pg_proc WHERE oid='phase20.can_access_company(uuid)'::regprocedure) THEN
   RAISE EXCEPTION 'SECURITY DEFINER helper lacks fixed trusted search_path';
 END IF;
 IF has_function_privilege('p20_anon','phase20.can_access_company(uuid)','EXECUTE')
 OR EXISTS (SELECT 1 FROM pg_proc p, LATERAL aclexplode(COALESCE(p.proacl, acldefault('f',p.proowner))) a WHERE p.oid='phase20.can_access_company(uuid)'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE') THEN
   RAISE EXCEPTION 'Tenant helper executable by anon/PUBLIC';
 END IF;
 IF has_function_privilege('p20_anon','phase20.audit_probe_trigger()','EXECUTE')
 OR has_function_privilege('p20_authenticated','phase20.audit_probe_trigger()','EXECUTE')
 OR EXISTS (SELECT 1 FROM pg_proc p, LATERAL aclexplode(COALESCE(p.proacl, acldefault('f',p.proowner))) a WHERE p.oid='phase20.audit_probe_trigger()'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE') THEN
   RAISE EXCEPTION 'Trigger-only function has unnecessary direct EXECUTE';
 END IF;
END $$;

ALTER TABLE phase20.daily_sales_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE phase20.sales_work_calendar ENABLE ROW LEVEL SECURITY;
ALTER TABLE phase20.work_calendar_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE phase20.audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE phase20.daily_sales_entries FORCE ROW LEVEL SECURITY;
ALTER TABLE phase20.sales_work_calendar FORCE ROW LEVEL SECURITY;
ALTER TABLE phase20.work_calendar_days FORCE ROW LEVEL SECURITY;
ALTER TABLE phase20.audit_log FORCE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA phase20 TO p20_authenticated,p20_service_role;
GRANT SELECT ON phase20.daily_sales_entries,phase20.sales_work_calendar,phase20.work_calendar_days,phase20.audit_log TO p20_authenticated;
GRANT INSERT ON phase20.audit_log TO p20_service_role;
GRANT SELECT ON phase20.audit_trigger_probe TO p20_service_role;

CREATE POLICY daily_sales_tenant_read ON phase20.daily_sales_entries FOR SELECT TO p20_authenticated USING (phase20.can_access_company(company_id));
CREATE POLICY sales_calendar_tenant_read ON phase20.sales_work_calendar FOR SELECT TO p20_authenticated USING (phase20.can_access_company(company_id));
CREATE POLICY work_calendar_tenant_read ON phase20.work_calendar_days FOR SELECT TO p20_authenticated USING (phase20.can_access_company(company_id));
CREATE POLICY audit_tenant_read ON phase20.audit_log FOR SELECT TO p20_authenticated USING (phase20.can_access_company(company_id));
CREATE POLICY audit_service_append ON phase20.audit_log FOR INSERT TO p20_service_role WITH CHECK (true);

DO $$
BEGIN
 IF has_table_privilege('p20_anon','phase20.audit_log','SELECT')
 OR has_table_privilege('p20_anon','phase20.audit_log','INSERT')
 OR has_table_privilege('p20_authenticated','phase20.audit_log','INSERT')
 OR has_table_privilege('p20_authenticated','phase20.audit_log','UPDATE')
 OR has_table_privilege('p20_authenticated','phase20.audit_log','DELETE')
 OR has_table_privilege('p20_authenticated','phase20.audit_log','TRUNCATE') THEN
   RAISE EXCEPTION 'Audit relation ACL exceeds least-privilege contract';
 END IF;
 IF has_table_privilege('p20_anon','phase20.daily_sales_entries','SELECT')
 OR has_table_privilege('p20_authenticated','phase20.daily_sales_entries','INSERT')
 OR has_table_privilege('p20_authenticated','phase20.daily_sales_entries','UPDATE')
 OR has_table_privilege('p20_authenticated','phase20.daily_sales_entries','DELETE')
 OR has_table_privilege('p20_authenticated','phase20.daily_sales_entries','TRUNCATE') THEN
   RAISE EXCEPTION 'Daily sales relation ACL exceeds read-only contract';
 END IF;
END $$;

SET ROLE p20_authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
DO $$
BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM phase20.daily_sales_entries) <> ARRAY[1] THEN RAISE EXCEPTION 'Daily sales tenant isolation failed'; END IF;
 IF (SELECT array_agg(id ORDER BY id) FROM phase20.sales_work_calendar) <> ARRAY[1] THEN RAISE EXCEPTION 'Legacy global calendar read reproduced'; END IF;
 IF (SELECT array_agg(id ORDER BY id) FROM phase20.work_calendar_days) <> ARRAY[1] THEN RAISE EXCEPTION 'Work calendar tenant isolation failed'; END IF;
 IF (SELECT array_agg(id ORDER BY id) FROM phase20.audit_log) <> ARRAY[1] THEN RAISE EXCEPTION 'Audit log tenant isolation failed'; END IF;
END $$;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
DO $$
BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM phase20.daily_sales_entries) <> ARRAY[2] THEN RAISE EXCEPTION 'Company B daily sales isolation failed'; END IF;
 IF (SELECT array_agg(id ORDER BY id) FROM phase20.sales_work_calendar) <> ARRAY[2] THEN RAISE EXCEPTION 'Company B calendar isolation failed'; END IF;
 IF (SELECT array_agg(id ORDER BY id) FROM phase20.work_calendar_days) <> ARRAY[2] THEN RAISE EXCEPTION 'Company B work calendar isolation failed'; END IF;
 IF (SELECT array_agg(id ORDER BY id) FROM phase20.audit_log) <> ARRAY[2] THEN RAISE EXCEPTION 'Company B audit isolation failed'; END IF;
END $$;
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
DO $$
BEGIN
 IF (SELECT count(*) FROM phase20.daily_sales_entries) <> 0
 OR (SELECT count(*) FROM phase20.sales_work_calendar) <> 0
 OR (SELECT count(*) FROM phase20.work_calendar_days) <> 0
 OR (SELECT count(*) FROM phase20.audit_log) <> 0 THEN RAISE EXCEPTION 'Unassigned user can read tenant data'; END IF;
END $$;
RESET ROLE;

SET ROLE p20_authenticated;
DO $$
BEGIN
 BEGIN
  INSERT INTO phase20.audit_log VALUES (99,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','forbidden');
  RAISE EXCEPTION 'Authenticated audit write unexpectedly succeeded';
 EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: authenticated audit write denied';
 END;
END $$;
RESET ROLE;
SET ROLE p20_service_role;
INSERT INTO phase20.audit_log VALUES (3,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','service audit');
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM phase20.audit_trigger_probe WHERE id=3) THEN RAISE EXCEPTION 'Trigger failed after direct EXECUTE revoke'; END IF;
END $$;
RESET ROLE;

\echo 'PASS: Phase 20 Phase 19 sales/calendar/audit security regression contracts'
