-- Phase 28: synthetic tenant-aware authorization and RLS contract.
-- Runs only in the disposable PostgreSQL service in GitHub Actions.
-- No production schema, employee, customer, stock, or Supabase credentials are used.
\set ON_ERROR_STOP on

SELECT current_setting('server_version_num')::integer >= 170000 AS pg17 \gset
\if :pg17
  \echo 'PostgreSQL 17+ confirmed'
\else
  \quit 1
\endif

CREATE ROLE p28_authenticated NOLOGIN;
CREATE ROLE p28_service_role NOLOGIN;
CREATE SCHEMA p28;

CREATE TABLE p28.tenants (
  id uuid PRIMARY KEY,
  tenant_code text UNIQUE NOT NULL
);
CREATE TABLE p28.memberships (
  tenant_id uuid NOT NULL REFERENCES p28.tenants(id),
  user_id uuid NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id,user_id)
);
CREATE TABLE p28.platform_admins (
  user_id uuid PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE p28.org_units (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES p28.tenants(id),
  parent_id uuid,
  unit_type text NOT NULL,
  UNIQUE (tenant_id,id),
  FOREIGN KEY (tenant_id,parent_id) REFERENCES p28.org_units(tenant_id,id)
);
CREATE TABLE p28.role_assignments (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role_key text NOT NULL CHECK (role_key IN ('tenant_admin','rsm','asm','so','mis','factory','depot','distribution_manager')),
  org_unit_id uuid,
  location_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  FOREIGN KEY (tenant_id,user_id) REFERENCES p28.memberships(tenant_id,user_id),
  FOREIGN KEY (tenant_id,org_unit_id) REFERENCES p28.org_units(tenant_id,id),
  CHECK (
    (role_key IN ('factory','depot') AND location_id IS NOT NULL AND org_unit_id IS NULL)
    OR (role_key NOT IN ('factory','depot') AND location_id IS NULL)
  )
);
CREATE TABLE p28.locations (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES p28.tenants(id),
  location_type text NOT NULL CHECK (location_type IN ('factory','depot')),
  location_code text NOT NULL,
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,location_type,location_code)
);
ALTER TABLE p28.role_assignments
  ADD CONSTRAINT role_location_fk FOREIGN KEY (tenant_id,location_id)
  REFERENCES p28.locations(tenant_id,id);

CREATE FUNCTION p28.current_user_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog
AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION p28.current_tenant_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog
AS $$ SELECT NULLIF(current_setting('request.jwt.claim.tenant_id',true),'')::uuid $$;

CREATE FUNCTION p28.is_platform_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,p28 AS $$
  SELECT EXISTS (SELECT 1 FROM p28.platform_admins p
    WHERE p.user_id=p28.current_user_id() AND p.is_active)
$$;
CREATE FUNCTION p28.has_active_tenant_membership(p_tenant uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,p28 AS $$
  SELECT p_tenant IS NOT NULL AND EXISTS (
    SELECT 1 FROM p28.memberships m
    WHERE m.tenant_id=p_tenant AND m.user_id=p28.current_user_id() AND m.is_active)
$$;
CREATE FUNCTION p28.has_tenant_role(p_tenant uuid,p_role text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,p28 AS $$
  SELECT p28.has_active_tenant_membership(p_tenant) AND EXISTS (
    SELECT 1 FROM p28.role_assignments a
    WHERE a.tenant_id=p_tenant AND a.user_id=p28.current_user_id()
      AND a.role_key=p_role AND a.is_active)
$$;
CREATE FUNCTION p28.can_access_org_unit(p_tenant uuid,p_target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,p28 AS $$
  SELECT p28.has_active_tenant_membership(p_tenant) AND EXISTS (
    SELECT 1
    FROM p28.role_assignments a
    WHERE a.tenant_id=p_tenant AND a.user_id=p28.current_user_id()
      AND a.is_active AND a.role_key IN ('tenant_admin','rsm','asm','so','mis')
      AND (
        a.role_key IN ('tenant_admin','mis')
        OR EXISTS (
          WITH RECURSIVE descendants(id,tenant_id) AS (
            SELECT u.id,u.tenant_id FROM p28.org_units u
            WHERE u.id=a.org_unit_id AND u.tenant_id=p_tenant
            UNION ALL
            SELECT c.id,c.tenant_id FROM p28.org_units c
            JOIN descendants d ON c.parent_id=d.id AND c.tenant_id=d.tenant_id
          )
          SELECT 1 FROM descendants d WHERE d.id=p_target AND d.tenant_id=p_tenant
        )
      )
  )
$$;
CREATE FUNCTION p28.can_access_location(p_tenant uuid,p_location uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,p28 AS $$
  SELECT p28.has_active_tenant_membership(p_tenant) AND EXISTS (
    SELECT 1 FROM p28.role_assignments a
    WHERE a.tenant_id=p_tenant AND a.user_id=p28.current_user_id()
      AND a.is_active AND (
        (a.role_key='tenant_admin')
        OR (a.role_key='distribution_manager' AND a.location_id IS NULL)
        OR (a.role_key IN ('factory','depot') AND a.location_id=p_location)
      )
  )
$$;
CREATE FUNCTION p28.assert_not_self_approval(p_submitter uuid,p_approver uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,p28 AS $$
BEGIN
  IF p_submitter IS NULL OR p_approver IS NULL OR p_submitter=p_approver
     OR p_approver IS DISTINCT FROM p28.current_user_id() THEN
    RAISE EXCEPTION 'Self-approval or actor mismatch denied' USING ERRCODE='42501';
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA p28 FROM PUBLIC;
GRANT EXECUTE ON FUNCTION p28.current_tenant_id() TO p28_authenticated;
GRANT EXECUTE ON FUNCTION p28.is_platform_admin() TO p28_authenticated;
GRANT EXECUTE ON FUNCTION p28.has_active_tenant_membership(uuid) TO p28_authenticated;
GRANT EXECUTE ON FUNCTION p28.has_tenant_role(uuid,text) TO p28_authenticated;
GRANT EXECUTE ON FUNCTION p28.can_access_org_unit(uuid,uuid) TO p28_authenticated;
GRANT EXECUTE ON FUNCTION p28.can_access_location(uuid,uuid) TO p28_authenticated;
GRANT EXECUTE ON FUNCTION p28.assert_not_self_approval(uuid,uuid) TO p28_authenticated;

INSERT INTO p28.tenants VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','TENANT-A'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','TENANT-B');
INSERT INTO p28.memberships VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000001',true), -- Tenant A admin
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000002',true), -- RSM A
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000003',true), -- ASM A
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000004',true), -- SO A
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000005',true), -- Factory A
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000006',true), -- Depot A
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000007',true), -- Distribution A
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','10000000-0000-4000-8000-000000000008',true), -- Tenant B admin
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000009',false), -- inactive A
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000010',true), -- dual A
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','10000000-0000-4000-8000-000000000010',true);
INSERT INTO p28.platform_admins VALUES
 ('10000000-0000-4000-8000-000000000099',true);

INSERT INTO p28.org_units VALUES
 ('a0000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',NULL,'zone'),
 ('a0000000-0000-4000-8000-000000000002','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000001','region'),
 ('a0000000-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000002','area'),
 ('a0000000-0000-4000-8000-000000000004','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000003','db_point'),
 ('a0000000-0000-4000-8000-000000000005','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000002','area'),
 ('b0000000-0000-4000-8000-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',NULL,'zone'),
 ('b0000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b0000000-0000-4000-8000-000000000001','region');
INSERT INTO p28.locations VALUES
 ('a1000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','factory','FAC-A'),
 ('a1000000-0000-4000-8000-000000000002','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','depot','DEP-A'),
 ('b1000000-0000-4000-8000-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','depot','DEP-B');
INSERT INTO p28.role_assignments(tenant_id,user_id,role_key,org_unit_id,location_id) VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000001','tenant_admin',NULL,NULL),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000002','rsm','a0000000-0000-4000-8000-000000000002',NULL),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000003','asm','a0000000-0000-4000-8000-000000000003',NULL),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000004','so','a0000000-0000-4000-8000-000000000004',NULL),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000005','factory',NULL,'a1000000-0000-4000-8000-000000000001'),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000006','depot',NULL,'a1000000-0000-4000-8000-000000000002'),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000007','distribution_manager',NULL,NULL),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','10000000-0000-4000-8000-000000000008','tenant_admin',NULL,NULL),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000009','tenant_admin',NULL,NULL),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000010','tenant_admin',NULL,NULL),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','10000000-0000-4000-8000-000000000010','tenant_admin',NULL,NULL);

CREATE TABLE p28.business_records (
  id integer PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES p28.tenants(id),
  org_unit_id uuid,
  payload text NOT NULL,
  FOREIGN KEY (tenant_id,org_unit_id) REFERENCES p28.org_units(tenant_id,id)
);
INSERT INTO p28.business_records VALUES
 (1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000004','A DB record'),
 (2,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000005','A sibling area'),
 (3,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b0000000-0000-4000-8000-000000000002','B region record');
CREATE TABLE p28.location_stock (
  id integer PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NOT NULL,
  quantity integer NOT NULL,
  FOREIGN KEY (tenant_id,location_id) REFERENCES p28.locations(tenant_id,id)
);
INSERT INTO p28.location_stock VALUES
 (1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1000000-0000-4000-8000-000000000001',500),
 (2,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1000000-0000-4000-8000-000000000002',120),
 (3,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b1000000-0000-4000-8000-000000000001',70);

ALTER TABLE p28.business_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE p28.business_records FORCE ROW LEVEL SECURITY;
ALTER TABLE p28.location_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE p28.location_stock FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA p28 TO p28_authenticated,p28_service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON p28.business_records,p28.location_stock TO p28_authenticated;
CREATE POLICY business_record_read ON p28.business_records FOR SELECT TO p28_authenticated
 USING (
   tenant_id=p28.current_tenant_id()
   AND p28.has_active_tenant_membership(tenant_id)
   AND (p28.is_platform_admin() OR p28.has_tenant_role(tenant_id,'tenant_admin')
     OR p28.can_access_org_unit(tenant_id,org_unit_id))
 );
CREATE POLICY business_record_insert ON p28.business_records FOR INSERT TO p28_authenticated
 WITH CHECK (
   tenant_id=p28.current_tenant_id()
   AND p28.has_active_tenant_membership(tenant_id)
   AND (p28.is_platform_admin() OR p28.has_tenant_role(tenant_id,'tenant_admin')
     OR p28.can_access_org_unit(tenant_id,org_unit_id))
 );
CREATE POLICY business_record_update ON p28.business_records FOR UPDATE TO p28_authenticated
 USING (
   tenant_id=p28.current_tenant_id()
   AND p28.has_active_tenant_membership(tenant_id)
   AND (p28.is_platform_admin() OR p28.has_tenant_role(tenant_id,'tenant_admin')
     OR p28.can_access_org_unit(tenant_id,org_unit_id))
 )
 WITH CHECK (
   tenant_id=p28.current_tenant_id()
   AND p28.has_active_tenant_membership(tenant_id)
   AND (p28.is_platform_admin() OR p28.has_tenant_role(tenant_id,'tenant_admin')
     OR p28.can_access_org_unit(tenant_id,org_unit_id))
 );
CREATE POLICY location_stock_read ON p28.location_stock FOR SELECT TO p28_authenticated
 USING (
   tenant_id=p28.current_tenant_id()
   AND p28.can_access_location(tenant_id,location_id)
 );
CREATE POLICY location_stock_write ON p28.location_stock FOR ALL TO p28_authenticated
 USING (
   tenant_id=p28.current_tenant_id()
   AND (p28.is_platform_admin() OR p28.has_tenant_role(tenant_id,'tenant_admin')
     OR p28.can_access_location(tenant_id,location_id))
 )
 WITH CHECK (
   tenant_id=p28.current_tenant_id()
   AND (p28.is_platform_admin() OR p28.has_tenant_role(tenant_id,'tenant_admin')
     OR p28.can_access_location(tenant_id,location_id))
 );

-- Factory/depot role must match actual location type; cross-tenant location FK is impossible.
CREATE FUNCTION p28.validate_location_role() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,p28 AS $p28$
DECLARE actual_type text;
BEGIN
 IF NEW.location_id IS NULL THEN RETURN NEW; END IF;
 SELECT location_type INTO actual_type FROM p28.locations
 WHERE tenant_id=NEW.tenant_id AND id=NEW.location_id;
 IF actual_type IS DISTINCT FROM NEW.role_key THEN
   RAISE EXCEPTION 'Role/location type mismatch' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $p28$;
CREATE TRIGGER validate_location_role BEFORE INSERT OR UPDATE ON p28.role_assignments
 FOR EACH ROW EXECUTE FUNCTION p28.validate_location_role();
DO $p28$
BEGIN
  BEGIN
    INSERT INTO p28.role_assignments(tenant_id,user_id,role_key,location_id)
    VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '10000000-0000-4000-8000-000000000005','factory',
      'a1000000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'Factory role accepted a Depot location';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS: Factory/Depot location role mismatch rejected';
  END;
END $p28$;

-- RLS assertions: every actor has a selected tenant context; no accidental A+B union.
SET ROLE p28_authenticated;
SET request.jwt.claim.tenant_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM p28.business_records) <> ARRAY[1,2] THEN RAISE EXCEPTION 'Tenant A Admin scope mismatch'; END IF;
 IF (SELECT count(*) FROM p28.business_records WHERE tenant_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') <> 0 THEN RAISE EXCEPTION 'Tenant A Admin read Tenant B'; END IF;
END $$;
-- Forged Tenant B insert while selected in A must be denied.
DO $$ BEGIN
 BEGIN
  INSERT INTO p28.business_records VALUES (20,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b0000000-0000-4000-8000-000000000002','forged');
  RAISE EXCEPTION 'Forged tenant insert unexpectedly succeeded';
 EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: forged tenant insert denied'; END;
END $$;

SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM p28.business_records) <> ARRAY[1,2] THEN RAISE EXCEPTION 'RSM assigned region subtree failed'; END IF;
END $$;
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000003';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM p28.business_records) <> ARRAY[1] THEN RAISE EXCEPTION 'ASM assigned area subtree failed'; END IF;
END $$;
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000004';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM p28.business_records) <> ARRAY[1] THEN RAISE EXCEPTION 'SO own DB Point scope failed'; END IF;
END $$;
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000005';
DO $$ BEGIN
 IF (SELECT sum(quantity) FROM p28.location_stock) <> 500 THEN RAISE EXCEPTION 'Factory saw non-assigned stock'; END IF;
END $$;
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000006';
DO $$ BEGIN
 IF (SELECT sum(quantity) FROM p28.location_stock) <> 120 THEN RAISE EXCEPTION 'Depot saw non-assigned stock'; END IF;
END $$;
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000007';
DO $$ BEGIN
 IF (SELECT sum(quantity) FROM p28.location_stock) <> 620 THEN RAISE EXCEPTION 'Distribution Manager crossed tenant boundary'; END IF;
END $$;
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000009';
DO $$ BEGIN
 IF (SELECT count(*) FROM p28.business_records) <> 0 THEN RAISE EXCEPTION 'Inactive member retained access'; END IF;
END $$;
-- A dual-tenant user sees only the tenant explicitly selected in the request.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000010';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM p28.business_records) <> ARRAY[1,2] THEN RAISE EXCEPTION 'Dual member A context leaked'; END IF;
END $$;
SET request.jwt.claim.tenant_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM p28.business_records) <> ARRAY[3] THEN RAISE EXCEPTION 'Dual member B context failed'; END IF;
END $$;
-- Legacy null-scope user and ordinary user with no membership both fail closed.
SET request.jwt.claim.tenant_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000088';
DO $$ BEGIN
 IF (SELECT count(*) FROM p28.business_records) <> 0 THEN RAISE EXCEPTION 'Unclassified null-scope user received access'; END IF;
END $$;
RESET ROLE;

-- Explicit platform authority is separate from tenant admin and only used in
-- the platform-level check; legacy role labels are not a platform grant.
SET ROLE p28_authenticated;
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000099';
DO $$ BEGIN
 IF NOT p28.is_platform_admin() THEN RAISE EXCEPTION 'Explicit platform admin grant not recognized'; END IF;
END $$;
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
DO $$ BEGIN
 IF p28.is_platform_admin() THEN RAISE EXCEPTION 'Tenant admin was implicitly promoted to platform admin'; END IF;
END $$;
-- Self-approval and forged approver identity are denied.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
DO $$ BEGIN
 IF NOT p28.assert_not_self_approval('10000000-0000-4000-8000-000000000004',
                                    '10000000-0000-4000-8000-000000000002') THEN
   RAISE EXCEPTION 'Valid independent approval rejected';
 END IF;
 BEGIN
  PERFORM p28.assert_not_self_approval('10000000-0000-4000-8000-000000000002',
                                       '10000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'Self-approval unexpectedly succeeded';
 EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: self-approval denied'; END;
 BEGIN
  PERFORM p28.assert_not_self_approval('10000000-0000-4000-8000-000000000004',
                                       '10000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'Forged approver identity unexpectedly succeeded';
 EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: forged approver identity denied'; END;
END $$;
RESET ROLE;

-- Cross-tenant hierarchy references fail at the composite FK boundary.
DO $$
BEGIN
 BEGIN
  INSERT INTO p28.org_units(id,tenant_id,parent_id,unit_type)
  VALUES ('b0000000-0000-4000-8000-000000000099',
          'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          'a0000000-0000-4000-8000-000000000001','region');
  RAISE EXCEPTION 'Cross-tenant hierarchy link unexpectedly succeeded';
 EXCEPTION WHEN foreign_key_violation THEN
  RAISE NOTICE 'PASS: cross-tenant hierarchy parent rejected';
 END;
END $$;

\echo 'PASS: Phase 28 tenant-aware authorization, hierarchy, location, and self-approval contracts'
