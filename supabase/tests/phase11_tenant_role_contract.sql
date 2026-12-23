-- Phase 11: application-informed tenant and reporting-role contract.
-- Disposable PostgreSQL 17 fixture only. This is NOT the production schema/policy.


CREATE SCHEMA tenant_phase11;
CREATE ROLE phase11_authenticated NOLOGIN;

CREATE TABLE tenant_phase11.companies (
  id uuid PRIMARY KEY,
  company_code text UNIQUE NOT NULL
);
CREATE TABLE tenant_phase11.concerns (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES tenant_phase11.companies(id),
  concern_code text NOT NULL,
  UNIQUE (company_id, id),
  UNIQUE (company_id, concern_code)
);
CREATE TABLE tenant_phase11.platform_operators (
  user_id uuid PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE tenant_phase11.company_memberships (
  user_id uuid NOT NULL,
  company_id uuid NOT NULL REFERENCES tenant_phase11.companies(id),
  membership_role text NOT NULL CHECK (membership_role = 'company_admin'),
  is_active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, company_id)
);
CREATE TABLE tenant_phase11.concern_memberships (
  user_id uuid NOT NULL,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  membership_role text NOT NULL CHECK (membership_role = 'concern_admin'),
  is_active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, company_id, concern_id),
  FOREIGN KEY (company_id, concern_id)
    REFERENCES tenant_phase11.concerns(company_id, id)
);
CREATE TABLE tenant_phase11.operational_memberships (
  user_id uuid NOT NULL,
  company_id uuid NOT NULL REFERENCES tenant_phase11.companies(id),
  concern_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('so','asm','rsm','agm','mis','pm','head_of_sales','admin','system_admin')),
  is_active boolean NOT NULL DEFAULT true,
  FOREIGN KEY (company_id, concern_id)
    REFERENCES tenant_phase11.concerns(company_id, id),
  PRIMARY KEY (user_id, company_id, concern_id, role)
);
CREATE TABLE tenant_phase11.org_units (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES tenant_phase11.companies(id),
  parent_id uuid,
  unit_type text NOT NULL CHECK (unit_type IN ('zone','region','asm_area','db_point','so')),
  UNIQUE (company_id, id),
  FOREIGN KEY (company_id, parent_id)
    REFERENCES tenant_phase11.org_units(company_id, id)
);
CREATE TABLE tenant_phase11.role_scopes (
  user_id uuid NOT NULL,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  role text NOT NULL,
  org_unit_id uuid,
  PRIMARY KEY (user_id, company_id, concern_id, role),
  FOREIGN KEY (company_id, concern_id)
    REFERENCES tenant_phase11.concerns(company_id, id),
  FOREIGN KEY (company_id, org_unit_id)
    REFERENCES tenant_phase11.org_units(company_id, id)
);
CREATE TABLE tenant_phase11.protected_records (
  id integer PRIMARY KEY,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  org_unit_id uuid NOT NULL,
  payload text NOT NULL,
  FOREIGN KEY (company_id, concern_id)
    REFERENCES tenant_phase11.concerns(company_id, id),
  FOREIGN KEY (company_id, org_unit_id)
    REFERENCES tenant_phase11.org_units(company_id, id)
);

INSERT INTO tenant_phase11.companies VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','COMP-A'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','COMP-B');
INSERT INTO tenant_phase11.concerns VALUES
 ('a1111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','A1'),
 ('a2222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','A2'),
 ('b1111111-1111-4111-8111-111111111111','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','B1');

-- Company A hierarchy: Zone Z1 -> Region R1 -> Area AR1 -> DB D1 -> SO S1;
-- plus sibling Area AR2 under R1 and Region R2 under Z1. Company B is separate.
INSERT INTO tenant_phase11.org_units VALUES
 ('a0000001-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',NULL,'zone'),
 ('a0000001-0000-4000-8000-000000000002','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000001-0000-4000-8000-000000000001','region'),
 ('a0000001-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000001-0000-4000-8000-000000000002','asm_area'),
 ('a0000001-0000-4000-8000-000000000004','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000001-0000-4000-8000-000000000003','db_point'),
 ('a0000001-0000-4000-8000-000000000005','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000001-0000-4000-8000-000000000004','so'),
 ('a0000001-0000-4000-8000-000000000006','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000001-0000-4000-8000-000000000002','asm_area'),
 ('a0000001-0000-4000-8000-000000000007','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000001-0000-4000-8000-000000000001','region'),
 ('b0000001-0000-4000-8000-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',NULL,'zone'),
 ('b0000001-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b0000001-0000-4000-8000-000000000001','region');

-- Users: 1 platform, 2 company admin A, 3 concern admin A1, 4 SO, 5 ASM,
-- 6 RSM, 7 AGM/zone, 8 MIS, 9 PM, 10 Head of Sales,
-- 11 legacy admin, 12 legacy system_admin, 13 Company B admin, 14 unassigned.
INSERT INTO tenant_phase11.platform_operators VALUES
 ('10000000-0000-4000-8000-000000000001',true);
INSERT INTO tenant_phase11.company_memberships VALUES
 ('10000000-0000-4000-8000-000000000002','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','company_admin',true),
 ('10000000-0000-4000-8000-000000000013','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','company_admin',true);
INSERT INTO tenant_phase11.concern_memberships VALUES
 ('10000000-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','concern_admin',true);
INSERT INTO tenant_phase11.operational_memberships VALUES
 ('10000000-0000-4000-8000-000000000004','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','so',true),
 ('10000000-0000-4000-8000-000000000005','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','asm',true),
 ('10000000-0000-4000-8000-000000000006','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','rsm',true),
 ('10000000-0000-4000-8000-000000000007','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','agm',true),
 ('10000000-0000-4000-8000-000000000008','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','mis',true),
 ('10000000-0000-4000-8000-000000000009','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','pm',true),
 ('10000000-0000-4000-8000-000000000010','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','head_of_sales',true),
 ('10000000-0000-4000-8000-000000000011','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','admin',true),
 ('10000000-0000-4000-8000-000000000012','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','system_admin',true);
-- AGM is assigned the same Zone across both Company A concerns.
INSERT INTO tenant_phase11.operational_memberships VALUES
 ('10000000-0000-4000-8000-000000000007','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a2222222-2222-4222-8222-222222222222','agm',true);
INSERT INTO tenant_phase11.role_scopes VALUES
 ('10000000-0000-4000-8000-000000000004','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','so','a0000001-0000-4000-8000-000000000005'),
 ('10000000-0000-4000-8000-000000000005','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','asm','a0000001-0000-4000-8000-000000000003'),
 ('10000000-0000-4000-8000-000000000006','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','rsm','a0000001-0000-4000-8000-000000000002'),
 ('10000000-0000-4000-8000-000000000007','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','agm','a0000001-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000008','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','mis',NULL),
 ('10000000-0000-4000-8000-000000000009','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','pm',NULL),
 ('10000000-0000-4000-8000-000000000010','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','head_of_sales',NULL);
INSERT INTO tenant_phase11.role_scopes VALUES
 ('10000000-0000-4000-8000-000000000007','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a2222222-2222-4222-8222-222222222222','agm','a0000001-0000-4000-8000-000000000001');

INSERT INTO tenant_phase11.protected_records VALUES
 (1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','a0000001-0000-4000-8000-000000000005','A1 SO record'),
 (2,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1111111-1111-4111-8111-111111111111','a0000001-0000-4000-8000-000000000006','A1 sibling area record'),
 (3,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a2222222-2222-4222-8222-222222222222','a0000001-0000-4000-8000-000000000007','A2 other region record'),
 (4,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b1111111-1111-4111-8111-111111111111','b0000001-0000-4000-8000-000000000002','B1 record');

CREATE FUNCTION tenant_phase11.current_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true),'')::uuid
$$;

CREATE FUNCTION tenant_phase11.can_read_record(p_company uuid,p_concern uuid,p_unit uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, tenant_phase11 AS $$
DECLARE uid uuid := tenant_phase11.current_user_id();
BEGIN
  IF uid IS NULL THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM tenant_phase11.platform_operators p WHERE p.user_id=uid AND p.is_active) THEN
    RETURN true;
  END IF;
  IF EXISTS (SELECT 1 FROM tenant_phase11.company_memberships m
    WHERE m.user_id=uid AND m.company_id=p_company AND m.is_active AND m.membership_role='company_admin') THEN
    RETURN true;
  END IF;
  IF EXISTS (SELECT 1 FROM tenant_phase11.concern_memberships m
    WHERE m.user_id=uid AND m.company_id=p_company AND m.concern_id=p_concern
      AND m.is_active AND m.membership_role='concern_admin') THEN
    RETURN true;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM tenant_phase11.operational_memberships m
    JOIN tenant_phase11.role_scopes s
      ON s.user_id=m.user_id AND s.company_id=m.company_id
     AND s.concern_id=m.concern_id AND s.role=m.role
    WHERE m.user_id=uid AND m.company_id=p_company AND m.concern_id=p_concern AND m.is_active
      AND (
        (m.role IN ('mis','pm','head_of_sales'))
        OR (
          m.role IN ('so','asm','rsm','agm')
          AND EXISTS (
            WITH RECURSIVE visible_units(id) AS (
              SELECT s.org_unit_id
              UNION ALL
              SELECT child.id FROM tenant_phase11.org_units child
              JOIN visible_units parent ON child.parent_id=parent.id
              WHERE child.company_id=p_company
            )
            SELECT 1 FROM visible_units WHERE id=p_unit
          )
        )
      )
  );
END;
$$;

ALTER TABLE tenant_phase11.protected_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_phase11.protected_records FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA tenant_phase11 TO phase11_authenticated;
GRANT SELECT ON tenant_phase11.protected_records TO phase11_authenticated;
GRANT EXECUTE ON FUNCTION tenant_phase11.current_user_id() TO phase11_authenticated;
GRANT EXECUTE ON FUNCTION tenant_phase11.can_read_record(uuid,uuid,uuid) TO phase11_authenticated;
REVOKE ALL ON FUNCTION tenant_phase11.can_read_record(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tenant_phase11.can_read_record(uuid,uuid,uuid) TO phase11_authenticated;
CREATE POLICY tenant_role_select ON tenant_phase11.protected_records
  FOR SELECT TO phase11_authenticated
  USING (tenant_phase11.can_read_record(company_id,concern_id,org_unit_id));

-- Execute one identity at a time and assert exact visible record IDs.
SET ROLE phase11_authenticated;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM tenant_phase11.protected_records) <> ARRAY[1,2,3,4] THEN RAISE EXCEPTION 'Platform operator must see all tenants'; END IF;
END $$;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000002';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM tenant_phase11.protected_records) <> ARRAY[1,2,3] THEN RAISE EXCEPTION 'Company Admin A must see all Company A concerns only'; END IF;
END $$;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000003';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM tenant_phase11.protected_records) <> ARRAY[1,2] THEN RAISE EXCEPTION 'Concern Admin A1 must see only assigned concern'; END IF;
END $$;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000004';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM tenant_phase11.protected_records) <> ARRAY[1] THEN RAISE EXCEPTION 'SO must see own SO subtree only'; END IF;
END $$;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000005';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM tenant_phase11.protected_records) <> ARRAY[1] THEN RAISE EXCEPTION 'ASM must see assigned area subtree only'; END IF;
END $$;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000006';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM tenant_phase11.protected_records) <> ARRAY[1,2] THEN RAISE EXCEPTION 'RSM must see assigned region subtree only'; END IF;
END $$;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000007';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM tenant_phase11.protected_records) <> ARRAY[1,2,3] THEN RAISE EXCEPTION 'AGM must see assigned Zone only'; END IF;
END $$;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000008';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM tenant_phase11.protected_records) <> ARRAY[1,2] THEN RAISE EXCEPTION 'MIS must see assigned concern within company'; END IF;
END $$;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000009';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM tenant_phase11.protected_records) <> ARRAY[1,2] THEN RAISE EXCEPTION 'PM must match MIS visibility'; END IF;
END $$;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000010';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM tenant_phase11.protected_records) <> ARRAY[1,2] THEN RAISE EXCEPTION 'Head of Sales must match MIS visibility'; END IF;
END $$;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000011';
DO $$ BEGIN
 IF (SELECT count(*) FROM tenant_phase11.protected_records) <> 0 THEN RAISE EXCEPTION 'Legacy admin role must not imply platform access'; END IF;
END $$;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000012';
DO $$ BEGIN
 IF (SELECT count(*) FROM tenant_phase11.protected_records) <> 0 THEN RAISE EXCEPTION 'Legacy system_admin role must not imply platform access'; END IF;
END $$;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000013';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM tenant_phase11.protected_records) <> ARRAY[4] THEN RAISE EXCEPTION 'Company Admin B must see only Company B'; END IF;
END $$;
SET request.jwt.claim.sub = '10000000-0000-4000-8000-000000000014';
DO $$ BEGIN
 IF (SELECT count(*) FROM tenant_phase11.protected_records) <> 0 THEN RAISE EXCEPTION 'Unassigned user must see no records'; END IF;
END $$;
RESET ROLE;

-- Composite tenant FK rejects cross-company concern/unit substitution.
DO $$
BEGIN
  BEGIN
    INSERT INTO tenant_phase11.protected_records VALUES
      (99,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
       'b1111111-1111-4111-8111-111111111111',
       'a0000001-0000-4000-8000-000000000005','invalid cross-tenant link');
    RAISE EXCEPTION 'Cross-company concern reference unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'PASS: cross-company concern reference rejected';
  END;
END $$;

\echo 'PASS: Phase 11 tenant authority and sales-role scope contract'
