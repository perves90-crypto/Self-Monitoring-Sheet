-- Phase 30G: legacy organization-scope and Sales/SKU authorization regression.
-- Disposable PostgreSQL fixture only. It deliberately reproduces the current
-- legacy helper semantics; it does not connect to or mutate Supabase production.
\set ON_ERROR_STOP on

CREATE ROLE p30g_authenticated NOLOGIN;
CREATE SCHEMA p30g;

CREATE TABLE p30g.org_units (
  id uuid PRIMARY KEY,
  parent_id uuid REFERENCES p30g.org_units(id),
  unit_type text NOT NULL,
  code text,
  name text,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE p30g.user_scope_assignments (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL,
  role text NOT NULL,
  org_unit_id uuid REFERENCES p30g.org_units(id),
  is_active boolean NOT NULL DEFAULT true,
  is_primary boolean NOT NULL DEFAULT false
);
CREATE TABLE p30g.role_permissions (
  role text NOT NULL,
  module text NOT NULL,
  action text NOT NULL,
  is_allowed boolean NOT NULL DEFAULT false
);

CREATE FUNCTION p30g.auth_uid() RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog
AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub',true),'')::uuid $$;

CREATE FUNCTION p30g.org_unit_is_descendant(candidate_id uuid, ancestor_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,p30g AS $$
  WITH RECURSIVE tree(id) AS (
    SELECT ancestor_id
    UNION ALL
    SELECT child.id FROM p30g.org_units child JOIN tree parent ON child.parent_id=parent.id
  )
  SELECT EXISTS(SELECT 1 FROM tree WHERE id=candidate_id)
$$;

-- Exact current production semantics, namespaced for the isolated harness.
CREATE FUNCTION p30g.can_access_org_unit(target_unit_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,p30g AS $$
  SELECT EXISTS (
    SELECT 1 FROM p30g.user_scope_assignments a
    WHERE a.user_id=p30g.auth_uid() AND a.is_active
      AND (
        a.role IN ('system_admin','national_admin','admin','mis','it')
        OR (target_unit_id IS NOT NULL AND a.org_unit_id IS NOT NULL
            AND p30g.org_unit_is_descendant(target_unit_id,a.org_unit_id))
      )
  )
$$;

CREATE FUNCTION p30g.is_global_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,p30g AS $$
  SELECT EXISTS (
    SELECT 1 FROM p30g.user_scope_assignments a
    WHERE a.user_id=p30g.auth_uid() AND a.is_active
      AND a.role IN ('system_admin','national_admin')
  )
$$;

CREATE FUNCTION p30g.is_team_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,p30g AS $$
  SELECT EXISTS (
    SELECT 1 FROM p30g.user_scope_assignments a
    WHERE a.user_id=p30g.auth_uid() AND a.is_active
      AND a.is_primary AND a.role='admin'
  )
$$;

CREATE FUNCTION p30g.sales_entry_can_act_for_so(p_so_unit_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,p30g AS $$
  SELECT EXISTS (
    SELECT 1 FROM p30g.user_scope_assignments a
    WHERE a.user_id=p30g.auth_uid() AND a.is_active AND a.is_primary
      AND (
        (a.role='so' AND a.org_unit_id=p_so_unit_id)
        OR (a.role IN ('asm','rsm','division_manager')
            AND p30g.org_unit_is_descendant(p_so_unit_id,a.org_unit_id))
      )
  )
$$;

CREATE FUNCTION p30g.sku_stock_can_access_db_code(p_db_code text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,p30g AS $$
  SELECT p30g.is_team_admin() OR p30g.is_global_admin()
    OR EXISTS (
      SELECT 1 FROM p30g.org_units db
      WHERE db.unit_type='db_point' AND db.is_active
        AND (upper(btrim(db.code))=upper(btrim(coalesce(p_db_code,'')))
             OR upper(btrim(db.name))=upper(btrim(coalesce(p_db_code,''))))
        AND (
          p30g.can_access_org_unit(db.id)
          OR EXISTS (
            SELECT 1 FROM p30g.user_scope_assignments so_assignment
            JOIN p30g.org_units so_unit ON so_unit.id=so_assignment.org_unit_id
            WHERE so_assignment.user_id=p30g.auth_uid()
              AND so_assignment.is_active AND so_assignment.is_primary
              AND so_assignment.role='so' AND so_unit.unit_type='so'
              AND so_unit.parent_id=db.id
          )
        )
    )
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA p30g FROM PUBLIC;
GRANT USAGE ON SCHEMA p30g TO p30g_authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA p30g TO p30g_authenticated;
GRANT SELECT ON p30g.org_units,p30g.user_scope_assignments,p30g.role_permissions TO p30g_authenticated;

INSERT INTO p30g.org_units(id,parent_id,unit_type,code,name) VALUES
 ('a0000000-0000-4000-8000-000000000001',NULL,'zone','WEST','WEST'),
 ('a0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001','region','JASHORE','JASHORE'),
 ('a0000000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-000000000002','area','JASHORE','JASHORE AREA'),
 ('a0000000-0000-4000-8000-000000000004','a0000000-0000-4000-8000-000000000003','db_point','DB-JAS','JASHORE DB'),
 ('a0000000-0000-4000-8000-000000000005','a0000000-0000-4000-8000-000000000004','so','SO-1','SO ONE'),
 ('a0000000-0000-4000-8000-000000000006','a0000000-0000-4000-8000-000000000002','area','JHEN','JHENAIDAH AREA'),
 ('a0000000-0000-4000-8000-000000000007','a0000000-0000-4000-8000-000000000006','db_point','DB-JHE','JHENAIDAH DB'),
 ('b0000000-0000-4000-8000-000000000001',NULL,'zone','EAST','EAST'),
 ('b0000000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-000000000001','region','OTHER','OTHER REGION'),
 ('b0000000-0000-4000-8000-000000000003','b0000000-0000-4000-8000-000000000002','area','OTHER','OTHER AREA'),
 ('b0000000-0000-4000-8000-000000000004','b0000000-0000-4000-8000-000000000003','db_point','DB-OTHER','OTHER DB');

-- Fixed identities: admin, mis, it, system admin, national admin, RSM,
-- ASM, SO, inactive admin, and ordinary user.
INSERT INTO p30g.user_scope_assignments(user_id,role,org_unit_id,is_active,is_primary) VALUES
 ('10000000-0000-4000-8000-000000000001','admin',NULL,true,true),
 ('10000000-0000-4000-8000-000000000002','mis',NULL,true,true),
 ('10000000-0000-4000-8000-000000000003','it',NULL,true,true),
 ('10000000-0000-4000-8000-000000000004','system_admin',NULL,true,true),
 ('10000000-0000-4000-8000-000000000005','national_admin',NULL,true,true),
 ('10000000-0000-4000-8000-000000000006','rsm','a0000000-0000-4000-8000-000000000002',true,true),
 ('10000000-0000-4000-8000-000000000007','asm','a0000000-0000-4000-8000-000000000003',true,true),
 ('10000000-0000-4000-8000-000000000008','so','a0000000-0000-4000-8000-000000000005',true,true),
 ('10000000-0000-4000-8000-000000000009','admin',NULL,false,true),
 ('10000000-0000-4000-8000-000000000010','so','a0000000-0000-4000-8000-000000000005',true,false);

SET ROLE p30g_authenticated;

-- Legacy bypass-role behavior is deliberately recorded, not silently altered.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
DO $$ BEGIN
 IF NOT p30g.can_access_org_unit('b0000000-0000-4000-8000-000000000004') THEN
   RAISE EXCEPTION 'Legacy admin bypass contract changed';
 END IF;
 IF NOT p30g.is_team_admin() THEN RAISE EXCEPTION 'Primary active admin not recognized'; END IF;
 IF p30g.is_global_admin() THEN RAISE EXCEPTION 'Tenant admin incorrectly treated as global admin'; END IF;
 RAISE NOTICE 'PASS: active primary admin legacy/global distinction';
END $$;

SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
DO $$ BEGIN
 IF NOT p30g.can_access_org_unit('b0000000-0000-4000-8000-000000000004') THEN
   RAISE EXCEPTION 'Legacy MIS bypass contract changed';
 END IF;
 IF p30g.is_global_admin() THEN RAISE EXCEPTION 'MIS incorrectly treated as global admin'; END IF;
 RAISE NOTICE 'PASS: MIS legacy bypass remains distinct from global admin';
END $$;

SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000003';
DO $$ BEGIN
 IF NOT p30g.can_access_org_unit('b0000000-0000-4000-8000-000000000004') THEN
   RAISE EXCEPTION 'Legacy IT bypass contract changed';
 END IF;
 IF p30g.is_global_admin() THEN RAISE EXCEPTION 'IT incorrectly treated as global admin'; END IF;
 RAISE NOTICE 'PASS: IT legacy bypass remains distinct from global admin';
END $$;

SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000004';
DO $$ BEGIN
 IF NOT p30g.is_global_admin() OR NOT p30g.can_access_org_unit('b0000000-0000-4000-8000-000000000004') THEN
   RAISE EXCEPTION 'System admin contract failed';
 END IF;
 RAISE NOTICE 'PASS: system_admin global access';
END $$;

SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000005';
DO $$ BEGIN
 IF NOT p30g.is_global_admin() OR NOT p30g.can_access_org_unit('b0000000-0000-4000-8000-000000000004') THEN
   RAISE EXCEPTION 'National admin contract failed';
 END IF;
 RAISE NOTICE 'PASS: national_admin global access';
END $$;

-- Hierarchical Sales scope: RSM sees descendants, ASM only own subtree, SO only own unit.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000006';
DO $$ BEGIN
 IF NOT p30g.sales_entry_can_act_for_so('a0000000-0000-4000-8000-000000000005') THEN
   RAISE EXCEPTION 'RSM could not act for subordinate SO';
 END IF;
 IF p30g.sales_entry_can_act_for_so('b0000000-0000-4000-8000-000000000004') THEN
   RAISE EXCEPTION 'RSM crossed region hierarchy';
 END IF;
 IF NOT p30g.sku_stock_can_access_db_code('DB-JAS') THEN
   RAISE EXCEPTION 'RSM could not access descendant DB stock';
 END IF;
 IF p30g.sku_stock_can_access_db_code('DB-OTHER') THEN
   RAISE EXCEPTION 'RSM crossed DB stock scope';
 END IF;
 RAISE NOTICE 'PASS: RSM Sales and SKU stock hierarchy';
END $$;

SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000007';
DO $$ BEGIN
 IF NOT p30g.sales_entry_can_act_for_so('a0000000-0000-4000-8000-000000000005') THEN
   RAISE EXCEPTION 'ASM could not act for own SO';
 END IF;
 IF p30g.sales_entry_can_act_for_so('a0000000-0000-4000-8000-000000000007') THEN
   RAISE EXCEPTION 'ASM crossed area hierarchy';
 END IF;
 IF NOT p30g.sku_stock_can_access_db_code('DB-JAS') OR p30g.sku_stock_can_access_db_code('DB-JHE') THEN
   RAISE EXCEPTION 'ASM SKU stock scope mismatch';
 END IF;
 RAISE NOTICE 'PASS: ASM Sales and SKU stock hierarchy';
END $$;

SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000008';
DO $$ BEGIN
 IF NOT p30g.sales_entry_can_act_for_so('a0000000-0000-4000-8000-000000000005') THEN
   RAISE EXCEPTION 'SO could not act for own unit';
 END IF;
 IF p30g.sales_entry_can_act_for_so('a0000000-0000-4000-8000-000000000005') IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'SO own unit exact match failed';
 END IF;
 IF p30g.sales_entry_can_act_for_so('a0000000-0000-4000-8000-000000000007') THEN
   RAISE EXCEPTION 'SO crossed to another DB Point';
 END IF;
 IF NOT p30g.sku_stock_can_access_db_code('DB-JAS') OR p30g.sku_stock_can_access_db_code('DB-JHE') THEN
   RAISE EXCEPTION 'SO SKU stock parent-DB scope mismatch';
 END IF;
 RAISE NOTICE 'PASS: SO own Sales and parent DB stock scope';
END $$;

-- Inactive legacy assignment does not confer admin access.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000009';
DO $$ BEGIN
 IF p30g.can_access_org_unit('b0000000-0000-4000-8000-000000000004')
    OR p30g.is_team_admin() OR p30g.is_global_admin() THEN
   RAISE EXCEPTION 'Inactive admin assignment retained access';
 END IF;
 RAISE NOTICE 'PASS: inactive admin assignment denied';
END $$;

-- Non-primary SO does not satisfy Sales action or direct SO stock scope.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000010';
DO $$ BEGIN
 IF p30g.sales_entry_can_act_for_so('a0000000-0000-4000-8000-000000000005') THEN
   RAISE EXCEPTION 'Non-primary SO unexpectedly gained Sales action scope';
 END IF;
 IF p30g.sku_stock_can_access_db_code('DB-JAS') THEN
   RAISE EXCEPTION 'Non-primary SO unexpectedly gained stock scope';
 END IF;
 RAISE NOTICE 'PASS: non-primary SO assignment denied';
END $$;

RESET ROLE;
\echo 'PASS: Phase 30G legacy scope, Sales hierarchy, and SKU Stock access regression contracts'
