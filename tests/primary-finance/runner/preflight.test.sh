#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
PREFLIGHT="$ROOT/tests/primary-finance/runner/preflight.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"
cat > "$tmp/bin/docker" <<'DOCKER'
#!/usr/bin/env bash
[[ "${1:-}" == "info" ]]
DOCKER
chmod +x "$tmp/bin/docker"
export PATH="$tmp/bin:$PATH"

expect_blocked() {
  local label="$1"
  shift
  if "$@" >/dev/null 2>&1; then
    printf 'FAIL: %s unexpectedly passed\n' "$label" >&2
    exit 1
  fi
  printf 'PASS: %s rejected\n' "$label"
}

bash -n "$PREFLIGHT"
printf 'PASS: preflight shell syntax\n'

expect_blocked "missing explicit opt-in" env -u PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE PRIMARY_FINANCE_TEST_DATABASE_URL='postgresql://u:p@127.0.0.1:5432/primary_finance_test_demo' bash "$PREFLIGHT"
expect_blocked "remote host" env PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE=1 PRIMARY_FINANCE_TEST_DATABASE_URL='postgresql://u:p@db.example.com:5432/primary_finance_test_demo' bash "$PREFLIGHT"
expect_blocked "Supabase hostname" env PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE=1 PRIMARY_FINANCE_TEST_DATABASE_URL='postgresql://u:p@db.supabase.co:5432/primary_finance_test_demo' bash "$PREFLIGHT"
expect_blocked "non-test database name" env PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE=1 PRIMARY_FINANCE_TEST_DATABASE_URL='postgresql://u:p@127.0.0.1:5432/postgres' bash "$PREFLIGHT"
expect_blocked "non-PostgreSQL scheme" env PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE=1 PRIMARY_FINANCE_TEST_DATABASE_URL='https://u:p@127.0.0.1:5432/primary_finance_test_demo' bash "$PREFLIGHT"
expect_blocked "query parameter override" env PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE=1 PRIMARY_FINANCE_TEST_DATABASE_URL='postgresql://u:p@127.0.0.1:5432/primary_finance_test_demo?host=remote.example.com' bash "$PREFLIGHT"

valid_output="$(env PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE=1 PRIMARY_FINANCE_TEST_DATABASE_URL='postgresql://test_user:local_password@127.0.0.1:5432/primary_finance_test_sandbox' bash "$PREFLIGHT")"
grep -Fq 'PASS: PostgreSQL endpoint is loopback-only.' <<<"$valid_output"
grep -Fq 'PASS: Docker daemon is available.' <<<"$valid_output"
if grep -Eq 'local_password|postgresql://' <<<"$valid_output"; then
  echo "FAIL: preflight leaked connection details" >&2
  exit 1
fi
printf 'PASS: valid loopback disposable target accepted without printing credentials\n'
