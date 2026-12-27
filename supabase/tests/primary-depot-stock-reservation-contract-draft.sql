-- NON-EXECUTABLE CONTRACT TEST DRAFT.
-- Run only in a disposable PostgreSQL database after the Primary order and
-- reservation drafts have been reconciled and installed there. Never production.
\set ON_ERROR_STOP on

DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'primary_depot_stock_reservations',
    'primary_depot_stock_reservation_events'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass('public.' || v_table) IS NULL THEN
      RAISE EXCEPTION 'Missing expected Primary reservation table: %', v_table;
    END IF;
    IF NOT (
      SELECT c.relrowsecurity FROM pg_class c
      WHERE c.oid = to_regclass('public.' || v_table)
    ) THEN
      RAISE EXCEPTION 'RLS is not enabled on %', v_table;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname='public' AND p.tablename=v_table
    ) THEN
      RAISE EXCEPTION 'Unexpected client policy exists on default-deny table %', v_table;
    END IF;
    IF has_table_privilege('anon','public.'||v_table,'SELECT')
       OR has_table_privilege('anon','public.'||v_table,'INSERT')
       OR has_table_privilege('authenticated','public.'||v_table,'SELECT')
       OR has_table_privilege('authenticated','public.'||v_table,'INSERT')
       OR has_table_privilege('authenticated','public.'||v_table,'UPDATE')
       OR has_table_privilege('authenticated','public.'||v_table,'DELETE') THEN
      RAISE EXCEPTION 'Client role has unexpected privilege on %',v_table;
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.primary_depot_stock_reservations'::regclass
      AND conname='primary_depot_reservation_order_fk'
  ) THEN RAISE EXCEPTION 'Missing tenant/distributor order FK'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.primary_depot_stock_reservations'::regclass
      AND conname='primary_depot_reservation_line_fk'
  ) THEN RAISE EXCEPTION 'Missing order-line/order/SKU composite FK'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.primary_depot_stock_reservations'::regclass
      AND conname='primary_depot_reservation_depot_fk'
  ) THEN RAISE EXCEPTION 'Missing tenant-bound Depot FK'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid='public.primary_depot_stock_reservation_events'::regclass
      AND tgname='trg_primary_depot_reservation_events_immutable'
      AND NOT tgisinternal
  ) THEN RAISE EXCEPTION 'Missing append-only reservation event trigger'; END IF;
END $$;

-- Required runtime tests before any RPC is enabled:
-- * cross-tenant/order/line/SKU/Depot/batch mismatch is rejected;
-- * repeated allocation key cannot create duplicate reservations;
-- * approval changes status on the same reservation row;
-- * partial dispatch decrements remaining quantity exactly once;
-- * terminal dispatched/released states require remaining_cartons = 0;
-- * reservation and dispatch are atomic with the source batch write;
-- * competing transactions cannot allocate more than batch availability;
-- * every source stock writer shares the same row-lock protocol.
\echo 'PASS: Primary reservation schema/RLS contract checks';
