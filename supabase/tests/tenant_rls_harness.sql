-- Disposable PostgreSQL RLS contract fixture.
-- This deliberately does NOT apply or modify production application migrations.
\set ON_ERROR_STOP on

SELECT current_setting('server_version_num')::integer >= 170000 AS postgres_17_or_newer
\gset
\if :postgres_17_or_newer
  \echo 'PostgreSQL 17+ confirmed'
\else
  \echo 'Expected PostgreSQL 17+'
  \quit 1
\endif

CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA tenant_harness;
CREATE TABLE tenant_harness.memberships (
  user_id uuid NOT NULL,
  company_id uuid NOT NULL,
  PRIMARY KEY (user_id, company_id)
);
CREATE TABLE tenant_harness.protected_records (
  id integer PRIMARY KEY,
  company_id uuid NOT NULL,
  payload text NOT NULL
);

INSERT INTO tenant_harness.memberships (user_id, company_id) VALUES
  ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('22222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

INSERT INTO tenant_harness.protected_records (id, company_id, payload) VALUES
  (1, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Company A private fixture'),
  (2, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Company B private fixture');

ALTER TABLE tenant_harness.protected_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_harness.protected_records FORCE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA tenant_harness TO authenticated;
GRANT SELECT ON tenant_harness.memberships, tenant_harness.protected_records TO authenticated;

CREATE POLICY tenant_membership_select ON tenant_harness.protected_records
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM tenant_harness.memberships AS m
      WHERE m.user_id = NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
        AND m.company_id = protected_records.company_id
    )
  );

-- User A can see only Company A's row.
SET ROLE authenticated;
SET request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
DO $$
DECLARE visible_rows integer;
BEGIN
  SELECT count(*) INTO visible_rows FROM tenant_harness.protected_records;
  IF visible_rows <> 1 THEN
    RAISE EXCEPTION 'User A expected 1 row, got %', visible_rows;
  END IF;
  IF EXISTS (SELECT 1 FROM tenant_harness.protected_records WHERE company_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') THEN
    RAISE EXCEPTION 'User A crossed into Company B';
  END IF;
END
$$;

-- User B can see only Company B's row.
SET request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
DO $$
DECLARE visible_rows integer;
BEGIN
  SELECT count(*) INTO visible_rows FROM tenant_harness.protected_records;
  IF visible_rows <> 1 THEN
    RAISE EXCEPTION 'User B expected 1 row, got %', visible_rows;
  END IF;
  IF EXISTS (SELECT 1 FROM tenant_harness.protected_records WHERE company_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') THEN
    RAISE EXCEPTION 'User B crossed into Company A';
  END IF;
END
$$;

-- A valid but unassigned user sees no tenant rows.
SET request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333';
DO $$
DECLARE visible_rows integer;
BEGIN
  SELECT count(*) INTO visible_rows FROM tenant_harness.protected_records;
  IF visible_rows <> 0 THEN
    RAISE EXCEPTION 'Unassigned user expected 0 rows, got %', visible_rows;
  END IF;
END
$$;

RESET ROLE;
\echo 'PASS: PostgreSQL RLS tenant-isolation fixture'
