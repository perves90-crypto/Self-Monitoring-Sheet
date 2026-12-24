-- Phase 24: Supply Chain factory/depot location-scope and ledger contracts.
-- Disposable PostgreSQL 17 fixture only. This is a synthetic contract test,
-- NOT the production schema and NEVER connects to Supabase.
\set ON_ERROR_STOP on

SELECT current_setting('server_version_num')::integer >= 170000 AS pg17 \gset
\if :pg17
  \echo 'PostgreSQL 17+ confirmed'
\else
  \quit 1
\endif

CREATE ROLE sc24_authenticated NOLOGIN;
CREATE ROLE sc24_service_role NOLOGIN;
CREATE SCHEMA sc24;

CREATE TABLE sc24.companies (
  id uuid PRIMARY KEY,
  company_code text UNIQUE NOT NULL
);
CREATE TABLE sc24.locations (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES sc24.companies(id),
  location_type text NOT NULL CHECK (location_type IN ('factory','depot','distributor')),
  location_code text NOT NULL,
  UNIQUE (company_id,id),
  UNIQUE (company_id,location_type,location_code)
);
CREATE TABLE sc24.role_assignments (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL,
  company_id uuid NOT NULL REFERENCES sc24.companies(id),
  role_key text NOT NULL CHECK (role_key IN ('factory','depot','distribution_manager')),
  location_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  FOREIGN KEY (company_id,location_id) REFERENCES sc24.locations(company_id,id),
  CHECK ((role_key='distribution_manager' AND location_id IS NULL)
      OR (role_key IN ('factory','depot') AND location_id IS NOT NULL))
);

CREATE FUNCTION sc24.validate_assignment_location() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, sc24 AS $$
DECLARE actual_type text;
BEGIN
  IF NEW.location_id IS NULL THEN RETURN NEW; END IF;
  SELECT location_type INTO actual_type FROM sc24.locations
   WHERE company_id=NEW.company_id AND id=NEW.location_id;
  IF actual_type IS DISTINCT FROM NEW.role_key THEN
    RAISE EXCEPTION 'role % cannot be assigned to location type %',NEW.role_key,actual_type
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_assignment_location
BEFORE INSERT OR UPDATE ON sc24.role_assignments
FOR EACH ROW EXECUTE FUNCTION sc24.validate_assignment_location();

INSERT INTO sc24.companies VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','COMP-A'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','COMP-B');
INSERT INTO sc24.locations VALUES
 ('a0000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','factory','FAC-A1'),
 ('a0000000-0000-4000-8000-000000000002','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','depot','DEP-A1'),
 ('a0000000-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','depot','DEP-A2'),
 ('b0000000-0000-4000-8000-000000000001','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','factory','FAC-B1'),
 ('b0000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','depot','DEP-B1');
INSERT INTO sc24.role_assignments(user_id,company_id,role_key,location_id) VALUES
 ('10000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','factory','a0000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000002','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','depot','a0000000-0000-4000-8000-000000000002'),
 ('10000000-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','distribution_manager',NULL),
 ('10000000-0000-4000-8000-000000000004','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','depot','b0000000-0000-4000-8000-000000000002');

-- A factory/depot role cannot be assigned to a location of the other type.
DO $$
BEGIN
  BEGIN
    INSERT INTO sc24.role_assignments(user_id,company_id,role_key,location_id)
    VALUES ('10000000-0000-4000-8000-000000000005',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','factory',
      'a0000000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'Factory role accepted a Depot location';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS: mismatched role/location rejected';
  END;
END $$;

CREATE FUNCTION sc24.current_user_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub',true),'')::uuid $$;

CREATE FUNCTION sc24.can_view_location(p_company uuid,p_location uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, sc24 AS $$
  SELECT EXISTS (
    SELECT 1 FROM sc24.role_assignments a
    WHERE a.user_id=sc24.current_user_id()
      AND a.company_id=p_company AND a.is_active
      AND (a.location_id=p_location
        OR (a.role_key='distribution_manager' AND a.location_id IS NULL))
  )
$$;
REVOKE ALL ON FUNCTION sc24.can_view_location(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sc24.can_view_location(uuid,uuid) TO sc24_authenticated;

CREATE TABLE sc24.inventory_batches (
  id integer PRIMARY KEY,
  company_id uuid NOT NULL,
  location_id uuid NOT NULL,
  sku_code text NOT NULL,
  quantity numeric(14,3) NOT NULL CHECK (quantity >= 0),
  FOREIGN KEY (company_id,location_id) REFERENCES sc24.locations(company_id,id)
);
CREATE TABLE sc24.inventory_ledger (
  id integer PRIMARY KEY,
  company_id uuid NOT NULL,
  location_id uuid NOT NULL,
  movement_type text NOT NULL,
  quantity numeric(14,3) NOT NULL,
  FOREIGN KEY (company_id,location_id) REFERENCES sc24.locations(company_id,id)
);
INSERT INTO sc24.inventory_batches VALUES
 (1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000001','SKU-1',500),
 (2,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000002','SKU-1',120),
 (3,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000003','SKU-1',80),
 (4,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b0000000-0000-4000-8000-000000000002','SKU-1',70);

INSERT INTO sc24.inventory_ledger VALUES
 (1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000002','factory_receipt',120);

CREATE FUNCTION sc24.reject_ledger_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'Inventory ledger is append-only' USING ERRCODE='55000';
END $$;
CREATE TRIGGER inventory_ledger_immutable
BEFORE UPDATE OR DELETE ON sc24.inventory_ledger
FOR EACH ROW EXECUTE FUNCTION sc24.reject_ledger_mutation();

ALTER TABLE sc24.locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE sc24.inventory_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE sc24.inventory_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE sc24.locations FORCE ROW LEVEL SECURITY;
ALTER TABLE sc24.inventory_batches FORCE ROW LEVEL SECURITY;
ALTER TABLE sc24.inventory_ledger FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA sc24 TO sc24_authenticated,sc24_service_role;
GRANT SELECT ON sc24.locations,sc24.inventory_batches,sc24.inventory_ledger TO sc24_authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON sc24.inventory_ledger TO sc24_service_role;
CREATE POLICY location_scope_read ON sc24.locations FOR SELECT TO sc24_authenticated
 USING (sc24.can_view_location(company_id,id));
CREATE POLICY batch_scope_read ON sc24.inventory_batches FOR SELECT TO sc24_authenticated
 USING (sc24.can_view_location(company_id,location_id));
CREATE POLICY ledger_scope_read ON sc24.inventory_ledger FOR SELECT TO sc24_authenticated
 USING (sc24.can_view_location(company_id,location_id));
CREATE POLICY ledger_service_mutation ON sc24.inventory_ledger FOR ALL TO sc24_service_role
 USING (true) WITH CHECK (true);

-- Factory user sees only assigned Factory; Depot user sees only assigned Depot.
SET ROLE sc24_authenticated;
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM sc24.locations) <> ARRAY['a0000000-0000-4000-8000-000000000001'::uuid] THEN
   RAISE EXCEPTION 'Factory user escaped assigned Factory scope';
 END IF;
 IF (SELECT sum(quantity) FROM sc24.inventory_batches) <> 500 THEN
   RAISE EXCEPTION 'Factory user saw non-factory stock';
 END IF;
END $$;
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM sc24.locations) <> ARRAY['a0000000-0000-4000-8000-000000000002'::uuid] THEN
   RAISE EXCEPTION 'Depot user escaped assigned Depot scope';
 END IF;
 IF (SELECT sum(quantity) FROM sc24.inventory_batches) <> 120 THEN
   RAISE EXCEPTION 'Depot user saw other location stock';
 END IF;
END $$;
-- Distribution Manager sees all locations in Company A, never Company B.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000003';
DO $$ BEGIN
 IF (SELECT count(*) FROM sc24.locations) <> 3 THEN
   RAISE EXCEPTION 'Distribution Manager must see all three Company A locations';
 END IF;
 IF (SELECT sum(quantity) FROM sc24.inventory_batches) <> 700 THEN
   RAISE EXCEPTION 'Distribution Manager must not see Company B inventory';
 END IF;
END $$;
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000004';
DO $$ BEGIN
 IF (SELECT count(*) FROM sc24.locations) <> 1
 OR (SELECT sum(quantity) FROM sc24.inventory_batches) <> 70 THEN
   RAISE EXCEPTION 'Company B Depot scope leaked or failed';
 END IF;
END $$;
RESET ROLE;

-- Ledger is append-only even for the trusted mutation role.
SET ROLE sc24_service_role;
DO $$
BEGIN
  BEGIN
    UPDATE sc24.inventory_ledger SET quantity=999 WHERE id=1;
    RAISE EXCEPTION 'Ledger UPDATE unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    RAISE NOTICE 'PASS: ledger UPDATE blocked';
  END;
  BEGIN
    DELETE FROM sc24.inventory_ledger WHERE id=1;
    RAISE EXCEPTION 'Ledger DELETE unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    RAISE NOTICE 'PASS: ledger DELETE blocked';
  END;
END $$;
RESET ROLE;

\echo 'PASS: Phase 24 Supply Chain factory/depot location isolation and ledger contracts'
