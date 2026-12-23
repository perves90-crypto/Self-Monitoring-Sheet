-- Phase 22: synthetic PostgreSQL 17 Host-to-Company and session-binding contracts.
-- This harness never connects to Supabase and contains no production identities or data.
\\set ON_ERROR_STOP on
SELECT current_setting('server_version_num')::integer >= 170000 AS pg17 \\gset
\\if :pg17
  \\echo 'PostgreSQL 17+ confirmed'
\\else
  \\quit 1
\\endif

CREATE ROLE p22_anon NOLOGIN;
CREATE ROLE p22_authenticated NOLOGIN;
CREATE ROLE p22_edge_runtime NOLOGIN;
CREATE SCHEMA phase22;

CREATE TABLE phase22.companies (
  id uuid PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE phase22.company_hosts (
  host text PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES phase22.companies(id),
  is_active boolean NOT NULL DEFAULT true,
  CHECK (host = lower(host)),
  CHECK (host !~ '[[:space:]/:]')
);
CREATE TABLE phase22.company_memberships (
  user_id uuid NOT NULL,
  company_id uuid NOT NULL REFERENCES phase22.companies(id),
  employee_code text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  PRIMARY KEY(user_id, company_id),
  UNIQUE(company_id, employee_code)
);
CREATE TABLE phase22.tenant_records (
  id integer PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES phase22.companies(id),
  payload text NOT NULL
);

INSERT INTO phase22.companies VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
INSERT INTO phase22.company_hosts VALUES
 ('alpha.example.test','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true),
 ('beta.example.test','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true),
 ('inactive.example.test','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
INSERT INTO phase22.company_memberships VALUES
 ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','EMP-001',true),
 ('22222222-2222-4222-8222-222222222222','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','EMP-001',true),
 ('33333333-3333-4333-8333-333333333333','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','EMP-002',false);
INSERT INTO phase22.tenant_records VALUES
 (1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Alpha private row'),
 (2,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Beta private row');

-- The edge/runtime role receives the canonical Host from the trusted ingress boundary.
-- Never pass a request-body, query-string, local-storage, or user-editable Host override.
CREATE FUNCTION phase22.resolve_company(p_canonical_host text) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, phase22
AS $$
DECLARE v_company uuid;
BEGIN
  IF p_canonical_host IS NULL OR btrim(p_canonical_host) = '' THEN
    RAISE EXCEPTION 'Host is required' USING ERRCODE='22023';
  END IF;
  SELECT h.company_id INTO v_company
  FROM phase22.company_hosts h
  JOIN phase22.companies c ON c.id=h.company_id
  WHERE h.host = lower(regexp_replace(btrim(p_canonical_host), '\\.$', ''))
    AND h.is_active AND c.is_active;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Unknown or inactive Company Host' USING ERRCODE='22023';
  END IF;
  RETURN v_company;
END $$;
REVOKE ALL ON FUNCTION phase22.resolve_company(text) FROM PUBLIC;
GRANT USAGE ON SCHEMA phase22 TO p22_edge_runtime,p22_authenticated;
GRANT EXECUTE ON FUNCTION phase22.resolve_company(text) TO p22_edge_runtime;

CREATE FUNCTION phase22.current_company_id() RETURNS uuid
LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
 SELECT NULLIF(pg_catalog.current_setting('request.jwt.claim.company_id',true),'')::uuid
$$;

CREATE FUNCTION phase22.can_access_company(p_company uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, phase22
AS $$
 SELECT EXISTS (
   SELECT 1 FROM phase22.company_memberships m
   WHERE m.user_id = NULLIF(pg_catalog.current_setting('request.jwt.claim.sub',true),'')::uuid
     AND m.company_id = p_company
     AND m.is_active
     AND m.company_id = phase22.current_company_id()
 )
$$;
REVOKE ALL ON FUNCTION phase22.can_access_company(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION phase22.can_access_company(uuid) TO p22_authenticated;
GRANT EXECUTE ON FUNCTION phase22.current_company_id() TO p22_authenticated;

ALTER TABLE phase22.tenant_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE phase22.tenant_records FORCE ROW LEVEL SECURITY;
GRANT SELECT ON phase22.tenant_records TO p22_authenticated;
CREATE POLICY tenant_record_read ON phase22.tenant_records
FOR SELECT TO p22_authenticated USING (phase22.can_access_company(company_id));

DO $$
BEGIN
 IF NOT (SELECT prosecdef AND proconfig @> ARRAY['search_path=pg_catalog, phase22']
   FROM pg_proc WHERE oid='phase22.resolve_company(text)'::regprocedure) THEN
   RAISE EXCEPTION 'Host resolver must be SECURITY DEFINER with fixed search_path';
 END IF;
 IF has_function_privilege('p22_anon','phase22.resolve_company(text)','EXECUTE')
 OR has_function_privilege('p22_authenticated','phase22.resolve_company(text)','EXECUTE')
 OR EXISTS (
   SELECT 1 FROM pg_proc p, LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
   WHERE p.oid='phase22.resolve_company(text)'::regprocedure
     AND a.grantee=0 AND a.privilege_type='EXECUTE'
 ) THEN RAISE EXCEPTION 'Host resolver exposed outside trusted edge runtime'; END IF;
 IF NOT (SELECT prosecdef AND proconfig @> ARRAY['search_path=pg_catalog, phase22']
   FROM pg_proc WHERE oid='phase22.can_access_company(uuid)'::regprocedure) THEN
   RAISE EXCEPTION 'Membership helper lacks fixed search_path';
 END IF;
END $$;

-- Canonical Host normalization: case-insensitive and one terminal DNS dot.
SET ROLE p22_edge_runtime;
DO $$
BEGIN
 IF phase22.resolve_company('ALPHA.EXAMPLE.TEST.') <> 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
 THEN RAISE EXCEPTION 'Canonical Host resolution failed'; END IF;
 IF phase22.resolve_company('beta.example.test') <> 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
 THEN RAISE EXCEPTION 'Company B Host resolution failed'; END IF;
 BEGIN
   PERFORM phase22.resolve_company('unknown.example.test');
   RAISE EXCEPTION 'Unknown Host was accepted';
 EXCEPTION WHEN SQLSTATE '22023' THEN RAISE NOTICE 'PASS: unknown Host rejected'; END;
 BEGIN
   PERFORM phase22.resolve_company('inactive.example.test');
   RAISE EXCEPTION 'Inactive Company Host was accepted';
 EXCEPTION WHEN SQLSTATE '22023' THEN RAISE NOTICE 'PASS: inactive Company rejected'; END;
 BEGIN
   PERFORM phase22.resolve_company('');
   RAISE EXCEPTION 'Empty Host was accepted';
 EXCEPTION WHEN SQLSTATE '22023' THEN RAISE NOTICE 'PASS: empty Host rejected'; END;
END $$;
RESET ROLE;

-- A user may share an employee code with a different Company, but not inside the same Company.
DO $$
BEGIN
 BEGIN
   INSERT INTO phase22.company_memberships
   VALUES ('44444444-4444-4444-8444-444444444444','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','EMP-001',true);
   RAISE EXCEPTION 'Duplicate employee code inside one Company was accepted';
 EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'PASS: same-Company employee duplicate rejected'; END;
 IF (SELECT count(*) FROM phase22.company_memberships WHERE employee_code='EMP-001') <> 2
 THEN RAISE EXCEPTION 'Cross-Company duplicate employee code should be isolated'; END IF;
END $$;

-- Session Company claim must agree with Host-resolved Company and active membership.
SET ROLE p22_authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
SET request.jwt.claim.company_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
DO $$
BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM phase22.tenant_records) <> ARRAY[1]
 THEN RAISE EXCEPTION 'Alpha session tenant isolation failed'; END IF;
END $$;
SET request.jwt.claim.company_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
DO $$
BEGIN
 IF (SELECT count(*) FROM phase22.tenant_records) <> 0
 THEN RAISE EXCEPTION 'Cross-Company session/token replay was accepted'; END IF;
END $$;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
SET request.jwt.claim.company_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
DO $$
BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM phase22.tenant_records) <> ARRAY[2]
 THEN RAISE EXCEPTION 'Beta session tenant isolation failed'; END IF;
END $$;
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
SET request.jwt.claim.company_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
DO $$
BEGIN
 IF (SELECT count(*) FROM phase22.tenant_records) <> 0
 THEN RAISE EXCEPTION 'Inactive membership accessed Company data'; END IF;
END $$;
RESET ROLE;

\\echo 'PASS: Phase 22 synthetic Host resolution, active Company, employee identity and session tenant-binding contracts'
