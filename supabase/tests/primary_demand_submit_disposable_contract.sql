-- Disposable contract harness for Primary Demand submission.
-- Run ONLY in a throwaway PostgreSQL database/session with permission to create temp objects.
-- This script creates TEMP tables, asserts constraints, and rolls back. It does not touch public schema.
BEGIN;

CREATE TEMP TABLE fixture_tenants (
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  PRIMARY KEY (company_id, concern_id)
) ON COMMIT DROP;

CREATE TEMP TABLE fixture_parties (
  party_id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  db_point_id uuid NOT NULL,
  depot_id uuid NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (party_id, company_id, concern_id),
  FOREIGN KEY (company_id, concern_id)
    REFERENCES fixture_tenants(company_id, concern_id)
) ON COMMIT DROP;

CREATE TEMP TABLE fixture_memberships (
  user_id uuid NOT NULL,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, company_id, concern_id),
  FOREIGN KEY (company_id, concern_id)
    REFERENCES fixture_tenants(company_id, concern_id)
) ON COMMIT DROP;

CREATE TEMP TABLE fixture_skus (
  sku_id uuid PRIMARY KEY,
  dp_rate numeric(14,4) NOT NULL CHECK (dp_rate >= 0),
  pieces_per_carton integer CHECK (pieces_per_carton > 0),
  is_active boolean NOT NULL DEFAULT true
) ON COMMIT DROP;

CREATE TEMP TABLE fixture_depot_stock (
  depot_id uuid NOT NULL,
  sku_id uuid NOT NULL REFERENCES fixture_skus(sku_id),
  on_hand_cartons numeric(14,3) NOT NULL CHECK (on_hand_cartons >= 0),
  reserved_cartons numeric(14,3) NOT NULL DEFAULT 0 CHECK (reserved_cartons >= 0),
  PRIMARY KEY (depot_id, sku_id),
  CHECK (reserved_cartons <= on_hand_cartons)
) ON COMMIT DROP;

CREATE TEMP TABLE fixture_party_balances (
  party_id uuid PRIMARY KEY REFERENCES fixture_parties(party_id),
  available_balance numeric(16,2) NOT NULL CHECK (available_balance >= 0)
) ON COMMIT DROP;

CREATE TEMP TABLE fixture_orders (
  order_id uuid PRIMARY KEY,
  order_number text NOT NULL UNIQUE,
  party_id uuid NOT NULL,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  submitted_by uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('submitted')),
  total_amount numeric(16,2) NOT NULL CHECK (total_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (party_id, company_id, concern_id)
    REFERENCES fixture_parties(party_id, company_id, concern_id)
) ON COMMIT DROP;

CREATE TEMP TABLE fixture_order_requests (
  request_id uuid PRIMARY KEY,
  submitted_by uuid NOT NULL,
  company_id uuid NOT NULL,
  concern_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  state text NOT NULL CHECK (state IN
    ('requested','processing','completed','failed_retryable','manual_review')),
  order_id uuid UNIQUE REFERENCES fixture_orders(order_id),
  UNIQUE (submitted_by, company_id, concern_id, idempotency_key),
  FOREIGN KEY (company_id, concern_id)
    REFERENCES fixture_tenants(company_id, concern_id)
) ON COMMIT DROP;

CREATE TEMP TABLE fixture_order_lines (
  order_id uuid NOT NULL REFERENCES fixture_orders(order_id),
  sku_id uuid NOT NULL REFERENCES fixture_skus(sku_id),
  quantity_cartons numeric(14,3) NOT NULL CHECK (quantity_cartons > 0),
  dp_rate_snapshot numeric(14,4) NOT NULL CHECK (dp_rate_snapshot >= 0),
  line_amount numeric(16,2) NOT NULL CHECK (line_amount >= 0),
  PRIMARY KEY (order_id, sku_id)
) ON COMMIT DROP;

DO $$
DECLARE
  c1 uuid := '10000000-0000-0000-0000-000000000001';
  c2 uuid := '10000000-0000-0000-0000-000000000002';
  n1 uuid := '20000000-0000-0000-0000-000000000001';
  n2 uuid := '20000000-0000-0000-0000-000000000002';
  p1 uuid := '30000000-0000-0000-0000-000000000001';
  u1 uuid := '40000000-0000-0000-0000-000000000001';
  d1 uuid := '50000000-0000-0000-0000-000000000001';
  s1 uuid := '60000000-0000-0000-0000-000000000001';
  req1 uuid := '70000000-0000-0000-0000-000000000001';
  req2 uuid := '70000000-0000-0000-0000-000000000002';
  ord1 uuid := '80000000-0000-0000-0000-000000000001';
  key1 uuid := '90000000-0000-0000-0000-000000000001';
  hash1 text := repeat('a',64);
  failed boolean;
BEGIN
  INSERT INTO fixture_tenants VALUES (c1,n1), (c2,n2);
  INSERT INTO fixture_parties VALUES (p1,c1,n1,'31000000-0000-0000-0000-000000000001',d1,true);
  INSERT INTO fixture_memberships VALUES (u1,c1,n1,true);
  INSERT INTO fixture_skus VALUES (s1,125.5000,24,true);
  INSERT INTO fixture_depot_stock VALUES (d1,s1,100.000,0);
  INSERT INTO fixture_party_balances VALUES (p1,10000.00);

  -- Positive baseline: exact tenant, active membership, active party and SKU.
  IF NOT EXISTS (
    SELECT 1 FROM fixture_parties p
    JOIN fixture_memberships m USING (company_id,concern_id)
    JOIN fixture_skus s ON s.sku_id=s1 AND s.is_active
    WHERE p.party_id=p1 AND p.is_active AND m.user_id=u1 AND m.is_active
  ) THEN RAISE EXCEPTION 'baseline authorized tenant fixture failed'; END IF;

  -- Cross-tenant party insertion must fail the composite tenant FK.
  failed := false;
  BEGIN
    INSERT INTO fixture_orders VALUES
      ('81000000-0000-0000-0000-000000000001','BAD-TENANT',p1,c2,n2,u1,'submitted',1,now());
  EXCEPTION WHEN foreign_key_violation THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'cross-tenant party reference was accepted'; END IF;

  -- One idempotency key cannot be rebound to a different payload/request.
  INSERT INTO fixture_orders VALUES (ord1,'TEST-0001',p1,c1,n1,u1,'submitted',251,now());
  INSERT INTO fixture_order_requests VALUES (req1,u1,c1,n1,key1,hash1,'completed',ord1);
  failed := false;
  BEGIN
    INSERT INTO fixture_order_requests VALUES (req2,u1,c1,n1,key1,repeat('b',64),'requested',NULL);
  EXCEPTION WHEN unique_violation THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'duplicate idempotency key was accepted'; END IF;

  -- One order cannot be attached to two different requests.
  failed := false;
  BEGIN
    INSERT INTO fixture_order_requests VALUES
      (req2,u1,c1,n1,'90000000-0000-0000-0000-000000000002',repeat('c',64),'completed',ord1);
  EXCEPTION WHEN unique_violation THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'order was bound to multiple requests'; END IF;

  -- Invalid lifecycle state must fail.
  failed := false;
  BEGIN
    INSERT INTO fixture_order_requests VALUES
      (req2,u1,c1,n1,'90000000-0000-0000-0000-000000000003',hash1,'approved',NULL);
  EXCEPTION WHEN check_violation THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'unapproved request state was accepted'; END IF;

  -- Invalid quantity / negative balance / over-reservation must fail.
  failed := false;
  BEGIN
    INSERT INTO fixture_order_lines VALUES
      (ord1,s1,0,125.5000,0);
  EXCEPTION WHEN check_violation THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'zero order quantity was accepted'; END IF;

  failed := false;
  BEGIN
    UPDATE fixture_depot_stock SET reserved_cartons=101 WHERE depot_id=d1 AND sku_id=s1;
  EXCEPTION WHEN check_violation THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'reservation above on-hand stock was accepted'; END IF;

  failed := false;
  BEGIN
    UPDATE fixture_party_balances SET available_balance=-0.01 WHERE party_id=p1;
  EXCEPTION WHEN check_violation THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'negative available balance was accepted'; END IF;

  -- Server-derived DP snapshot contract: fixture rate, not a client-supplied TP value.
  INSERT INTO fixture_order_lines VALUES (ord1,s1,2.000,125.5000,251.00);
  IF (SELECT dp_rate_snapshot FROM fixture_order_lines WHERE order_id=ord1 AND sku_id=s1) <> 125.5000
  THEN RAISE EXCEPTION 'DP rate snapshot mismatch'; END IF;

  RAISE NOTICE 'PASS: tenant FK, idempotency uniqueness, request/order binding, state allowlist, quantity, stock reservation, balance, and DP snapshot constraints.';
END $$;

ROLLBACK;
