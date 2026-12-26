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
  supabase/tests/primary-order-invoice-v3-disposable-fixtures.sql; do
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

echo "[1/2] Catalog assertions"
psql "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -f supabase/tests/primary-order-invoice-v3-catalog-assertions.sql

echo "[2/2] Positive and negative synthetic fixture assertions"
psql "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -v company_id="$PRIMARY_FIXTURE_COMPANY_ID" \
  -v concern_id="$PRIMARY_FIXTURE_CONCERN_ID" \
  -v distributor_id="$PRIMARY_FIXTURE_DISTRIBUTOR_ID" \
  -v distributor_location_id="$PRIMARY_FIXTURE_LOCATION_ID" \
  -v actor_user_id="$PRIMARY_FIXTURE_ACTOR_USER_ID" \
  -v sku_id="$PRIMARY_FIXTURE_SKU_ID" \
  -v second_sku_id="$PRIMARY_FIXTURE_SECOND_SKU_ID" \
  -f supabase/tests/primary-order-invoice-v3-disposable-fixtures.sql

echo "PASS: V3 catalog and fixture test scripts completed."
echo "Reminder: destroy the disposable database/container and volume after preserving sanitized logs."
