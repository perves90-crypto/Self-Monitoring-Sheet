-- Phase 36: disposable multi-Company duplicate-code isolation contract.
-- Synthetic architecture fixture only. It does NOT load or claim to test Production RPC bodies.
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END $$;

CREATE SCHEMA phase36;
GRANT USAGE ON SCHEMA phase36 TO authenticated;

CREATE TABLE phase36.companies (
  id uuid PRIMARY KEY,
  code text NOT NULL
);
CREATE TABLE phase36.concerns (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES phase36.companies(id),
  code text NOT NULL,
  UNIQUE (company_id, code)
);
CREATE TABLE phase36.memberships (
  user_id uuid NOT NULL,
  company_id uuid NOT NULL REFERENCES phase36.companies(id),
  concern_id uuid NOT NULL REFERENCES phase36.concerns(id),
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, company_id, concern_id)
);
CREATE TABLE phase36.role_assignments (
  user_id uuid NOT NULL,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  role_key text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  assigned_at timestamptz NOT NULL
);
CREATE TABLE phase36.org_units (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  unit_type text NOT NULL,
  code text NOT NULL,
  name text NOT NULL
);
CREATE TABLE phase36.stock_documents (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  db_point_code text NOT NULL,
  quantity numeric NOT NULL
);
CREATE TABLE phase36.reporting_cycles (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  cycle_code text NOT NULL
);

INSERT INTO phase36.companies VALUES
 ('10000000-0000-0000-0000-000000000001','TKF'),
 ('20000000-0000-0000-0000-000000000002','TKF');
INSERT INTO phase36.concerns VALUES
 ('10000000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000001','MAIN'),
 ('20000000-0000-0000-0000-000000000022','20000000-0000-0000-0000-000000000002','MAIN');
INSERT INTO phase36.memberships VALUES
 ('90000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000011',true),
 ('90000000-0000-0000-0000-000000000009','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000022',true);
INSERT INTO phase36.role_assignments VALUES
 ('90000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000011','asm',true,'2026-01-01'),
 ('90000000-0000-0000-0000-000000000009','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000022','rsm',true,'2026-02-01');
INSERT INTO phase36.org_units VALUES
 ('10000000-0000-0000-0000-000000000101','10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000011','db_point','DB-001','JASHORE'),
 ('20000000-0000-0000-0000-000000000202','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000022','db_point','DB-001','JASHORE');
INSERT INTO phase36.stock_documents VALUES
 ('10000000-0000-0000-0000-000000000301','10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000011','DB-001',12),
 ('20000000-0000-0000-0000-000000000302','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000022','DB-001',99);
INSERT INTO phase36.reporting_cycles VALUES
 ('10000000-0000-0000-0000-000000000401','10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000011','2026-12'),
 ('20000000-0000-0000-0000-000000000402','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000022','2026-12');

CREATE FUNCTION phase36.current_user_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog
AS $$ SELECT nullif(current_setting('phase36.user_id',true),'')::uuid $$;

CREATE FUNCTION phase36.is_member(p_company uuid,p_concern uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,phase36
AS $$
 SELECT EXISTS (
   SELECT 1 FROM phase36.memberships m
   WHERE m.user_id=phase36.current_user_id()
     AND m.company_id=p_company AND m.concern_id=p_concern AND m.active
 )
$$;

-- Test-only selected tenant context. In a real deployment this context MUST
-- be derived/set by a trusted server-side transaction or verified claim;
-- never trust a client-writable custom GUC as an authorization boundary.
CREATE FUNCTION phase36.is_selected_member(p_company uuid,p_concern uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,phase36
AS $$
 SELECT phase36.is_member(p_company,p_concern)
    AND nullif(current_setting('phase36.selected_company',true),'')::uuid = p_company
    AND nullif(current_setting('phase36.selected_concern',true),'')::uuid = p_concern
$$;

-- Demonstrates the ambiguity of the legacy tenantless "latest active role" pattern.
CREATE FUNCTION phase36.actor_role_tenantless() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,phase36
AS $$
 SELECT r.role_key FROM phase36.role_assignments r
 WHERE r.user_id=phase36.current_user_id() AND r.active
 ORDER BY r.assigned_at DESC LIMIT 1
$$;
-- Tenant-aware counterpart: requires the exact Company + Concern membership.
CREATE FUNCTION phase36.actor_role_scoped(p_company uuid,p_concern uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,phase36
AS $$
 SELECT r.role_key FROM phase36.role_assignments r
 WHERE r.user_id=phase36.current_user_id()
   AND r.company_id=p_company AND r.concern_id=p_concern AND r.active
   AND phase36.is_member(p_company,p_concern)
 ORDER BY r.assigned_at DESC LIMIT 1
$$;

ALTER TABLE phase36.stock_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE phase36.reporting_cycles ENABLE ROW LEVEL SECURITY;
CREATE POLICY stock_company_concern_scope ON phase36.stock_documents
 FOR SELECT TO authenticated USING (phase36.is_selected_member(company_id,concern_id));
CREATE POLICY cycle_company_concern_scope ON phase36.reporting_cycles
 FOR SELECT TO authenticated USING (phase36.is_selected_member(company_id,concern_id));

GRANT SELECT ON phase36.stock_documents,phase36.reporting_cycles TO authenticated;
GRANT EXECUTE ON FUNCTION phase36.current_user_id(),phase36.is_member(uuid,uuid),
 phase36.is_selected_member(uuid,uuid),phase36.actor_role_tenantless(),
 phase36.actor_role_scoped(uuid,uuid) TO authenticated;

SELECT set_config('phase36.user_id','90000000-0000-0000-0000-000000000009',false);
SELECT set_config('phase36.selected_company','10000000-0000-0000-0000-000000000001',false);
SELECT set_config('phase36.selected_concern','10000000-0000-0000-0000-000000000011',false);
SET ROLE authenticated;

DO $$
DECLARE
  v_role text;
  v_count integer;
BEGIN
  v_role := phase36.actor_role_scoped(
    '10000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000011'
  );
  IF v_role <> 'asm' THEN RAISE EXCEPTION 'FAIL: Company A scoped role expected asm, got %',v_role; END IF;

  v_role := phase36.actor_role_scoped(
    '20000000-0000-0000-0000-000000000002',
    '20000000-0000-0000-0000-000000000022'
  );
  IF v_role <> 'rsm' THEN RAISE EXCEPTION 'FAIL: Company B scoped role expected rsm, got %',v_role; END IF;

  v_role := phase36.actor_role_scoped(
    '30000000-0000-0000-0000-000000000003',
    '30000000-0000-0000-0000-000000000033'
  );
  IF v_role IS NOT NULL THEN RAISE EXCEPTION 'FAIL: non-member scoped role must be NULL'; END IF;

  SELECT count(*) INTO v_count FROM phase36.stock_documents;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL: expected exactly one visible stock row, got %',v_count; END IF;
  IF EXISTS (SELECT 1 FROM phase36.stock_documents WHERE quantity=99) THEN
    RAISE EXCEPTION 'FAIL: Company B stock leaked into Company A session';
  END IF;

  SELECT count(*) INTO v_count FROM phase36.reporting_cycles;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL: expected exactly one visible reporting cycle, got %',v_count; END IF;

  -- Switch the selected tenant within the same authenticated user session.
  PERFORM set_config('phase36.selected_company','20000000-0000-0000-0000-000000000002',false);
  PERFORM set_config('phase36.selected_concern','20000000-0000-0000-0000-000000000022',false);
  SELECT count(*) INTO v_count FROM phase36.stock_documents;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL: Company B selection should expose exactly one stock row, got %',v_count; END IF;
  IF NOT EXISTS (SELECT 1 FROM phase36.stock_documents WHERE quantity=99) THEN
    RAISE EXCEPTION 'FAIL: Company B selected stock row not visible';
  END IF;
  IF EXISTS (SELECT 1 FROM phase36.stock_documents WHERE quantity=12) THEN
    RAISE EXCEPTION 'FAIL: Company A stock leaked into Company B session';
  END IF;

  -- A valid membership without a selected tenant must expose no tenant rows.
  PERFORM set_config('phase36.selected_company','30000000-0000-0000-0000-000000000003',false);
  PERFORM set_config('phase36.selected_concern','30000000-0000-0000-0000-000000000033',false);
  SELECT count(*) INTO v_count FROM phase36.stock_documents;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: unselected/non-member tenant context exposed % rows',v_count; END IF;
END $$;

RESET ROLE;
SELECT 'PASS: scoped roles and selected-tenant RLS isolate duplicate-code Company + Concern fixtures' AS result;
