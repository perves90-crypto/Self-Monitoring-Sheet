-- Phase 23: synthetic per-Concern Common Password isolation contracts.
-- Synthetic hashes/fingerprints only. No plaintext passwords, production secrets or Supabase access.
\set ON_ERROR_STOP on
SELECT current_setting('server_version_num')::integer >= 170000 AS pg17 \gset
\if :pg17
  \echo 'PostgreSQL 17+ confirmed'
\else
  \quit 1
\endif

CREATE ROLE p23_concern_admin NOLOGIN;
CREATE ROLE p23_platform_admin NOLOGIN;
CREATE ROLE p23_anon NOLOGIN;
CREATE SCHEMA phase23;

CREATE TABLE phase23.companies (
  id uuid PRIMARY KEY
);
CREATE TABLE phase23.concerns (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES phase23.companies(id),
  UNIQUE(company_id,id)
);
CREATE TABLE phase23.concern_common_passwords (
  concern_id uuid PRIMARY KEY REFERENCES phase23.concerns(id),
  password_hash bytea NOT NULL,
  password_fingerprint bytea NOT NULL UNIQUE,
  password_version integer NOT NULL DEFAULT 1 CHECK(password_version > 0),
  rotated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(octet_length(password_hash) >= 16),
  CHECK(octet_length(password_fingerprint) >= 16)
);
CREATE TABLE phase23.password_rotation_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  concern_id uuid NOT NULL REFERENCES phase23.concerns(id),
  changed_by text NOT NULL,
  password_version integer NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO phase23.companies VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
INSERT INTO phase23.concerns VALUES
 ('a1111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('a2222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('b1111111-1111-4111-8111-111111111111','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

-- Fixture values represent opaque Argon2id hashes and keyed HMAC fingerprints.
-- A production fingerprint must be HMAC-SHA-256 using a pepper held outside PostgreSQL.
INSERT INTO phase23.concern_common_passwords
 (concern_id,password_hash,password_fingerprint,password_version)
VALUES
 ('a1111111-1111-4111-8111-111111111111',decode(repeat('11',32),'hex'),decode(repeat('a1',32),'hex'),1),
 ('a2222222-2222-4222-8222-222222222222',decode(repeat('22',32),'hex'),decode(repeat('a2',32),'hex'),1),
 ('b1111111-1111-4111-8111-111111111111',decode(repeat('33',32),'hex'),decode(repeat('b1',32),'hex'),1);

ALTER TABLE phase23.concern_common_passwords ENABLE ROW LEVEL SECURITY;
ALTER TABLE phase23.concern_common_passwords FORCE ROW LEVEL SECURITY;
ALTER TABLE phase23.password_rotation_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE phase23.password_rotation_audit FORCE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA phase23 TO p23_concern_admin,p23_platform_admin;
GRANT SELECT(concern_id,password_version,rotated_at)
  ON phase23.concern_common_passwords TO p23_concern_admin,p23_platform_admin;
GRANT INSERT(concern_id,password_hash,password_fingerprint,password_version,rotated_at)
  ON phase23.concern_common_passwords TO p23_concern_admin,p23_platform_admin;
GRANT UPDATE(password_hash,password_fingerprint,password_version,rotated_at)
  ON phase23.concern_common_passwords TO p23_concern_admin,p23_platform_admin;
GRANT SELECT(concern_id,password_version,rotated_at)
  ON phase23.password_rotation_audit TO p23_concern_admin,p23_platform_admin;
GRANT INSERT(concern_id,changed_by,password_version)
  ON phase23.password_rotation_audit TO p23_concern_admin,p23_platform_admin;
GRANT USAGE,SELECT ON SEQUENCE phase23.password_rotation_audit_id_seq
  TO p23_concern_admin,p23_platform_admin;

CREATE POLICY concern_password_admin_scope ON phase23.concern_common_passwords
  FOR ALL TO p23_concern_admin
  USING (concern_id = NULLIF(current_setting('request.jwt.claim.concern_id',true),'')::uuid)
  WITH CHECK (concern_id = NULLIF(current_setting('request.jwt.claim.concern_id',true),'')::uuid);
CREATE POLICY concern_password_platform_scope ON phase23.concern_common_passwords
  FOR ALL TO p23_platform_admin USING (true) WITH CHECK (true);
CREATE POLICY rotation_audit_concern_scope ON phase23.password_rotation_audit
  FOR ALL TO p23_concern_admin
  USING (concern_id = NULLIF(current_setting('request.jwt.claim.concern_id',true),'')::uuid)
  WITH CHECK (concern_id = NULLIF(current_setting('request.jwt.claim.concern_id',true),'')::uuid);
CREATE POLICY rotation_audit_platform_scope ON phase23.password_rotation_audit
  FOR ALL TO p23_platform_admin USING (true) WITH CHECK (true);

DO $$
BEGIN
 IF has_column_privilege('p23_concern_admin','phase23.concern_common_passwords','password_hash','SELECT')
 OR has_column_privilege('p23_concern_admin','phase23.concern_common_passwords','password_fingerprint','SELECT')
 THEN RAISE EXCEPTION 'Concern Admin must not read password hash or fingerprint'; END IF;
 IF has_table_privilege('p23_anon','phase23.concern_common_passwords','SELECT')
 THEN RAISE EXCEPTION 'Anonymous role must not read password configuration'; END IF;
END $$;

-- Concern Admin can inspect only safe metadata for its own Concern.
SET ROLE p23_concern_admin;
SET request.jwt.claim.concern_id='a1111111-1111-4111-8111-111111111111';
DO $$
BEGIN
 IF (SELECT count(*) FROM phase23.concern_common_passwords) <> 1
 THEN RAISE EXCEPTION 'Concern Admin can see another Concern password metadata'; END IF;
 IF (SELECT count(*) FROM phase23.password_rotation_audit) <> 0
 THEN RAISE EXCEPTION 'Concern Admin can see another Concern audit rows'; END IF;
END $$;

-- A Concern cannot create or move a password record into a different Concern.
DO $$
BEGIN
 BEGIN
   INSERT INTO phase23.concern_common_passwords
    (concern_id,password_hash,password_fingerprint)
   VALUES ('a2222222-2222-4222-8222-222222222222',
     decode(repeat('44',32),'hex'),decode(repeat('c4',32),'hex'));
   RAISE EXCEPTION 'Cross-Concern password insert was accepted';
 EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: cross-Concern insert rejected'; END;
END $$;

-- A global unique keyed fingerprint prevents the same Common Password being reused
-- across any Concern, including sibling Concerns in one Company.
DO $$
BEGIN
 BEGIN
   INSERT INTO phase23.concern_common_passwords
    (concern_id,password_hash,password_fingerprint)
   VALUES ('a2222222-2222-4222-8222-222222222222',
     decode(repeat('55',32),'hex'),decode(repeat('a1',32),'hex'));
   RAISE EXCEPTION 'Duplicate Common Password fingerprint was accepted';
 EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'PASS: duplicate password fingerprint rejected globally'; END;
END $$;

UPDATE phase23.concern_common_passwords
 SET password_hash=decode(repeat('66',32),'hex'),
     password_fingerprint=decode(repeat('a3',32),'hex'),
     password_version=2,rotated_at=now()
 WHERE concern_id='a1111111-1111-4111-8111-111111111111';
INSERT INTO phase23.password_rotation_audit(concern_id,changed_by,password_version)
VALUES ('a1111111-1111-4111-8111-111111111111','synthetic-concern-admin',2);
RESET ROLE;

-- Platform Super Admin oversight is cross-Concern but still never reads secret material.
SET ROLE p23_platform_admin;
DO $$
BEGIN
 IF (SELECT count(*) FROM phase23.concern_common_passwords) <> 3
 THEN RAISE EXCEPTION 'Platform oversight cannot enumerate all Concern policies'; END IF;
 IF (SELECT count(*) FROM phase23.password_rotation_audit) <> 1
 THEN RAISE EXCEPTION 'Platform oversight cannot inspect rotation audit metadata'; END IF;
END $$;
RESET ROLE;

-- Database uniqueness is global across all Companies and Concerns.
DO $$
BEGIN
 BEGIN
   INSERT INTO phase23.concern_common_passwords
    (concern_id,password_hash,password_fingerprint)
   VALUES ('b1111111-1111-4111-8111-111111111111',
     decode(repeat('77',32),'hex'),decode(repeat('a3',32),'hex'));
   RAISE EXCEPTION 'Fingerprint reuse across Companies was accepted';
 EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'PASS: cross-Company fingerprint reuse rejected'; END;
END $$;

\echo 'PASS: Phase 23 synthetic per-Concern Common Password uniqueness, RLS, secret-column and audit contracts'
