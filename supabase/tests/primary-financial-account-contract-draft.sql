-- NON-EXECUTABLE CONTRACT TEST DRAFT.
-- Run only in a disposable PostgreSQL database after the Primary financial
-- draft is reviewed and installed there. NEVER run against production.
\set ON_ERROR_STOP on

DO $$
DECLARE v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'primary_credit_accounts','primary_online_payments','primary_credit_reservations',
    'primary_credit_reservation_payments','primary_credit_adjustments','primary_ledger_entries'
  ] LOOP
    IF to_regclass('public.'||v_table) IS NULL THEN
      RAISE EXCEPTION 'Missing expected financial table: %',v_table;
    END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('public.'||v_table)) THEN
      RAISE EXCEPTION 'RLS is not enabled on %',v_table;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=v_table) THEN
      RAISE EXCEPTION 'Unexpected client policy on default-deny table %',v_table;
    END IF;
  END LOOP;
END $$;

DO $$
DECLARE v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'primary_credit_accounts','primary_online_payments','primary_credit_reservations',
    'primary_credit_adjustments','primary_ledger_entries'
  ] LOOP
    IF has_table_privilege('anon','public.'||v_table,'SELECT')
      OR has_table_privilege('authenticated','public.'||v_table,'INSERT')
      OR has_table_privilege('authenticated','public.'||v_table,'UPDATE')
      OR has_table_privilege('authenticated','public.'||v_table,'DELETE') THEN
      RAISE EXCEPTION 'Unexpected client privilege on %',v_table;
    END IF;
  END LOOP;
END $$;

-- Required runtime RPC tests before activating any account:
-- * NULL Credit Limit differs from zero Credit Limit.
-- * Every newly created account remains setup_required and cannot reserve orders.
-- * No opening amount is inferred from Supply Chain deposits, stock, or sales.
-- * A credit-limit account uses Advance + min(Unused Credit, remaining formal limit).
-- * Verified payments posted to Advance are never counted a second time.
-- * A no-limit account counts only verified, unallocated payments plus balances.
-- * Pending, unverified, failed, reversed, reserved, and allocated funds contribute zero.
-- * A one-paisa over-cap order is rejected, including Admin/Finance attempts.
-- * Concurrent reservations serialize and cannot overspend the account/payment.
-- * Every payment-funded reservation has an explicit child allocation row tied to the same tenant and Distributor.
-- * Sum of active child allocations equals reserved/allocated payment amounts; over-allocation is rejected atomically.
-- * Payment and credit-account rows are locked in a deterministic order during concurrent reservation.
-- * Payment references and reservation keys cannot be replayed.
-- * Ledger and approved credit-adjustment UPDATE/DELETE are rejected; corrections are compensating entries.
-- * Cross-tenant and cross-Distributor reads/writes are rejected.
-- * Opening import dry-run is read-only; failed batch rolls back completely.
\echo 'PASS: Primary financial draft RLS and client-privilege contract checks';
