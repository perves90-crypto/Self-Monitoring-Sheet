#!/usr/bin/env bash
# Primary Order / Invoice V3 disposable test runner.
# Runs catalog assertions and synthetic fixtures against an already-prepared
# disposable database. It NEVER applies migrations or the V3 draft.
set -Eeuo pipefail

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"

: "\${DISPOSABLE_DATABASE_URL:?Set DISPOSABLE_DATABASE_URL to a local disposable PostgreSQL database}"
: "\${PRIMARY_FIXTURE_COMPANY_ID:?Missing synthetic company UUID}"
: "\${PRIMARY_FIXTURE_CONCERN_ID:?Missing synthetic concern UUID}"
: "\${PRIMARY_FIXTURE_DISTRIBUTOR_ID:?Missing synthetic distributor UUID}"
: "\${PRIMARY_FIXTURE_LOCATION_ID:?Missing synthetic distributor location UUID}"
: "\${PRIMARY_FIXTURE_ACTOR_USER_ID:?Missing synthetic auth user UUID}"
: "\${PRIMARY_FIXTURE_SKU_ID:?Missing synthetic SKU UUID}"
: "\${PRIMARY_FIXTURE_SECOND_SKU_ID:?Missing second synthetic SKU UUID}"

command -v psql >/dev/null 2>&1 || { echo "FAIL: psql is required" >&2; exit 127; }

for file in \
  supabase/tests/primary-order-invoice-v3-catalog-assertions.sql \
  supabase/tests/primary-order-invoice-v3-disposable-fixtures.sql \
  supabase/tests/primary-order-invoice-v3-concurrency-session.sql; do
  [[ -f "$file" ]] || { echo "FAIL: missing test file: $file" >&2; exit 2; }
done

# Fail closed: require loopback server address AND a clearly named disposable DB.
IDENTITY="$(psql "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -Atqc \
  "select coalesce(inet_server_addr()::text,'local-socket') || '|' || current_database()")"
SERVER_ADDR="\${IDENTITY%%|*}"
DB_NAME="\${IDENTITY#*|}"

case "$SERVER_ADDR" in
  127.0.0.1|::1|local-socket) ;;
  *) echo "FAIL: refusing non-local PostgreSQL host: $SERVER_ADDR" >&2; exit 3 ;;
esac

case "$DB_NAME" in
  primary_v3_test_*) ;;
  *) echo "FAIL: database name must start with primary_v3_test_; got: $DB_NAME" >&2; exit 3 ;;
esac

echo "Target safety check: PASS ($SERVER_ADDR / $DB_NAME)"
echo "NOTICE: V3 draft must already be applied manually to this disposable DB."
echo "NOTICE: this runner does not apply or rollback schema; fixture rows self-rollback."

echo "[1/3] Catalog assertions"
psql "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -f supabase/tests/primary-order-invoice-v3-catalog-assertions.sql

echo "[2/3] Positive, negative, idempotency and atomicity fixture assertions"
psql "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -v company_id="$PRIMARY_FIXTURE_COMPANY_ID" \
  -v concern_id="$PRIMARY_FIXTURE_CONCERN_ID" \
  -v distributor_id="$PRIMARY_FIXTURE_DISTRIBUTOR_ID" \
  -v distributor_location_id="$PRIMARY_FIXTURE_LOCATION_ID" \
  -v actor_user_id="$PRIMARY_FIXTURE_ACTOR_USER_ID" \
  -v sku_id="$PRIMARY_FIXTURE_SKU_ID" \
  -v second_sku_id="$PRIMARY_FIXTURE_SECOND_SKU_ID" \
  -f supabase/tests/primary-order-invoice-v3-disposable-fixtures.sql


echo "[3/3] Two-session idempotency concurrency probe"
psql "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 <<'SQL'
create schema if not exists primary_v3_test_harness;
create table if not exists primary_v3_test_harness.concurrent_barrier (
  run_id uuid not null, session_id text not null, registered_at timestamptz not null default now(),
  primary key (run_id, session_id)
);
create table if not exists primary_v3_test_harness.concurrent_results (
  run_id uuid not null, session_id text not null, won_insert boolean not null,
  primary key (run_id, session_id)
);
truncate primary_v3_test_harness.concurrent_barrier;
truncate primary_v3_test_harness.concurrent_results;
SQL

RUN_ID="$(psql "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -Atqc "select gen_random_uuid()")"
TMP_LOG_DIR="$(mktemp -d)"
cleanup_concurrency_logs() { rm -rf "$TMP_LOG_DIR"; }
trap cleanup_concurrency_logs EXIT

psql "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -v run_id="$RUN_ID" -v session_id="session-a" \
  -v company_id="$PRIMARY_FIXTURE_COMPANY_ID" \
  -v concern_id="$PRIMARY_FIXTURE_CONCERN_ID" \
  -v actor_user_id="$PRIMARY_FIXTURE_ACTOR_USER_ID" \
  -f supabase/tests/primary-order-invoice-v3-concurrency-session.sql \
  >"$TMP_LOG_DIR/session-a.log" 2>&1 &
PID_A=$!

psql "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -v run_id="$RUN_ID" -v session_id="session-b" \
  -v company_id="$PRIMARY_FIXTURE_COMPANY_ID" \
  -v concern_id="$PRIMARY_FIXTURE_CONCERN_ID" \
  -v actor_user_id="$PRIMARY_FIXTURE_ACTOR_USER_ID" \
  -f supabase/tests/primary-order-invoice-v3-concurrency-session.sql \
  >"$TMP_LOG_DIR/session-b.log" 2>&1 &
PID_B=$!

STATUS_A=0; STATUS_B=0
wait "$PID_A" || STATUS_A=$?
wait "$PID_B" || STATUS_B=$?
cat "$TMP_LOG_DIR/session-a.log"
cat "$TMP_LOG_DIR/session-b.log"
if [[ "$STATUS_A" -ne 0 || "$STATUS_B" -ne 0 ]]; then
  echo "FAIL: one or both concurrency sessions failed" >&2
  exit 4
fi

RESULT="$(psql "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -Atqc \
  "select count(*) || '|' || count(*) filter (where won_insert) from primary_v3_test_harness.concurrent_results where run_id='$RUN_ID'::uuid")"
IFS='|' read -r SESSION_COUNT WINNER_COUNT <<<"$RESULT"
if [[ "$SESSION_COUNT" != "2" || "$WINNER_COUNT" != "1" ]]; then
  echo "FAIL: expected two sessions and exactly one idempotency insert winner; got $RESULT" >&2
  exit 5
fi

IDEMPOTENCY_COUNT="$(psql "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -Atqc \
  "select count(*) from public.primary_order_idempotency where company_id='$PRIMARY_FIXTURE_COMPANY_ID'::uuid and concern_id='$PRIMARY_FIXTURE_CONCERN_ID'::uuid and actor_user_id='$PRIMARY_FIXTURE_ACTOR_USER_ID'::uuid and operation_key='primary_order_submit_v1' and idempotency_key='CONCURRENT-' || replace('$RUN_ID','-','')")"
if [[ "$IDEMPOTENCY_COUNT" != "1" ]]; then
  echo "FAIL: expected exactly one persisted idempotency row; got $IDEMPOTENCY_COUNT" >&2
  exit 6
fi

psql "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -c \
  "delete from primary_v3_test_harness.concurrent_barrier where run_id='$RUN_ID'::uuid; delete from primary_v3_test_harness.concurrent_results where run_id='$RUN_ID'::uuid;"
echo "PASS: concurrent idempotency identity produced exactly one insert winner."
echo "LIMIT: V3 has no submit RPC; this is not an end-to-end duplicate Order or balance/stock concurrency test."

echo "PASS: V3 catalog, fixture, atomicity and concurrency probes completed."
echo "Reminder: destroy the disposable database/container and volume after preserving sanitized logs."
